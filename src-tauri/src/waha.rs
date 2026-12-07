use std::time::Duration;

use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use reqwest::{Client, Method, RequestBuilder};
use serde_json::{json, Value};
use url::Url;

use crate::models::{ChatRow, MessageRow, ReactionItem, RemoteSessionSummary, ServerInfo};

pub fn normalize_base_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("URL tidak boleh kosong".to_string());
    }
    let parsed = Url::parse(trimmed).map_err(|e| format!("Format URL tidak valid: {e}"))?;
    match parsed.scheme() {
        "http" | "https" => {}
        other => return Err(format!("Skema tidak didukung: {other} (gunakan http:// atau https://)")),
    }
    if parsed.host_str().is_none() {
        return Err("Host tidak ditemukan pada URL".to_string());
    }
    Ok(trimmed.to_string())
}

pub fn build_ws_url(base_url: &str, api_key: &str) -> Result<String, String> {
    let mut parsed = Url::parse(base_url).map_err(|e| format!("Base URL tidak valid: {e}"))?;
    let ws_scheme = match parsed.scheme() {
        "https" => "wss",
        "http" => "ws",
        other => return Err(format!("Skema tidak didukung: {other}")),
    };
    parsed
        .set_scheme(ws_scheme)
        .map_err(|_| "Gagal membentuk skema WebSocket".to_string())?;
    let base_path = parsed.path().trim_end_matches('/');
    parsed.set_path(&format!("{base_path}/ws"));
    {
        let mut qp = parsed.query_pairs_mut();
        qp.clear();
        if !api_key.is_empty() {
            qp.append_pair("x-api-key", api_key);
        }
        for ev in [
            "message.any",
            "message.ack",
            "message.reaction",
            "message.revoked",
            "message.edited",
            "session.status",
            "presence.update",
        ] {
            qp.append_pair("events", ev);
        }
    }
    Ok(parsed.to_string())
}

pub fn unwrap_id(val: &Value) -> Option<String> {
    if let Some(s) = val.as_str() {
        let t = s.trim();
        if !t.is_empty() {
            return Some(t.to_string());
        }
    }
    if let Some(obj) = val.as_object() {
        for key in ["_serialized", "id", "user"] {
            if let Some(s) = obj.get(key).and_then(|v| v.as_str()) {
                let t = s.trim();
                if !t.is_empty() {
                    return Some(t.to_string());
                }
            }
        }
    }
    None
}

pub fn normalize_timestamp(v: Option<&Value>) -> i64 {
    let Some(val) = v else {
        return chrono::Utc::now().timestamp();
    };
    let n = val
        .as_i64()
        .or_else(|| val.as_f64().map(|f| f as i64))
        .unwrap_or_else(|| chrono::Utc::now().timestamp());
    if n > 10_000_000_000 {
        n / 1000
    } else {
        n
    }
}

pub fn parse_ack(v: &Value) -> i64 {
    if let Some(n) = v.get("ack").and_then(|x| x.as_i64()) {
        return n;
    }
    if let Some(name) = v.get("ackName").and_then(|x| x.as_str()) {
        return match name.to_uppercase().as_str() {
            "ERROR" => -1,
            "PENDING" | "CLOCK" => 0,
            "SERVER" => 1,
            "DEVICE" => 2,
            "READ" => 3,
            "PLAYED" => 4,
            _ => 1,
        };
    }
    1
}

