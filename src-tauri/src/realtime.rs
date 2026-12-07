use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use chrono::Utc;
use futures_util::StreamExt;
use serde_json::{json, Value};
use tauri::async_runtime::JoinHandle;
use tauri::{AppHandle, Emitter, Runtime};
use tokio::sync::Notify;
use tokio_tungstenite::connect_async;
use tokio_tungstenite::tungstenite::Message as WsMessage;

use crate::db::Database;
use crate::models::{
    ChatRow, LogLine, OutboxMediaPayload, OutboxTextPayload, ReactionItem, ServerRecord,
};
use crate::waha::{build_ws_url, parse_ack, parse_message_value, preview_from_message, unwrap_id, WahaClient};

pub struct RealtimeHub {
    logs: Mutex<HashMap<String, VecDeque<LogLine>>>,
    workers: Mutex<HashMap<String, JoinHandle<()>>>,
    outbox_notify: Arc<Notify>,
}

impl RealtimeHub {
    pub fn new() -> Self {
        Self {
            logs: Mutex::new(HashMap::new()),
            workers: Mutex::new(HashMap::new()),
            outbox_notify: Arc::new(Notify::new()),
        }
    }

    pub fn notify_outbox(&self) {
        self.outbox_notify.notify_one();
    }

    pub fn push_log<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        session_id: &str,
        tag: &str,
        text: &str,
        level: &str,
    ) {
        let line = LogLine {
            ts: Utc::now().timestamp(),
            tag: tag.to_string(),
            text: text.to_string(),
            level: level.to_string(),
        };
        if let Ok(mut map) = self.logs.lock() {
            let buf = map
                .entry(session_id.to_string())
                .or_insert_with(|| VecDeque::with_capacity(200));
            if buf.len() >= 200 {
                buf.pop_front();
            }
            buf.push_back(line.clone());
        }
        let _ = app.emit(
            "waha:log",
            json!({ "sessionId": session_id, "line": line }),
        );
    }

    pub fn get_logs(&self, session_id: &str) -> Vec<LogLine> {
        self.logs
            .lock()
            .ok()
            .and_then(|m| m.get(session_id).map(|q| q.iter().cloned().collect()))
            .unwrap_or_default()
    }

    pub fn clear_all_workers(&self) {
        if let Ok(mut map) = self.workers.lock() {
            for (_, handle) in map.drain() {
                handle.abort();
            }
        }
        if let Ok(mut logs) = self.logs.lock() {
            logs.clear();
        }
    }

    pub fn stop_server_worker(&self, server_id: &str) {
        if let Ok(mut map) = self.workers.lock() {
            if let Some(handle) = map.remove(server_id) {
                handle.abort();
            }
        }
    }

    pub fn ensure_server_worker<R: Runtime>(
        self: &Arc<Self>,
        app: AppHandle<R>,
        db: Arc<Database>,
        server: ServerRecord,
    ) {
        let Ok(mut map) = self.workers.lock() else {
            return;
        };
        if let Some(existing) = map.get(&server.id) {
            if !existing.inner().is_finished() {
                return;
            }
        }
        let hub = Arc::clone(self);
        let server_id = server.id.clone();
        let handle = tauri::async_runtime::spawn(async move {
            run_server_loop(app, db, hub, server).await;
        });
        map.insert(server_id, handle);
    }

    pub fn start_all_supervisors<R: Runtime>(
        self: &Arc<Self>,
        app: AppHandle<R>,
        db: Arc<Database>,
    ) {
        if let Ok(servers) = db.list_servers() {
            for srv in servers {
                self.ensure_server_worker(app.clone(), Arc::clone(&db), srv);
            }
        }
        let app_outbox = app.clone();
        let db_outbox = Arc::clone(&db);
        let hub_outbox = Arc::clone(self);
        let notify = Arc::clone(&self.outbox_notify);
        tauri::async_runtime::spawn(async move {
            run_outbox_loop(app_outbox, db_outbox, hub_outbox, notify).await;
        });
    }
}

