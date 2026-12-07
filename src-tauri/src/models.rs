use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerRecord {
    pub id: String,
    pub label: String,
    pub base_url: String,
    #[serde(skip_serializing)]
    pub api_key: String,
    pub engine: Option<String>,
    pub tier: Option<String>,
    pub version: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerInfo {
    pub version: Option<String>,
    pub engine: Option<String>,
    pub tier: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteSessionSummary {
    pub name: String,
    pub status: String,
    pub push_name: Option<String>,
    pub phone_jid: Option<String>,
    pub lid_jid: Option<String>,
    pub engine: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerConnectResponse {
    pub server: ServerRecord,
    pub server_info: ServerInfo,
    pub remote_sessions: Vec<RemoteSessionSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionView {
    pub id: String,
    pub server_id: String,
    pub server_label: String,
    pub base_url: String,
    pub session_name: String,
    pub display_alias: String,
    pub badge_color: String,
    pub phone_jid: Option<String>,
    pub lid_jid: Option<String>,
    pub push_name: Option<String>,
    pub status: String,
    pub store_enabled: bool,
    pub sort_order: i64,
    pub unread_total: i64,
    pub engine: Option<String>,
    pub tier: Option<String>,
    pub can_send_media: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatRow {
    pub session_id: String,
    pub chat_id: String,
    pub name: String,
    pub is_group: bool,
    pub unread_count: i64,
    pub pinned: bool,
    pub last_message_preview: Option<String>,
    pub last_message_ts: i64,
    pub last_from_me: bool,
    pub last_ack: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReactionItem {
    pub emoji: String,
    pub from_me: bool,
    pub sender_jid: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageRow {
    pub id: String,
    pub waha_id: Option<String>,
    pub session_id: String,
    pub chat_id: String,
    pub sender_jid: Option<String>,
    pub sender_name: Option<String>,
    pub from_me: bool,
    pub body: Option<String>,
    pub media_type: Option<String>,
    pub media_mime: Option<String>,
    pub media_name: Option<String>,
    pub media_url: Option<String>,
    pub has_media: bool,
    pub reply_to_id: Option<String>,
    pub reply_preview: Option<String>,
    pub ack: i64,
    pub timestamp: i64,
    pub is_revoked: bool,
    pub is_edited: bool,
    pub reactions: Vec<ReactionItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub message_id: String,
    pub chat_id: String,
    pub chat_name: String,
    pub sender_name: Option<String>,
    pub snippet: String,
    pub timestamp: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub jitter_ms: u64,
    pub manual_read_receipt: bool,
    pub notifications: bool,
    pub theme: String,
    pub cache_limit_mb: u64,
    pub quick_replies: Vec<String>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            jitter_ms: 1200,
            manual_read_receipt: false,
            notifications: true,
            theme: "light".to_string(),
            cache_limit_mb: 250,
            quick_replies: vec![
                "Halo, ada yang bisa kami bantu hari ini?".to_string(),
                "Pembayaran sudah kami terima. Pesanan sedang disiapkan.".to_string(),
                "Mohon ditunggu sebentar, kami cek statusnya terlebih dahulu.".to_string(),
                "Terima kasih sudah menghubungi kami.".to_string(),
            ],
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppStats {
    pub sessions_count: i64,
    pub chats_count: i64,
    pub messages_count: i64,
    pub cache_bytes: i64,
    pub cache_limit_mb: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogLine {
    pub ts: i64,
    pub tag: String,
    pub text: String,
    pub level: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QrResponse {
    pub status: String,
    pub data_url: Option<String>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PingResult {
    pub ok: bool,
    pub rtt_ms: u64,
    pub version: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutboxRow {
    pub id: String,
    pub session_id: String,
    pub chat_id: String,
    pub kind: String,
    pub payload_json: String,
    pub status: String,
    pub attempts: i64,
    pub next_retry_at: i64,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutboxTextPayload {
    pub local_msg_id: String,
    pub text: String,
    pub reply_to_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutboxMediaPayload {
    pub local_msg_id: String,
    pub kind: String,
    pub mime_type: String,
    pub file_name: String,
    pub data_base64: String,
    pub caption: Option<String>,
}
