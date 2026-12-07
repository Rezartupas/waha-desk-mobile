use std::sync::Arc;
use std::time::Instant;

use chrono::Utc;
use serde_json::json;
use tauri::{AppHandle, Emitter, Runtime, State};
use uuid::Uuid;

use crate::db::Database;
use crate::models::{
    AppSettings, AppStats, ChatRow, LogLine, MessageRow, OutboxMediaPayload, OutboxRow,
    OutboxTextPayload, PingResult, QrResponse, ReactionItem, SearchHit, ServerConnectResponse,
    ServerRecord, SessionView,
};
use crate::realtime::RealtimeHub;
use crate::waha::{normalize_base_url, preview_from_message, WahaClient};

pub struct AppState {
    pub db: Arc<Database>,
    pub hub: Arc<RealtimeHub>,
}

const DEFAULT_BADGE_COLORS: [&str; 6] = [
    "#1B5E42", "#2563EB", "#B45309", "#9D174D", "#0F766E", "#4D7C0F",
];

fn make_server_id(base_url: &str) -> String {
    let clean: String = base_url
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    format!("srv-{}", clean.trim_matches('-').chars().take(40).collect::<String>())
}

#[tauri::command]
pub async fn server_connect_and_list<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    base_url: String,
    api_key: String,
    label: Option<String>,
) -> Result<ServerConnectResponse, String> {
    let normalized = normalize_base_url(&base_url)?;
    let client = WahaClient::new(&normalized, &api_key)?;
    let server_info = client.server_version().await?;
    let remote_sessions = client.list_sessions().await?;

    let server_label = label
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            url::Url::parse(&normalized)
                .ok()
                .and_then(|u| u.host_str().map(String::from))
                .unwrap_or_else(|| "Server WAHA".to_string())
        });

    let server = ServerRecord {
        id: make_server_id(&normalized),
        label: server_label,
        base_url: normalized,
        api_key,
        engine: server_info.engine.clone(),
        tier: server_info.tier.clone(),
        version: server_info.version.clone(),
        created_at: Utc::now().timestamp(),
    };
    state.db.upsert_server(&server)?;
    state
        .hub
        .ensure_server_worker(app, Arc::clone(&state.db), server.clone());

    Ok(ServerConnectResponse {
        server,
        server_info,
        remote_sessions,
    })
}

#[tauri::command]
pub fn servers_list(state: State<'_, AppState>) -> Result<Vec<ServerRecord>, String> {
    state.db.list_servers()
}

#[tauri::command]
pub fn server_remove(state: State<'_, AppState>, server_id: String) -> Result<(), String> {
    state.hub.stop_server_worker(&server_id);
    state.db.remove_server(&server_id)
}

#[tauri::command]
pub async fn server_ping(
    state: State<'_, AppState>,
    server_id: String,
) -> Result<PingResult, String> {
    let Some(server) = state.db.get_server(&server_id)? else {
        return Err("Server tidak ditemukan".to_string());
    };
    let client = WahaClient::new(&server.base_url, &server.api_key)?;
    let started = Instant::now();
    match client.server_version().await {
        Ok(info) => Ok(PingResult {
            ok: true,
            rtt_ms: started.elapsed().as_millis() as u64,
            version: info.version,
            error: None,
        }),
        Err(err) => Ok(PingResult {
            ok: false,
            rtt_ms: started.elapsed().as_millis() as u64,
            version: None,
            error: Some(err),
        }),
    }
}

#[tauri::command]
pub fn sessions_list(state: State<'_, AppState>) -> Result<Vec<SessionView>, String> {
    state.db.list_sessions()
}