async fn run_server_loop<R: Runtime>(
    app: AppHandle<R>,
    db: Arc<Database>,
    hub: Arc<RealtimeHub>,
    server: ServerRecord,
) {
    let mut backoff_secs = 2u64;
    loop {
        let active_sessions: Vec<_> = db
            .list_sessions()
            .unwrap_or_default()
            .into_iter()
            .filter(|s| s.server_id == server.id)
            .collect();

        if active_sessions.is_empty() {
            tokio::time::sleep(Duration::from_secs(6)).await;
            continue;
        }

        let ws_url = match build_ws_url(&server.base_url, &server.api_key) {
            Ok(u) => u,
            Err(_) => {
                tokio::time::sleep(Duration::from_secs(10)).await;
                continue;
            }
        };

        emit_connection_state(&app, &server.id, "connecting");
        match connect_async(&ws_url).await {
            Ok((mut ws_stream, _)) => {
                backoff_secs = 2;
                emit_connection_state(&app, &server.id, "ws");
                for sess in &active_sessions {
                    hub.push_log(&app, &sess.id, "WS", "Terhubung ke stream WebSocket WAHA", "info");
                }

                let mut poll_tick = tokio::time::interval(Duration::from_secs(45));
                poll_tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

                loop {
                    tokio::select! {
                        next_msg = ws_stream.next() => {
                            match next_msg {
                                Some(Ok(WsMessage::Text(txt))) => {
                                    handle_ws_payload(&app, &db, &hub, &server.id, &txt).await;
                                }
                                Some(Ok(WsMessage::Close(_))) | Some(Err(_)) | None => {
                                    break;
                                }
                                _ => {}
                            }
                        }
                        _ = poll_tick.tick() => {
                            poll_server_sessions(&app, &db, &server).await;
                        }
                    }
                }
            }
            Err(_) => {
                emit_connection_state(&app, &server.id, "polling");
                poll_server_sessions(&app, &db, &server).await;
            }
        }

        emit_connection_state(&app, &server.id, "offline");
        tokio::time::sleep(Duration::from_secs(backoff_secs)).await;
        backoff_secs = (backoff_secs * 2).min(20);
    }
}

fn emit_connection_state<R: Runtime>(app: &AppHandle<R>, server_id: &str, mode: &str) {
    let _ = app.emit(
        "waha:connection_state",
        json!({ "serverId": server_id, "mode": mode }),
    );
}

async fn poll_server_sessions<R: Runtime>(
    app: &AppHandle<R>,
    db: &Arc<Database>,
    server: &ServerRecord,
) {
    let Ok(client) = WahaClient::new(&server.base_url, &server.api_key) else {
        return;
    };
    let Ok(remote_list) = client.list_sessions().await else {
        return;
    };
    let local_sessions = db.list_sessions().unwrap_or_default();
    for sess in local_sessions.into_iter().filter(|s| s.server_id == server.id) {
        if let Some(remote) = remote_list.iter().find(|r| r.name == sess.session_name) {
            if remote.status != sess.status {
                let _ = db.update_session_status(
                    &sess.id,
                    &remote.status,
                    remote.phone_jid.as_deref(),
                    remote.push_name.as_deref(),
                );
                let _ = app.emit(
                    "waha:session_status",
                    json!({ "sessionId": sess.id, "status": remote.status }),
                );
            }
        }
    }
}