pub fn parse_message_value(
    session_id: &str,
    fallback_chat_id: Option<&str>,
    v: &Value,
) -> Option<MessageRow> {
    let waha_id = unwrap_id(v.get("id").unwrap_or(&Value::Null))
        .or_else(|| v.get("key").and_then(|k| k.get("id")).and_then(|x| x.as_str()).map(String::from));
    let from_me = v
        .get("fromMe")
        .and_then(|x| x.as_bool())
        .or_else(|| v.get("key").and_then(|k| k.get("fromMe")).and_then(|x| x.as_bool()))
        .unwrap_or(false);
    let from_jid = v.get("from").and_then(unwrap_id);
    let to_jid = v.get("to").and_then(unwrap_id);
    let chat_id = v
        .get("chatId")
        .and_then(unwrap_id)
        .or_else(|| {
            if from_me {
                to_jid.clone()
            } else {
                from_jid.clone()
            }
        })
        .or_else(|| fallback_chat_id.map(String::from))?;

    if chat_id == "status@broadcast" {
        return None;
    }

    let sender_jid = v
        .get("participant")
        .and_then(unwrap_id)
        .or(from_jid);
    let sender_name = v
        .get("_data")
        .and_then(|d| d.get("notifyName"))
        .and_then(|x| x.as_str())
        .or_else(|| v.get("senderName").and_then(|x| x.as_str()))
        .map(|s| s.to_string());

    let body = v
        .get("body")
        .and_then(|x| x.as_str())
        .or_else(|| v.get("caption").and_then(|x| x.as_str()))
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty());

    let media_obj = v.get("media");
    let media_url = media_obj
        .and_then(|m| m.get("url"))
        .and_then(|x| x.as_str())
        .or_else(|| v.get("mediaUrl").and_then(|x| x.as_str()))
        .map(|s| s.to_string());
    let media_mime = media_obj
        .and_then(|m| m.get("mimetype"))
        .and_then(|x| x.as_str())
        .map(|s| s.to_string());
    let media_name = media_obj
        .and_then(|m| m.get("filename"))
        .and_then(|x| x.as_str())
        .map(|s| s.to_string());
    let has_media = v
        .get("hasMedia")
        .and_then(|x| x.as_bool())
        .unwrap_or(false)
        || media_url.is_some();

    let raw_type = v.get("type").and_then(|x| x.as_str()).unwrap_or("");
    let media_type = if has_media {
        Some(infer_media_type(
            raw_type,
            media_mime.as_deref().unwrap_or(""),
        ))
    } else {
        None
    };

    let reply_obj = v.get("replyTo");
    let reply_to_id = reply_obj
        .and_then(|r| r.get("id"))
        .and_then(unwrap_id)
        .or_else(|| v.get("quotedMsgId").and_then(|x| x.as_str()).map(String::from));
    let reply_preview = reply_obj
        .and_then(|r| r.get("body"))
        .and_then(|x| x.as_str())
        .map(|s| s.chars().take(120).collect());

    let timestamp = normalize_timestamp(v.get("timestamp"));
    let ack = parse_ack(v);
    let is_revoked = v
        .get("isRevoked")
        .and_then(|x| x.as_bool())
        .or_else(|| v.get("revoked").and_then(|x| x.as_bool()))
        .unwrap_or(false);
    let is_edited = v
        .get("isEdited")
        .and_then(|x| x.as_bool())
        .unwrap_or(false);

    let mut reactions = Vec::new();
    if let Some(arr) = v.get("reactions").and_then(|x| x.as_array()) {
        for item in arr {
            if let Some(emoji) = item
                .get("text")
                .or_else(|| item.get("reaction"))
                .or_else(|| item.get("emoji"))
                .and_then(|x| x.as_str())
            {
                if !emoji.is_empty() {
                    reactions.push(ReactionItem {
                        emoji: emoji.to_string(),
                        from_me: item
                            .get("fromMe")
                            .and_then(|x| x.as_bool())
                            .unwrap_or(false),
                        sender_jid: item.get("senderId").and_then(unwrap_id),
                    });
                }
            }
        }
    }

    let id = waha_id
        .clone()
        .unwrap_or_else(|| format!("srv-{session_id}-{chat_id}-{timestamp}"));

    Some(MessageRow {
        id,
        waha_id,
        session_id: session_id.to_string(),
        chat_id,
        sender_jid,
        sender_name,
        from_me,
        body,
        media_type,
        media_mime,
        media_name,
        media_url,
        has_media,
        reply_to_id,
        reply_preview,
        ack,
        timestamp,
        is_revoked,
        is_edited,
        reactions,
    })
}

fn infer_media_type(raw_type: &str, mime: &str) -> String {
    let lower_type = raw_type.to_lowercase();
    let lower_mime = mime.to_lowercase();
    if lower_type.contains("ptt") || lower_type.contains("audio") || lower_mime.starts_with("audio/")
    {
        return "audio".to_string();
    }
    if lower_type.contains("video") || lower_mime.starts_with("video/") {
        return "video".to_string();
    }
    if lower_type.contains("image")
        || lower_type.contains("sticker")
        || lower_mime.starts_with("image/")
    {
        return "image".to_string();
    }
    "document".to_string()
}