#[tauri::command]
pub async fn session_attach<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    server_id: String,
    session_name: String,
    display_alias: Option<String>,
    badge_color: Option<String>,
) -> Result<SessionView, String> {
    let Some(server) = state.db.get_server(&server_id)? else {
        return Err("Server tidak ditemukan".to_string());
    };
    let client = WahaClient::new(&server.base_url, &server.api_key)?;
    let remote = client
        .list_sessions()
        .await?
        .into_iter()
        .find(|s| s.name == session_name);

    let existing_count = state.db.list_sessions()?.len();
    let session_id = format!("{server_id}:{session_name}");
    let alias = display_alias
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| session_name.clone());
    let color = badge_color
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            DEFAULT_BADGE_COLORS[existing_count % DEFAULT_BADGE_COLORS.len()].to_string()
        });

    let status = remote
        .as_ref()
        .map(|r| r.status.clone())
        .unwrap_or_else(|| "UNKNOWN".to_string());
    let phone_jid = remote.as_ref().and_then(|r| r.phone_jid.clone());
    let lid_jid = remote.as_ref().and_then(|r| r.lid_jid.clone());
    let push_name = remote.as_ref().and_then(|r| r.push_name.clone());

    state.db.upsert_session(
        &session_id,
        &server_id,
        &session_name,
        &alias,
        &color,
        phone_jid.as_deref(),
        lid_jid.as_deref(),
        push_name.as_deref(),
        &status,
        true,
    )?;

    state
        .hub
        .ensure_server_worker(app.clone(), Arc::clone(&state.db), server.clone());
    state.hub.push_log(
        &app,
        &session_id,
        "ATTACH",
        &format!("Sesi {session_name} berhasil ditautkan ({status})"),
        "info",
    );

    if status == "WORKING" {
        if let Ok(chats) = client.list_chats(&session_id, &session_name, 50, 0).await {
            for mut chat in chats {
                if chat.chat_id.ends_with("@lid") {
                    if let Some(phone) = client.resolve_lid(&session_name, &chat.chat_id).await {
                        let _ = state.db.upsert_lid_mapping(&session_id, &chat.chat_id, &phone);
                        chat.chat_id = phone;
                    }
                }
                let _ = state.db.upsert_chat(&chat);
            }
        }
    }

    state
        .db
        .list_sessions()?
        .into_iter()
        .find(|s| s.id == session_id)
        .ok_or_else(|| "Sesi gagal dimuat setelah ditautkan".to_string())
}

#[tauri::command]
pub fn session_detach(state: State<'_, AppState>, session_id: String) -> Result<(), String> {
    state.db.detach_session(&session_id)
}

#[tauri::command]
pub async fn session_restart<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    session_id: String,
) -> Result<(), String> {
    let Some((sess, srv)) = state.db.get_session_and_server(&session_id)? else {
        return Err("Sesi tidak ditemukan".to_string());
    };
    let client = WahaClient::new(&srv.base_url, &srv.api_key)?;
    client.restart_session(&sess.session_name).await?;
    let _ = state
        .db
        .update_session_status(&session_id, "STARTING", None, None);
    state
        .hub
        .push_log(&app, &session_id, "RESTART", "Permintaan restart sesi dikirim", "info");
    let _ = app.emit(
        "waha:session_status",
        json!({ "sessionId": session_id, "status": "STARTING" }),
    );
    Ok(())
}