async fn handle_ws_payload<R: Runtime>(
    app: &AppHandle<R>,
    db: &Arc<Database>,
    hub: &Arc<RealtimeHub>,
    server_id: &str,
    raw: &str,
) {
    let Ok(val) = serde_json::from_str::<Value>(raw) else {
        return;
    };
    let event = val
        .get("event")
        .and_then(|v| v.as_str())
        .unwrap_or_default();
    let session_name = val
        .get("session")
        .and_then(|v| v.as_str())
        .unwrap_or_default();
    if session_name.is_empty() {
        return;
    }
    let session_id = format!("{server_id}:{session_name}");
    let payload = val.get("payload").unwrap_or(&Value::Null);

    match event {
        "session.status" => {
            let status = payload
                .get("status")
                .and_then(|v| v.as_str())
                .unwrap_or("UNKNOWN")
                .to_uppercase();
            let _ = db.update_session_status(&session_id, &status, None, None);
            hub.push_log(
                app,
                &session_id,
                "STATUS",
                &format!("Status sesi berubah menjadi {status}"),
                if status == "FAILED" { "error" } else { "info" },
            );
            let _ = app.emit(
                "waha:session_status",
                json!({ "sessionId": session_id, "status": status }),
            );
        }
        "message.any" => {
            let Some(mut msg) = parse_message_value(&session_id, None, payload) else {
                return;
            };
            if msg.chat_id.ends_with("@lid") {
                if let Ok(resolved) = db.resolve_lid(&session_id, &msg.chat_id) {
                    msg.chat_id = resolved;
                }
            }
            if db.upsert_message(&msg).is_err() {
                return;
            }
            let preview = preview_from_message(&msg);
            let existing_chat = db
                .list_chats(&session_id, "all", 200, 0)
                .unwrap_or_default()
                .into_iter()
                .find(|c| c.chat_id == msg.chat_id);
            let next_unread = if msg.from_me {
                0
            } else {
                existing_chat.as_ref().map(|c| c.unread_count + 1).unwrap_or(1)
            };
            let chat_name = existing_chat
                .as_ref()
                .map(|c| c.name.clone())
                .filter(|n| !n.is_empty())
                .or_else(|| msg.sender_name.clone())
                .unwrap_or_else(|| {
                    msg.chat_id
                        .split('@')
                        .next()
                        .unwrap_or(&msg.chat_id)
                        .to_string()
                });
            let chat_row = ChatRow {
                session_id: session_id.clone(),
                chat_id: msg.chat_id.clone(),
                name: chat_name,
                is_group: msg.chat_id.ends_with("@g.us"),
                unread_count: next_unread,
                pinned: existing_chat.map(|c| c.pinned).unwrap_or(false),
                last_message_preview: Some(preview),
                last_message_ts: msg.timestamp,
                last_from_me: msg.from_me,
                last_ack: msg.ack,
            };
            let _ = db.upsert_chat(&chat_row);
            let _ = app.emit(
                "waha:message_new",
                json!({ "message": msg, "chat": chat_row }),
            );
        }
        "message.ack" => {
            let ack = parse_ack(payload);
            if let Some(msg_id) = unwrap_id(payload.get("id").unwrap_or(&Value::Null)) {
                if let Ok(Some((local_id, _chat_id))) =
                    db.update_message_ack(&session_id, &msg_id, ack)
                {
                    let _ = app.emit(
                        "waha:message_ack",
                        json!({ "sessionId": session_id, "id": local_id, "ack": ack }),
                    );
                }
            }
        }
        "message.revoked" => {
            let target_id = payload
                .get("after")
                .and_then(|a| a.get("id"))
                .and_then(unwrap_id)
                .or_else(|| payload.get("id").and_then(unwrap_id));
            if let Some(tid) = target_id {
                if let Ok(Some(updated)) = db.mark_message_revoked(&session_id, &tid) {
                    let _ = app.emit(
                        "waha:message_updated",
                        json!({ "oldId": tid, "message": updated }),
                    );
                }
            }
        }
        "message.edited" => {
            let target_id = unwrap_id(payload.get("id").unwrap_or(&Value::Null));
            let body = payload.get("body").and_then(|v| v.as_str());
            if let (Some(tid), Some(new_body)) = (target_id, body) {
                if let Ok(Some(updated)) = db.mark_message_edited(&session_id, &tid, new_body) {
                    let _ = app.emit(
                        "waha:message_updated",
                        json!({ "oldId": tid, "message": updated }),
                    );
                }
            }
        }
        "message.reaction" => {
            let react_obj = payload.get("reaction").unwrap_or(payload);
            let target_id = react_obj
                .get("messageId")
                .and_then(unwrap_id);
            let emoji = react_obj
                .get("text")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let from_me = payload
                .get("fromMe")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let sender_jid = payload.get("from").and_then(unwrap_id);
            if let Some(tid) = target_id {
                if let Ok(Some(existing)) = db.get_message(&session_id, &tid) {
                    let mut list = existing.reactions;
                    list.retain(|r| !(r.from_me == from_me && r.sender_jid == sender_jid));
                    if !emoji.is_empty() {
                        list.push(ReactionItem {
                            emoji: emoji.to_string(),
                            from_me,
                            sender_jid,
                        });
                    }
                    if let Ok(Some(updated)) = db.set_message_reactions(&session_id, &tid, &list) {
                        let _ = app.emit(
                            "waha:message_updated",
                            json!({ "oldId": tid, "message": updated }),
                        );
                    }
                }
            }
        }
        "presence.update" => {
            let chat_id = unwrap_id(payload.get("id").unwrap_or(&Value::Null));
            let presences = payload.get("presences").and_then(|p| p.as_array());
            let mut is_typing = false;
            let mut participant: Option<String> = None;
            if let Some(arr) = presences {
                for p in arr {
                    let state = p
                        .get("lastKnownPresence")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    if state == "composing" || state == "recording" {
                        is_typing = true;
                        participant = p.get("participant").and_then(unwrap_id);
                        break;
                    }
                }
            }
            if let Some(cid) = chat_id {
                let _ = app.emit(
                    "waha:presence",
                    json!({
                        "sessionId": session_id,
                        "chatId": cid,
                        "typing": is_typing,
                        "participant": participant
                    }),
                );
            }
        }
        _ => {}
    }
}