pub fn preview_from_message(msg: &MessageRow) -> String {
    if msg.is_revoked {
        return "Pesan ini telah dihapus".to_string();
    }
    if let Some(body) = &msg.body {
        let trimmed = body.trim();
        if !trimmed.is_empty() {
            return trimmed.chars().take(110).collect();
        }
    }
    if msg.has_media {
        return match msg.media_type.as_deref() {
            Some("image") => "[Gambar]".to_string(),
            Some("video") => "[Video]".to_string(),
            Some("audio") => "[Pesan suara]".to_string(),
            _ => "[Lampiran]".to_string(),
        };
    }
    String::new()
}

#[derive(Clone)]
pub struct WahaClient {
    http: Client,
    pub base_url: String,
    pub api_key: String,
}

impl WahaClient {
    pub fn new(base_url: &str, api_key: &str) -> Result<Self, String> {
        let normalized = normalize_base_url(base_url)?;
        let http = Client::builder()
            .timeout(Duration::from_secs(20))
            .connect_timeout(Duration::from_secs(8))
            .build()
            .map_err(|e| format!("Gagal membuat klien HTTP: {e}"))?;
        Ok(Self {
            http,
            base_url: normalized,
            api_key: api_key.to_string(),
        })
    }

    fn request(&self, method: Method, path: &str) -> RequestBuilder {
        let url = if path.starts_with("http://") || path.starts_with("https://") {
            path.to_string()
        } else {
            let clean = path.trim_start_matches('/');
            format!("{}/{clean}", self.base_url)
        };
        let mut req = self.http.request(method, url);
        if !self.api_key.is_empty() {
            req = req.header("X-Api-Key", &self.api_key);
        }
        req
    }