#[tauri::command]
pub async fn session_get_qr(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<QrResponse, String> {
    let Some((sess, srv)) = state.db.get_session_and_server(&session_id)? else {
        return Err("Sesi tidak ditemukan".to_string());
    };
    let client = WahaClient::new(&srv.base_url, &srv.api_key)?;
    if let Ok(remote_list) = client.list_sessions().await {
        if let Some(remote) = remote_list.into_iter().find(|r| r.name == sess.session_name) {
            let _ = state.db.update_session_status(
                &session_id,
                &remote.status,
                remote.phone_jid.as_deref(),
                remote.push_name.as_deref(),
            );
            if remote.status == "WORKING" {
                return Ok(QrResponse {
                    status: "WORKING".to_string(),
                    data_url: None,
                    message: Some("Sesi sudah terhubung ke WhatsApp".to_string()),
                });
            }
            if remote.status == "STOPPED" {
                let _ = client.start_session(&sess.session_name).await;
            }
        }
    }
    match client.get_qr_png_data_url(&sess.session_name).await {
        Ok(data_url) => Ok(QrResponse {
            status: "SCAN_QR_CODE".to_string(),
            data_url: Some(data_url),
            message: None,
        }),
        Err(err) => Ok(QrResponse {
            status: "STARTING".to_string(),
            data_url: None,
            message: Some(err),
        }),
    }
}

#[tauri::command]
pub fn session_logs(state: State<'_, AppState>, session_id: String) -> Vec<LogLine> {
    state.hub.get_logs(&session_id)
}

#[tauri::command]
pub async fn chats_list(
    state: State<'_, AppState>,
    session_id: String,
    filter: Option<String>,
    limit: Option<i64>,
    offset: Option<i64>,
) -> Result<Vec<ChatRow>, String> {
    let filter_str = filter.unwrap_or_else(|| "all".to_string());
    let limit_val = limit.unwrap_or(80).clamp(1, 300);
    let offset_val = offset.unwrap_or(0).max(0);
    let cached = state
        .db
        .list_chats(&session_id, &filter_str, limit_val, offset_val)?;
    if !cached.is_empty() || offset_val > 0 {
        return Ok(cached);
    }

    if let Some((sess, srv)) = state.db.get_session_and_server(&session_id)? {
        if let Ok(client) = WahaClient::new(&srv.base_url, &srv.api_key) {
            if let Ok(remote_chats) = client
                .list_chats(&session_id, &sess.session_name, limit_val, 0)
                .await
            {
                for mut c in remote_chats {
                    if c.chat_id.ends_with("@lid") {
                        if let Some(phone) = client.resolve_lid(&sess.session_name, &c.chat_id).await
                        {
                            let _ = state.db.upsert_lid_mapping(&session_id, &c.chat_id, &phone);
                            c.chat_id = phone;
                        }
                    }
                    let _ = state.db.upsert_chat(&c);
                }
            }
        }
    }
    state
        .db
        .list_chats(&session_id, &filter_str, limit_val, offset_val)
}

#[tauri::command]
pub async fn chat_sync(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<Vec<ChatRow>, String> {
    let Some((sess, srv)) = state.db.get_session_and_server(&session_id)? else {
        return Err("Sesi tidak ditemukan".to_string());
    };
    let client = WahaClient::new(&srv.base_url, &srv.api_key)?;
    let remote_chats = client.list_chats(&session_id, &sess.session_name, 80, 0).await?;
    for mut c in remote_chats {
        if c.chat_id.ends_with("@lid") {
            if let Some(phone) = client.resolve_lid(&sess.session_name, &c.chat_id).await {
                let _ = state.db.upsert_lid_mapping(&session_id, &c.chat_id, &phone);
                c.chat_id = phone;
            }
        }
        let _ = state.db.upsert_chat(&c);
    }
    state.db.list_chats(&session_id, "all", 80, 0)
}

#[tauri::command]
pub async fn chat_open(
    state: State<'_, AppState>,
    session_id: String,
    chat_id: String,
) -> Result<Vec<MessageRow>, String> {
    if let Some((sess, srv)) = state.db.get_session_and_server(&session_id)? {
        if let Ok(client) = WahaClient::new(&srv.base_url, &srv.api_key) {
            if let Ok(msgs) = client
                .list_messages(&session_id, &sess.session_name, &chat_id, 50, 0)
                .await
            {
                for m in msgs {
                    let _ = state.db.upsert_message(&m);
                }
            }
        }
    }
    state.db.list_messages(&session_id, &chat_id, None, 60)
}

#[tauri::command]
pub async fn chat_send_seen(
    state: State<'_, AppState>,
    session_id: String,
    chat_id: String,
    immediate: Option<bool>,
) -> Result<(), String> {
    let manual_mode = state
        .db
        .get_settings()
        .map(|s| s.manual_read_receipt)
        .unwrap_or(false);
    if manual_mode && !immediate.unwrap_or(false) {
        return Ok(());
    }
    let _ = state.db.set_chat_unread_zero(&session_id, &chat_id);
    if let Some((sess, srv)) = state.db.get_session_and_server(&session_id)? {
        if let Ok(client) = WahaClient::new(&srv.base_url, &srv.api_key) {
            let _ = client.send_seen(&sess.session_name, &chat_id).await;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn chat_mark_read(
    state: State<'_, AppState>,
    session_id: String,
    chat_id: String,
) -> Result<(), String> {
    state.db.set_chat_unread_zero(&session_id, &chat_id)?;
    if let Some((sess, srv)) = state.db.get_session_and_server(&session_id)? {
        if let Ok(client) = WahaClient::new(&srv.base_url, &srv.api_key) {
            let _ = client.send_seen(&sess.session_name, &chat_id).await;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn messages_list(
    state: State<'_, AppState>,
    session_id: String,
    chat_id: String,
    before_ts: Option<i64>,
    limit: Option<i64>,
) -> Result<Vec<MessageRow>, String> {
    let lim = limit.unwrap_or(60).clamp(1, 200);
    state.db.list_messages(&session_id, &chat_id, before_ts, lim)
}

#[tauri::command]
pub fn message_send_text<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    session_id: String,
    chat_id: String,
    text: String,
    reply_to_id: Option<String>,
) -> Result<MessageRow, String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err("Pesan teks tidak boleh kosong".to_string());
    }
    let local_id = format!("local-{}", Uuid::new_v4());
    let now_s = Utc::now().timestamp();
    let now_ms = Utc::now().timestamp_millis();

    let reply_preview = if let Some(ref rid) = reply_to_id {
        state
            .db
            .get_message(&session_id, rid)?
            .and_then(|m| m.body)
            .map(|b| b.chars().take(120).collect())
    } else {
        None
    };

    let msg = MessageRow {
        id: local_id.clone(),
        waha_id: None,
        session_id: session_id.clone(),
        chat_id: chat_id.clone(),
        sender_jid: None,
        sender_name: None,
        from_me: true,
        body: Some(trimmed.to_string()),
        media_type: None,
        media_mime: None,
        media_name: None,
        media_url: None,
        has_media: false,
        reply_to_id: reply_to_id.clone(),
        reply_preview,
        ack: 0,
        timestamp: now_s,
        is_revoked: false,
        is_edited: false,
        reactions: Vec::new(),
    };
    state.db.upsert_message(&msg)?;

    let existing_chat = state
        .db
        .list_chats(&session_id, "all", 200, 0)?
        .into_iter()
        .find(|c| c.chat_id == chat_id);
    let chat = ChatRow {
        session_id: session_id.clone(),
        chat_id: chat_id.clone(),
        name: existing_chat
            .as_ref()
            .map(|c| c.name.clone())
            .unwrap_or_else(|| chat_id.clone()),
        is_group: chat_id.ends_with("@g.us"),
        unread_count: 0,
        pinned: existing_chat.map(|c| c.pinned).unwrap_or(false),
        last_message_preview: Some(preview_from_message(&msg)),
        last_message_ts: now_s,
        last_from_me: true,
        last_ack: 0,
    };
    state.db.upsert_chat(&chat)?;

    let payload = OutboxTextPayload {
        local_msg_id: local_id.clone(),
        text: trimmed.to_string(),
        reply_to_id,
    };
    state.db.enqueue_outbox(&OutboxRow {
        id: local_id,
        session_id,
        chat_id,
        kind: "text".to_string(),
        payload_json: serde_json::to_string(&payload).map_err(|e| e.to_string())?,
        status: "pending".to_string(),
        attempts: 0,
        next_retry_at: now_ms,
        created_at: now_s,
    })?;
    state.hub.notify_outbox();

    let _ = app.emit("waha:message_new", json!({ "message": msg, "chat": chat }));
    Ok(msg)
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn message_send_media_bytes<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    session_id: String,
    chat_id: String,
    data_base64: String,
    file_name: String,
    mime_type: String,
    caption: Option<String>,
    kind: String,
) -> Result<MessageRow, String> {
    if data_base64.trim().is_empty() {
        return Err("Data lampiran kosong".to_string());
    }
    let local_id = format!("local-{}", Uuid::new_v4());
    let now_s = Utc::now().timestamp();
    let now_ms = Utc::now().timestamp_millis();

    let normalized_kind = match kind.as_str() {
        "image" => "image".to_string(),
        "voice" | "audio" => "audio".to_string(),
        _ => "document".to_string(),
    };
    let clean_caption = caption
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let msg = MessageRow {
        id: local_id.clone(),
        waha_id: None,
        session_id: session_id.clone(),
        chat_id: chat_id.clone(),
        sender_jid: None,
        sender_name: None,
        from_me: true,
        body: clean_caption.clone(),
        media_type: Some(normalized_kind.clone()),
        media_mime: Some(mime_type.clone()),
        media_name: Some(file_name.clone()),
        media_url: None,
        has_media: true,
        reply_to_id: None,
        reply_preview: None,
        ack: 0,
        timestamp: now_s,
        is_revoked: false,
        is_edited: false,
        reactions: Vec::new(),
    };
    state.db.upsert_message(&msg)?;

    let existing_chat = state
        .db
        .list_chats(&session_id, "all", 200, 0)?
        .into_iter()
        .find(|c| c.chat_id == chat_id);
    let chat = ChatRow {
        session_id: session_id.clone(),
        chat_id: chat_id.clone(),
        name: existing_chat
            .as_ref()
            .map(|c| c.name.clone())
            .unwrap_or_else(|| chat_id.clone()),
        is_group: chat_id.ends_with("@g.us"),
        unread_count: 0,
        pinned: existing_chat.map(|c| c.pinned).unwrap_or(false),
        last_message_preview: Some(preview_from_message(&msg)),
        last_message_ts: now_s,
        last_from_me: true,
        last_ack: 0,
    };
    state.db.upsert_chat(&chat)?;

    let payload = OutboxMediaPayload {
        local_msg_id: local_id.clone(),
        kind,
        mime_type,
        file_name,
        data_base64,
        caption: clean_caption,
    };
    state.db.enqueue_outbox(&OutboxRow {
        id: local_id,
        session_id,
        chat_id,
        kind: "media_bytes".to_string(),
        payload_json: serde_json::to_string(&payload).map_err(|e| e.to_string())?,
        status: "pending".to_string(),
        attempts: 0,
        next_retry_at: now_ms,
        created_at: now_s,
    })?;
    state.hub.notify_outbox();

    let _ = app.emit("waha:message_new", json!({ "message": msg, "chat": chat }));
    Ok(msg)
}

#[tauri::command]
pub async fn message_react<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    session_id: String,
    _chat_id: String,
    message_id: String,
    emoji: String,
) -> Result<(), String> {
    let Some((sess, srv)) = state.db.get_session_and_server(&session_id)? else {
        return Err("Sesi tidak ditemukan".to_string());
    };
    let Some(msg) = state.db.get_message(&session_id, &message_id)? else {
        return Err("Pesan tidak ditemukan".to_string());
    };
    let target_waha_id = msg.waha_id.clone().unwrap_or_else(|| msg.id.clone());
    let client = WahaClient::new(&srv.base_url, &srv.api_key)?;
    client.react(&sess.session_name, &target_waha_id, &emoji).await?;

    let mut reactions = msg.reactions;
    reactions.retain(|r| !r.from_me);
    if !emoji.is_empty() {
        reactions.push(ReactionItem {
            emoji,
            from_me: true,
            sender_jid: sess.phone_jid,
        });
    }
    if let Some(updated) = state
        .db
        .set_message_reactions(&session_id, &msg.id, &reactions)?
    {
        let _ = app.emit(
            "waha:message_updated",
            json!({ "oldId": msg.id, "message": updated }),
        );
    }
    Ok(())
}

#[tauri::command]
pub async fn message_delete<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    session_id: String,
    chat_id: String,
    message_id: String,
) -> Result<(), String> {
    let Some((sess, srv)) = state.db.get_session_and_server(&session_id)? else {
        return Err("Sesi tidak ditemukan".to_string());
    };
    let Some(msg) = state.db.get_message(&session_id, &message_id)? else {
        return Err("Pesan tidak ditemukan".to_string());
    };
    let target_waha_id = msg.waha_id.clone().unwrap_or_else(|| msg.id.clone());
    let client = WahaClient::new(&srv.base_url, &srv.api_key)?;
    client
        .delete_message(&sess.session_name, &chat_id, &target_waha_id)
        .await?;
    if let Some(updated) = state.db.mark_message_revoked(&session_id, &msg.id)? {
        let _ = app.emit(
            "waha:message_updated",
            json!({ "oldId": msg.id, "message": updated }),
        );
    }
    Ok(())
}

#[tauri::command]
pub async fn message_forward(
    state: State<'_, AppState>,
    session_id: String,
    _from_chat_id: String,
    message_id: String,
    to_chat_id: String,
) -> Result<(), String> {
    let Some((sess, srv)) = state.db.get_session_and_server(&session_id)? else {
        return Err("Sesi tidak ditemukan".to_string());
    };
    let Some(msg) = state.db.get_message(&session_id, &message_id)? else {
        return Err("Pesan tidak ditemukan".to_string());
    };
    let target_waha_id = msg.waha_id.clone().unwrap_or_else(|| msg.id.clone());
    let client = WahaClient::new(&srv.base_url, &srv.api_key)?;
    client
        .forward_message(&sess.session_name, &to_chat_id, &target_waha_id)
        .await
}

#[tauri::command]
pub async fn typing_ping(
    state: State<'_, AppState>,
    session_id: String,
    chat_id: String,
) -> Result<(), String> {
    if let Some((sess, srv)) = state.db.get_session_and_server(&session_id)? {
        if let Ok(client) = WahaClient::new(&srv.base_url, &srv.api_key) {
            let _ = client.set_typing(&sess.session_name, &chat_id, true).await;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn typing_stop(
    state: State<'_, AppState>,
    session_id: String,
    chat_id: String,
) -> Result<(), String> {
    if let Some((sess, srv)) = state.db.get_session_and_server(&session_id)? {
        if let Ok(client) = WahaClient::new(&srv.base_url, &srv.api_key) {
            let _ = client.set_typing(&sess.session_name, &chat_id, false).await;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn search_local(
    state: State<'_, AppState>,
    session_id: String,
    query: String,
) -> Result<Vec<SearchHit>, String> {
    state.db.search_local(&session_id, &query)
}

#[tauri::command]
pub fn settings_get(state: State<'_, AppState>) -> Result<AppSettings, String> {
    state.db.get_settings()
}

#[tauri::command]
pub fn settings_set(state: State<'_, AppState>, settings: AppSettings) -> Result<(), String> {
    state.db.set_settings(&settings)
}

#[tauri::command]
pub async fn cache_clear(state: State<'_, AppState>) -> Result<(), String> {
    let paths = state.db.clear_media_cache_rows()?;
    for p in paths {
        let _ = tokio::fs::remove_file(p).await;
    }
    Ok(())
}

#[tauri::command]
pub fn app_stats(state: State<'_, AppState>) -> Result<AppStats, String> {
    state.db.get_stats()
}

#[tauri::command]
pub async fn data_purge_all(state: State<'_, AppState>) -> Result<(), String> {
    state.hub.clear_all_workers();
    let paths = state.db.purge_all_data()?;
    for p in paths {
        let _ = tokio::fs::remove_file(p).await;
    }
    Ok(())
}