async fn run_outbox_loop<R: Runtime>(
    app: AppHandle<R>,
    db: Arc<Database>,
    hub: Arc<RealtimeHub>,
    notify: Arc<Notify>,
) {
    loop {
        let now_ms = Utc::now().timestamp_millis();
        match db.next_due_outbox(now_ms) {
            Ok(Some(item)) => {
                let jitter = db.get_settings().map(|s| s.jitter_ms).unwrap_or(1200);
                let result = dispatch_outbox_item(&app, &db, &item).await;
                match result {
                    Ok(()) => {
                        let _ = db.mark_outbox_sent(&item.id);
                    }
                    Err(err) => {
                        let next_attempts = item.attempts + 1;
                        let failed = next_attempts >= 4;
                        let delay_ms = (2_i64.pow(next_attempts as u32)) * 1500;
                        let _ = db.mark_outbox_retry(
                            &item.id,
                            next_attempts,
                            Utc::now().timestamp_millis() + delay_ms,
                            failed,
                        );
                        hub.push_log(&app, &item.session_id, "OUTBOX", &err, "error");
                        if failed {
                            if let Ok(Some(msg)) = db.get_message(&item.session_id, &item.id) {
                                let mut failed_msg = msg;
                                failed_msg.ack = -1;
                                let _ = db.upsert_message(&failed_msg);
                                let _ = app.emit(
                                    "waha:message_ack",
                                    json!({
                                        "sessionId": item.session_id,
                                        "id": failed_msg.id,
                                        "ack": -1
                                    }),
                                );
                            }
                        }
                    }
                }
                if jitter > 0 {
                    tokio::time::sleep(Duration::from_millis(jitter.min(5000))).await;
                }
            }
            _ => {
                tokio::select! {
                    _ = notify.notified() => {}
                    _ = tokio::time::sleep(Duration::from_secs(3)) => {}
                }
            }
        }
    }
}

async fn dispatch_outbox_item<R: Runtime>(
    app: &AppHandle<R>,
    db: &Arc<Database>,
    item: &crate::models::OutboxRow,
) -> Result<(), String> {
    let Some((sess, srv)) = db.get_session_and_server(&item.session_id)? else {
        return Err("Sesi tidak ditemukan saat mengirim pesan".to_string());
    };
    let client = WahaClient::new(&srv.base_url, &srv.api_key)?;

    match item.kind.as_str() {
        "text" => {
            let payload: OutboxTextPayload =
                serde_json::from_str(&item.payload_json).map_err(|e| e.to_string())?;
            let waha_id = client
                .send_text(
                    &sess.session_name,
                    &item.chat_id,
                    &payload.text,
                    payload.reply_to_id.as_deref(),
                )
                .await?;
            if let Some(wid) = waha_id {
                let _ = db.update_message_waha_id(&payload.local_msg_id, &wid, 2);
            }
            let _ = app.emit(
                "waha:message_ack",
                json!({
                    "sessionId": item.session_id,
                    "id": payload.local_msg_id,
                    "ack": 2
                }),
            );
            Ok(())
        }
        "media_bytes" => {
            let payload: OutboxMediaPayload =
                serde_json::from_str(&item.payload_json).map_err(|e| e.to_string())?;
            let waha_id = client
                .send_media_base64(
                    &sess.session_name,
                    &item.chat_id,
                    &payload.kind,
                    &payload.mime_type,
                    &payload.file_name,
                    &payload.data_base64,
                    payload.caption.as_deref(),
                )
                .await?;
            if let Some(wid) = waha_id {
                let _ = db.update_message_waha_id(&payload.local_msg_id, &wid, 2);
            }
            let _ = app.emit(
                "waha:message_ack",
                json!({
                    "sessionId": item.session_id,
                    "id": payload.local_msg_id,
                    "ack": 2
                }),
            );
            Ok(())
        }
        other => Err(format!("Jenis outbox tidak dikenal: {other}")),
    }
}