    pub async fn server_version(&self) -> Result<ServerInfo, String> {
        let resp = self
            .request(Method::GET, "/api/server/version")
            .send()
            .await
            .map_err(|e| format!("Koneksi ke server WAHA gagal: {e}"))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(format!("Server merespons HTTP {status}: {text}"));
        }
        let val: Value = resp
            .json()
            .await
            .map_err(|e| format!("Respons versi server tidak valid: {e}"))?;
        Ok(ServerInfo {
            version: val.get("version").and_then(|v| v.as_str()).map(String::from),
            engine: val.get("engine").and_then(|v| v.as_str()).map(String::from),
            tier: val.get("tier").and_then(|v| v.as_str()).map(String::from),
        })
    }

    pub async fn list_sessions(&self) -> Result<Vec<RemoteSessionSummary>, String> {
        let resp = self
            .request(Method::GET, "/api/sessions/?all=true")
            .send()
            .await
            .map_err(|e| format!("Gagal mengambil daftar sesi: {e}"))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(format!("Gagal memuat sesi (HTTP {status}): {text}"));
        }
        let arr: Vec<Value> = resp
            .json()
            .await
            .map_err(|e| format!("Format daftar sesi tidak valid: {e}"))?;

        let mut out = Vec::with_capacity(arr.len());
        for item in arr {
            let Some(name) = item.get("name").and_then(|v| v.as_str()) else {
                continue;
            };
            let status = item
                .get("status")
                .and_then(|v| v.as_str())
                .unwrap_or("UNKNOWN")
                .to_uppercase();
            let me = item.get("me");
            let me_id = me.and_then(|m| m.get("id")).and_then(unwrap_id);
            let push_name = me
                .and_then(|m| m.get("pushName"))
                .and_then(|v| v.as_str())
                .map(String::from);
            let (phone_jid, lid_jid) = match me_id {
                Some(id) if id.ends_with("@lid") => (None, Some(id)),
                other => (other, None),
            };
            let engine = item
                .get("engine")
                .and_then(|e| e.get("engine"))
                .and_then(|v| v.as_str())
                .map(String::from);
            out.push(RemoteSessionSummary {
                name: name.to_string(),
                status,
                push_name,
                phone_jid,
                lid_jid,
                engine,
            });
        }
        Ok(out)
    }

    pub async fn start_session(&self, session_name: &str) -> Result<(), String> {
        let resp = self
            .request(Method::POST, &format!("/api/sessions/{session_name}/start"))
            .send()
            .await
            .map_err(|e| format!("Gagal memulai sesi: {e}"))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(format!("Gagal memulai sesi (HTTP {status}): {text}"));
        }
        Ok(())
    }

    pub async fn restart_session(&self, session_name: &str) -> Result<(), String> {
        let resp = self
            .request(
                Method::POST,
                &format!("/api/sessions/{session_name}/restart"),
            )
            .send()
            .await
            .map_err(|e| format!("Gagal merestart sesi: {e}"))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(format!("Gagal merestart sesi (HTTP {status}): {text}"));
        }
        Ok(())
    }

    pub async fn get_qr_png_data_url(&self, session_name: &str) -> Result<String, String> {
        let resp = self
            .request(
                Method::GET,
                &format!("/api/{session_name}/auth/qr?format=image"),
            )
            .header("Accept", "image/png")
            .send()
            .await
            .map_err(|e| format!("Gagal mengambil QR Code: {e}"))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(format!("QR belum tersedia (HTTP {status}): {text}"));
        }
        let bytes = resp.bytes().await.map_err(|e| e.to_string())?;
        Ok(format!("data:image/png;base64,{}", B64.encode(&bytes)))
    }

    pub async fn list_chats(
        &self,
        session_id: &str,
        session_name: &str,
        limit: i64,
        offset: i64,
    ) -> Result<Vec<ChatRow>, String> {
        let primary_path = format!("/api/{session_name}/chats/overview?limit={limit}&offset={offset}");
        let mut resp = self
            .request(Method::GET, &primary_path)
            .send()
            .await
            .map_err(|e| format!("Gagal mengambil daftar chat: {e}"))?;
        if resp.status().as_u16() == 404 {
            let fallback_path = format!("/api/{session_name}/chats?limit={limit}&offset={offset}");
            resp = self
                .request(Method::GET, &fallback_path)
                .send()
                .await
                .map_err(|e| format!("Gagal mengambil daftar chat: {e}"))?;
        }
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(format!("Gagal memuat chat (HTTP {status}): {text}"));
        }
        let arr: Vec<Value> = resp
            .json()
            .await
            .map_err(|e| format!("Format daftar chat tidak valid: {e}"))?;

        let mut chats = Vec::with_capacity(arr.len());
        for item in arr {
            let Some(chat_id) = item
                .get("id")
                .or_else(|| item.get("chatId"))
                .and_then(unwrap_id)
            else {
                continue;
            };
            if chat_id == "status@broadcast" {
                continue;
            }
            let name = item
                .get("name")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| chat_id.split('@').next().unwrap_or(&chat_id).to_string());
            let is_group = chat_id.ends_with("@g.us");
            let unread_count = item
                .get("unreadCount")
                .and_then(|v| v.as_i64())
                .unwrap_or(0)
                .max(0);
            let pinned = item
                .get("pinned")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);

            let last_msg = item.get("lastMessage");
            let last_ts = last_msg
                .and_then(|m| m.get("timestamp"))
                .map(|v| normalize_timestamp(Some(v)))
                .or_else(|| item.get("timestamp").map(|v| normalize_timestamp(Some(v))))
                .unwrap_or(0);
            let last_from_me = last_msg
                .and_then(|m| m.get("fromMe"))
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let last_ack = last_msg.map(parse_ack).unwrap_or(1);
            let last_preview = last_msg
                .and_then(|m| {
                    let body = m
                        .get("body")
                        .and_then(|x| x.as_str())
                        .map(|s| s.trim())
                        .filter(|s| !s.is_empty());
                    if let Some(b) = body {
                        Some(b.chars().take(110).collect())
                    } else if m.get("hasMedia").and_then(|x| x.as_bool()).unwrap_or(false) {
                        Some("[Media]".to_string())
                    } else {
                        None
                    }
                });

            chats.push(ChatRow {
                session_id: session_id.to_string(),
                chat_id,
                name,
                is_group,
                unread_count,
                pinned,
                last_message_preview: last_preview,
                last_message_ts: last_ts,
                last_from_me,
                last_ack,
            });
        }
        Ok(chats)
    }

    pub async fn list_messages(
        &self,
        session_id: &str,
        session_name: &str,
        chat_id: &str,
        limit: i64,
        offset: i64,
    ) -> Result<Vec<MessageRow>, String> {
        let encoded_chat = url::form_urlencoded::byte_serialize(chat_id.as_bytes()).collect::<String>();
        let path = format!(
            "/api/{session_name}/chats/{encoded_chat}/messages?limit={limit}&downloadMedia=false&offset={offset}"
        );
        let resp = self
            .request(Method::GET, &path)
            .send()
            .await
            .map_err(|e| format!("Gagal mengambil pesan: {e}"))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(format!("Gagal memuat pesan (HTTP {status}): {text}"));
        }
        let arr: Vec<Value> = resp
            .json()
            .await
            .map_err(|e| format!("Format pesan tidak valid: {e}"))?;
        let mut msgs = Vec::with_capacity(arr.len());
        for item in arr {
            if let Some(m) = parse_message_value(session_id, Some(chat_id), &item) {
                msgs.push(m);
            }
        }
        Ok(msgs)
    }

    pub async fn resolve_lid(&self, session_name: &str, lid: &str) -> Option<String> {
        let encoded = url::form_urlencoded::byte_serialize(lid.as_bytes()).collect::<String>();
        let resp = self
            .request(Method::GET, &format!("/api/{session_name}/lids/{encoded}"))
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let val: Value = resp.json().await.ok()?;
        val.get("pn")
            .or_else(|| val.get("phoneNumber"))
            .and_then(|v| v.as_str())
            .map(|s| {
                if s.contains('@') {
                    s.to_string()
                } else {
                    format!("{s}@c.us")
                }
            })
    }

    pub async fn send_text(
        &self,
        session_name: &str,
        chat_id: &str,
        text: &str,
        reply_to: Option<&str>,
    ) -> Result<Option<String>, String> {
        let mut payload = json!({
            "session": session_name,
            "chatId": chat_id,
            "text": text
        });
        if let Some(reply_id) = reply_to {
            payload["reply_to"] = json!(reply_id);
        }
        let resp = self
            .request(Method::POST, "/api/sendText")
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("Gagal mengirim pesan: {e}"))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let err_text = resp.text().await.unwrap_or_default();
            return Err(format!("Kirim pesan gagal (HTTP {status}): {err_text}"));
        }
        let val: Value = resp.json().await.unwrap_or(Value::Null);
        Ok(unwrap_id(val.get("id").unwrap_or(&Value::Null)))
    }

    pub async fn send_media_base64(
        &self,
        session_name: &str,
        chat_id: &str,
        kind: &str,
        mime_type: &str,
        file_name: &str,
        data_base64: &str,
        caption: Option<&str>,
    ) -> Result<Option<String>, String> {
        let endpoint = match kind {
            "image" => "/api/sendImage",
            "voice" | "audio" => "/api/sendVoice",
            _ => "/api/sendFile",
        };
        let mut payload = if endpoint == "/api/sendVoice" {
            json!({
                "session": session_name,
                "chatId": chat_id,
                "convert": true,
                "file": {
                    "mimetype": mime_type,
                    "filename": file_name,
                    "data": data_base64
                }
            })
        } else {
            json!({
                "session": session_name,
                "chatId": chat_id,
                "file": {
                    "mimetype": mime_type,
                    "filename": file_name,
                    "data": data_base64
                }
            })
        };
        if let Some(cap) = caption {
            if !cap.trim().is_empty() && endpoint != "/api/sendVoice" {
                payload["caption"] = json!(cap);
            }
        }
        let resp = self
            .request(Method::POST, endpoint)
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("Gagal mengirim media: {e}"))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let err_text = resp.text().await.unwrap_or_default();
            return Err(format!("Kirim media gagal (HTTP {status}): {err_text}"));
        }
        let val: Value = resp.json().await.unwrap_or(Value::Null);
        Ok(unwrap_id(val.get("id").unwrap_or(&Value::Null)))
    }

    pub async fn send_seen(&self, session_name: &str, chat_id: &str) -> Result<(), String> {
        let resp = self
            .request(Method::POST, "/api/sendSeen")
            .json(&json!({ "session": session_name, "chatId": chat_id }))
            .send()
            .await
            .map_err(|e| e.to_string())?;
        if !resp.status().is_success() {
            return Err(format!("Gagal kirim read receipt (HTTP {})", resp.status()));
        }
        Ok(())
    }

    pub async fn set_typing(
        &self,
        session_name: &str,
        chat_id: &str,
        typing: bool,
    ) -> Result<(), String> {
        let path = if typing {
            "/api/startTyping"
        } else {
            "/api/stopTyping"
        };
        let _ = self
            .request(Method::POST, path)
            .json(&json!({ "session": session_name, "chatId": chat_id }))
            .send()
            .await
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub async fn react(
        &self,
        session_name: &str,
        message_id: &str,
        emoji: &str,
    ) -> Result<(), String> {
        let resp = self
            .request(Method::PUT, "/api/reaction")
            .json(&json!({
                "session": session_name,
                "messageId": message_id,
                "reaction": emoji
            }))
            .send()
            .await
            .map_err(|e| format!("Gagal mengirim reaksi: {e}"))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(format!("Reaksi gagal (HTTP {status}): {text}"));
        }
        Ok(())
    }

    pub async fn delete_message(
        &self,
        session_name: &str,
        chat_id: &str,
        message_id: &str,
    ) -> Result<(), String> {
        let ec = url::form_urlencoded::byte_serialize(chat_id.as_bytes()).collect::<String>();
        let em = url::form_urlencoded::byte_serialize(message_id.as_bytes()).collect::<String>();
        let resp = self
            .request(
                Method::DELETE,
                &format!("/api/{session_name}/chats/{ec}/messages/{em}"),
            )
            .send()
            .await
            .map_err(|e| format!("Gagal menghapus pesan: {e}"))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(format!("Hapus pesan gagal (HTTP {status}): {text}"));
        }
        Ok(())
    }

    pub async fn forward_message(
        &self,
        session_name: &str,
        to_chat_id: &str,
        message_id: &str,
    ) -> Result<(), String> {
        let resp = self
            .request(Method::POST, "/api/forwardMessage")
            .json(&json!({
                "session": session_name,
                "chatId": to_chat_id,
                "messageId": message_id
            }))
            .send()
            .await
            .map_err(|e| format!("Gagal meneruskan pesan: {e}"))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(format!("Teruskan pesan gagal (HTTP {status}): {text}"));
        }
        Ok(())
    }

    pub async fn download_media_bytes(&self, media_url: &str) -> Result<(Vec<u8>, Option<String>), String> {
        let trimmed = media_url.trim();
        if trimmed.is_empty() {
            return Err("URL media kosong".to_string());
        }
        let target = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
            trimmed.to_string()
        } else if trimmed.starts_with('/') {
            format!("{}{trimmed}", self.base_url)
        } else {
            format!("{}/api/files/{trimmed}", self.base_url)
        };
        let resp = self
            .request(Method::GET, &target)
            .send()
            .await
            .map_err(|e| format!("Gagal mengunduh media: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("Unduh media gagal (HTTP {})", resp.status()));
        }
        let mime = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.split(';').next().unwrap_or(s).trim().to_string());
        let bytes = resp.bytes().await.map_err(|e| e.to_string())?.to_vec();
        Ok((bytes, mime))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_http_and_ws_urls() {
        let base = normalize_base_url("https://waha.example.com/").unwrap();
        assert_eq!(base, "https://waha.example.com");
        let ws = build_ws_url(&base, "secret-123").unwrap();
        assert!(ws.starts_with("wss://waha.example.com/ws?"));
        assert!(ws.contains("x-api-key=secret-123"));
        assert!(ws.contains("events=message.any"));
        assert!(normalize_base_url("ftp://bad").is_err());
    }

    #[test]
    fn parses_waha_message_payload() {
        let raw = json!({
            "id": "true_628111@c.us_ABC",
            "from": "628111@c.us",
            "fromMe": false,
            "body": "Halo kak",
            "timestamp": 1733500000000i64,
            "ackName": "READ"
        });
        let msg = parse_message_value("srv:s1", None, &raw).unwrap();
        assert_eq!(msg.chat_id, "628111@c.us");
        assert_eq!(msg.timestamp, 1733500000);
        assert_eq!(msg.ack, 3);
    }
}
