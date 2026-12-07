use std::path::Path;
use std::sync::Mutex;

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};

use crate::models::{
    AppSettings, AppStats, ChatRow, MessageRow, OutboxRow, ReactionItem, SearchHit, ServerRecord,
    SessionView,
};

pub struct Database {
    conn: Mutex<Connection>,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Gagal membuat direktori database: {e}"))?;
        }
        let conn = Connection::open(path)
            .map_err(|e| format!("Gagal membuka database SQLite: {e}"))?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        Ok(db)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory()
            .map_err(|e| format!("Gagal membuka database memori: {e}"))?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        Ok(db)
    }

    fn init_schema(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;
            PRAGMA synchronous = NORMAL;

            CREATE TABLE IF NOT EXISTS servers (
                id TEXT PRIMARY KEY,
                label TEXT NOT NULL,
                base_url TEXT NOT NULL,
                key_ref TEXT NOT NULL,
                engine TEXT,
                tier TEXT,
                version TEXT,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY,
                server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
                session_name TEXT NOT NULL,
                display_alias TEXT NOT NULL,
                badge_color TEXT NOT NULL,
                phone_jid TEXT,
                lid_jid TEXT,
                push_name TEXT,
                status TEXT NOT NULL,
                store_enabled INTEGER DEFAULT 1,
                sort_order INTEGER DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS lid_mappings (
                session_id TEXT NOT NULL,
                lid TEXT NOT NULL,
                phone_jid TEXT NOT NULL,
                PRIMARY KEY (session_id, lid)
            );

            CREATE TABLE IF NOT EXISTS chats (
                session_id TEXT NOT NULL,
                chat_id TEXT NOT NULL,
                name TEXT NOT NULL,
                is_group INTEGER DEFAULT 0,
                unread_count INTEGER DEFAULT 0,
                pinned INTEGER DEFAULT 0,
                last_message_preview TEXT,
                last_message_ts INTEGER DEFAULT 0,
                last_from_me INTEGER DEFAULT 0,
                last_ack INTEGER DEFAULT 1,
                PRIMARY KEY (session_id, chat_id)
            );

            CREATE INDEX IF NOT EXISTS idx_chats_session_ts
                ON chats(session_id, pinned DESC, last_message_ts DESC);

            CREATE TABLE IF NOT EXISTS messages (
                id TEXT PRIMARY KEY,
                waha_id TEXT,
                session_id TEXT NOT NULL,
                chat_id TEXT NOT NULL,
                sender_jid TEXT,
                sender_name TEXT,
                from_me INTEGER NOT NULL,
                body TEXT,
                media_type TEXT,
                media_mime TEXT,
                media_name TEXT,
                media_url TEXT,
                has_media INTEGER DEFAULT 0,
                reply_to_id TEXT,
                reply_preview TEXT,
                ack INTEGER DEFAULT 1,
                timestamp INTEGER NOT NULL,
                is_revoked INTEGER DEFAULT 0,
                is_edited INTEGER DEFAULT 0,
                reactions TEXT DEFAULT '[]'
            );

            CREATE INDEX IF NOT EXISTS idx_messages_session_chat_ts
                ON messages(session_id, chat_id, timestamp);

            CREATE INDEX IF NOT EXISTS idx_messages_waha_id
                ON messages(session_id, waha_id);

            CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
                body,
                content='messages',
                content_rowid='rowid'
            );

            CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
                INSERT INTO messages_fts(rowid, body) VALUES (new.rowid, COALESCE(new.body, ''));
            END;

            CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
                INSERT INTO messages_fts(messages_fts, rowid, body)
                    VALUES('delete', old.rowid, COALESCE(old.body, ''));
            END;

            CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE ON messages BEGIN
                INSERT INTO messages_fts(messages_fts, rowid, body)
                    VALUES('delete', old.rowid, COALESCE(old.body, ''));
                INSERT INTO messages_fts(rowid, body) VALUES (new.rowid, COALESCE(new.body, ''));
            END;

            CREATE TABLE IF NOT EXISTS outbox (
                id TEXT PRIMARY KEY,
                session_id TEXT NOT NULL,
                chat_id TEXT NOT NULL,
                kind TEXT NOT NULL,
                payload_json TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                attempts INTEGER NOT NULL DEFAULT 0,
                next_retry_at INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_outbox_session_status
                ON outbox(session_id, status, next_retry_at, created_at);

            CREATE TABLE IF NOT EXISTS media_cache (
                msg_id TEXT PRIMARY KEY,
                local_path TEXT NOT NULL,
                mime TEXT,
                size_bytes INTEGER NOT NULL DEFAULT 0,
                last_accessed_at INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_media_cache_lru
                ON media_cache(last_accessed_at ASC);

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL
            );
            "#,
        )
        .map_err(|e| format!("Gagal menginisialisasi skema SQLite: {e}"))?;
        Ok(())
    }

    pub fn upsert_server(&self, server: &ServerRecord) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        conn.execute(
            r#"
            INSERT INTO servers (id, label, base_url, key_ref, engine, tier, version, created_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
            ON CONFLICT(id) DO UPDATE SET
                label = excluded.label,
                base_url = excluded.base_url,
                key_ref = excluded.key_ref,
                engine = COALESCE(excluded.engine, servers.engine),
                tier = COALESCE(excluded.tier, servers.tier),
                version = COALESCE(excluded.version, servers.version)
            "#,
            params![
                server.id,
                server.label,
                server.base_url,
                server.api_key,
                server.engine,
                server.tier,
                server.version,
                server.created_at
            ],
        )
        .map_err(|e| format!("Gagal menyimpan server: {e}"))?;
        Ok(())
    }

    pub fn list_servers(&self) -> Result<Vec<ServerRecord>, String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        let mut stmt = conn
            .prepare(
                "SELECT id, label, base_url, key_ref, engine, tier, version, created_at FROM servers ORDER BY created_at ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(ServerRecord {
                    id: r.get(0)?,
                    label: r.get(1)?,
                    base_url: r.get(2)?,
                    api_key: r.get(3)?,
                    engine: r.get(4)?,
                    tier: r.get(5)?,
                    version: r.get(6)?,
                    created_at: r.get(7)?,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())
    }

    pub fn get_server(&self, server_id: &str) -> Result<Option<ServerRecord>, String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        conn.query_row(
            "SELECT id, label, base_url, key_ref, engine, tier, version, created_at FROM servers WHERE id = ?1",
            params![server_id],
            |r| {
                Ok(ServerRecord {
                    id: r.get(0)?,
                    label: r.get(1)?,
                    base_url: r.get(2)?,
                    api_key: r.get(3)?,
                    engine: r.get(4)?,
                    tier: r.get(5)?,
                    version: r.get(6)?,
                    created_at: r.get(7)?,
                })
            },
        )
        .optional()
        .map_err(|e| e.to_string())
    }

    pub fn remove_server(&self, server_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        tx.execute(
            "DELETE FROM messages WHERE session_id IN (SELECT id FROM sessions WHERE server_id = ?1)",
            params![server_id],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "DELETE FROM chats WHERE session_id IN (SELECT id FROM sessions WHERE server_id = ?1)",
            params![server_id],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "DELETE FROM outbox WHERE session_id IN (SELECT id FROM sessions WHERE server_id = ?1)",
            params![server_id],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "DELETE FROM lid_mappings WHERE session_id IN (SELECT id FROM sessions WHERE server_id = ?1)",
            params![server_id],
        )
        .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM servers WHERE id = ?1", params![server_id])
            .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn upsert_session(
        &self,
        id: &str,
        server_id: &str,
        session_name: &str,
        display_alias: &str,
        badge_color: &str,
        phone_jid: Option<&str>,
        lid_jid: Option<&str>,
        push_name: Option<&str>,
        status: &str,
        store_enabled: bool,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        let max_order: i64 = conn
            .query_row("SELECT COALESCE(MAX(sort_order), -1) FROM sessions", [], |r| {
                r.get(0)
            })
            .unwrap_or(-1);
        conn.execute(
            r#"
            INSERT INTO sessions (
                id, server_id, session_name, display_alias, badge_color,
                phone_jid, lid_jid, push_name, status, store_enabled, sort_order
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
            ON CONFLICT(id) DO UPDATE SET
                display_alias = excluded.display_alias,
                badge_color = excluded.badge_color,
                phone_jid = COALESCE(excluded.phone_jid, sessions.phone_jid),
                lid_jid = COALESCE(excluded.lid_jid, sessions.lid_jid),
                push_name = COALESCE(excluded.push_name, sessions.push_name),
                status = excluded.status,
                store_enabled = excluded.store_enabled
            "#,
            params![
                id,
                server_id,
                session_name,
                display_alias,
                badge_color,
                phone_jid,
                lid_jid,
                push_name,
                status,
                if store_enabled { 1 } else { 0 },
                max_order + 1
            ],
        )
        .map_err(|e| format!("Gagal menyimpan sesi: {e}"))?;
        Ok(())
    }

    pub fn update_session_status(
        &self,
        session_id: &str,
        status: &str,
        phone_jid: Option<&str>,
        push_name: Option<&str>,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        conn.execute(
            r#"
            UPDATE sessions
            SET status = ?1,
                phone_jid = COALESCE(?2, phone_jid),
                push_name = COALESCE(?3, push_name)
            WHERE id = ?4
            "#,
            params![status, phone_jid, push_name, session_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn detach_session(&self, session_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        tx.execute(
            "DELETE FROM messages WHERE session_id = ?1",
            params![session_id],
        )
        .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM chats WHERE session_id = ?1", params![session_id])
            .map_err(|e| e.to_string())?;
        tx.execute(
            "DELETE FROM outbox WHERE session_id = ?1",
            params![session_id],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "DELETE FROM lid_mappings WHERE session_id = ?1",
            params![session_id],
        )
        .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM sessions WHERE id = ?1", params![session_id])
            .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_sessions(&self) -> Result<Vec<SessionView>, String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        let mut stmt = conn
            .prepare(
                r#"
                SELECT
                    s.id,
                    s.server_id,
                    srv.label,
                    srv.base_url,
                    s.session_name,
                    s.display_alias,
                    s.badge_color,
                    s.phone_jid,
                    s.lid_jid,
                    s.push_name,
                    s.status,
                    s.store_enabled,
                    s.sort_order,
                    COALESCE((SELECT SUM(c.unread_count) FROM chats c WHERE c.session_id = s.id), 0) AS unread_total,
                    srv.engine,
                    srv.tier
                FROM sessions s
                JOIN servers srv ON srv.id = s.server_id
                ORDER BY s.sort_order ASC, s.display_alias ASC
                "#,
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map([], |r| {
                let tier: Option<String> = r.get(15)?;
                let can_send_media = tier
                    .as_deref()
                    .map(|t| !t.eq_ignore_ascii_case("CORE"))
                    .unwrap_or(true);
                Ok(SessionView {
                    id: r.get(0)?,
                    server_id: r.get(1)?,
                    server_label: r.get(2)?,
                    base_url: r.get(3)?,
                    session_name: r.get(4)?,
                    display_alias: r.get(5)?,
                    badge_color: r.get(6)?,
                    phone_jid: r.get(7)?,
                    lid_jid: r.get(8)?,
                    push_name: r.get(9)?,
                    status: r.get(10)?,
                    store_enabled: r.get::<_, i64>(11)? != 0,
                    sort_order: r.get(12)?,
                    unread_total: r.get(13)?,
                    engine: r.get(14)?,
                    tier,
                    can_send_media,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())
    }

    pub fn get_session_and_server(
        &self,
        session_id: &str,
    ) -> Result<Option<(SessionView, ServerRecord)>, String> {
        let sessions = self.list_sessions()?;
        let Some(sess) = sessions.into_iter().find(|s| s.id == session_id) else {
            return Ok(None);
        };
        let Some(srv) = self.get_server(&sess.server_id)? else {
            return Ok(None);
        };
        Ok(Some((sess, srv)))
    }

    pub fn resolve_lid(&self, session_id: &str, jid: &str) -> Result<String, String> {
        if !jid.ends_with("@lid") {
            return Ok(jid.to_string());
        }
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        let mapped: Option<String> = conn
            .query_row(
                "SELECT phone_jid FROM lid_mappings WHERE session_id = ?1 AND lid = ?2",
                params![session_id, jid],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        Ok(mapped.unwrap_or_else(|| jid.to_string()))
    }

    pub fn upsert_lid_mapping(
        &self,
        session_id: &str,
        lid: &str,
        phone_jid: &str,
    ) -> Result<(), String> {
        if !lid.ends_with("@lid") || phone_jid.is_empty() || lid == phone_jid {
            return Ok(());
        }
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        tx.execute(
            r#"
            INSERT INTO lid_mappings (session_id, lid, phone_jid) VALUES (?1, ?2, ?3)
            ON CONFLICT(session_id, lid) DO UPDATE SET phone_jid = excluded.phone_jid
            "#,
            params![session_id, lid, phone_jid],
        )
        .map_err(|e| e.to_string())?;

        tx.execute(
            "UPDATE messages SET chat_id = ?1 WHERE session_id = ?2 AND chat_id = ?3",
            params![phone_jid, session_id, lid],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "UPDATE outbox SET chat_id = ?1 WHERE session_id = ?2 AND chat_id = ?3",
            params![phone_jid, session_id, lid],
        )
        .map_err(|e| e.to_string())?;

        let lid_chat: Option<(String, i64, i64, Option<String>, i64, i64, i64)> = tx
            .query_row(
                "SELECT name, unread_count, pinned, last_message_preview, last_message_ts, last_from_me, last_ack FROM chats WHERE session_id = ?1 AND chat_id = ?2",
                params![session_id, lid],
                |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                        r.get(6)?,
                    ))
                },
            )
            .optional()
            .map_err(|e| e.to_string())?;

        if let Some((name, unread, pinned, preview, ts, from_me, ack)) = lid_chat {
            let has_target: Option<i64> = tx
                .query_row(
                    "SELECT last_message_ts FROM chats WHERE session_id = ?1 AND chat_id = ?2",
                    params![session_id, phone_jid],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            if let Some(target_ts) = has_target {
                if ts > target_ts {
                    tx.execute(
                        r#"
                        UPDATE chats
                        SET unread_count = unread_count + ?1,
                            pinned = MAX(pinned, ?2),
                            last_message_preview = COALESCE(?3, last_message_preview),
                            last_message_ts = ?4,
                            last_from_me = ?5,
                            last_ack = ?6
                        WHERE session_id = ?7 AND chat_id = ?8
                        "#,
                        params![
                            unread, pinned, preview, ts, from_me, ack, session_id, phone_jid
                        ],
                    )
                    .map_err(|e| e.to_string())?;
                }
                tx.execute(
                    "DELETE FROM chats WHERE session_id = ?1 AND chat_id = ?2",
                    params![session_id, lid],
                )
                .map_err(|e| e.to_string())?;
            } else {
                tx.execute(
                    "UPDATE chats SET chat_id = ?1, name = COALESCE(NULLIF(name, ''), ?2) WHERE session_id = ?3 AND chat_id = ?4",
                    params![phone_jid, name, session_id, lid],
                )
                .map_err(|e| e.to_string())?;
            }
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn upsert_chat(&self, chat: &ChatRow) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        conn.execute(
            r#"
            INSERT INTO chats (
                session_id, chat_id, name, is_group, unread_count, pinned,
                last_message_preview, last_message_ts, last_from_me, last_ack
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
            ON CONFLICT(session_id, chat_id) DO UPDATE SET
                name = CASE WHEN excluded.name != '' AND excluded.name != excluded.chat_id THEN excluded.name ELSE chats.name END,
                is_group = excluded.is_group,
                unread_count = CASE
                    WHEN excluded.last_message_ts >= chats.last_message_ts THEN excluded.unread_count
                    ELSE chats.unread_count
                END,
                pinned = MAX(chats.pinned, excluded.pinned),
                last_message_preview = CASE
                    WHEN excluded.last_message_ts >= chats.last_message_ts AND excluded.last_message_preview IS NOT NULL
                    THEN excluded.last_message_preview
                    ELSE chats.last_message_preview
                END,
                last_message_ts = MAX(chats.last_message_ts, excluded.last_message_ts),
                last_from_me = CASE
                    WHEN excluded.last_message_ts >= chats.last_message_ts THEN excluded.last_from_me
                    ELSE chats.last_from_me
                END,
                last_ack = CASE
                    WHEN excluded.last_message_ts >= chats.last_message_ts THEN excluded.last_ack
                    ELSE chats.last_ack
                END
            "#,
            params![
                chat.session_id,
                chat.chat_id,
                chat.name,
                if chat.is_group { 1 } else { 0 },
                chat.unread_count,
                if chat.pinned { 1 } else { 0 },
                chat.last_message_preview,
                chat.last_message_ts,
                if chat.last_from_me { 1 } else { 0 },
                chat.last_ack
            ],
        )
        .map_err(|e| format!("Gagal menyimpan chat: {e}"))?;
        Ok(())
    }

    pub fn list_chats(
        &self,
        session_id: &str,
        filter: &str,
        limit: i64,
        offset: i64,
    ) -> Result<Vec<ChatRow>, String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        let where_extra = match filter {
            "unread" => "AND unread_count > 0",
            "groups" => "AND is_group = 1",
            _ => "",
        };
        let sql = format!(
            r#"
            SELECT session_id, chat_id, name, is_group, unread_count, pinned,
                   last_message_preview, last_message_ts, last_from_me, last_ack
            FROM chats
            WHERE session_id = ?1 {where_extra}
            ORDER BY pinned DESC, last_message_ts DESC, name ASC
            LIMIT ?2 OFFSET ?3
            "#
        );
        let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![session_id, limit, offset], |r| {
                Ok(ChatRow {
                    session_id: r.get(0)?,
                    chat_id: r.get(1)?,
                    name: r.get(2)?,
                    is_group: r.get::<_, i64>(3)? != 0,
                    unread_count: r.get(4)?,
                    pinned: r.get::<_, i64>(5)? != 0,
                    last_message_preview: r.get(6)?,
                    last_message_ts: r.get(7)?,
                    last_from_me: r.get::<_, i64>(8)? != 0,
                    last_ack: r.get(9)?,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())
    }

    pub fn set_chat_unread_zero(&self, session_id: &str, chat_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        conn.execute(
            "UPDATE chats SET unread_count = 0 WHERE session_id = ?1 AND chat_id = ?2",
            params![session_id, chat_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn upsert_message(&self, msg: &MessageRow) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        let reactions_json =
            serde_json::to_string(&msg.reactions).unwrap_or_else(|_| "[]".to_string());
        conn.execute(
            r#"
            INSERT INTO messages (
                id, waha_id, session_id, chat_id, sender_jid, sender_name, from_me,
                body, media_type, media_mime, media_name, media_url, has_media,
                reply_to_id, reply_preview, ack, timestamp, is_revoked, is_edited, reactions
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)
            ON CONFLICT(id) DO UPDATE SET
                waha_id = COALESCE(excluded.waha_id, messages.waha_id),
                sender_jid = COALESCE(excluded.sender_jid, messages.sender_jid),
                sender_name = COALESCE(excluded.sender_name, messages.sender_name),
                body = COALESCE(excluded.body, messages.body),
                media_type = COALESCE(excluded.media_type, messages.media_type),
                media_mime = COALESCE(excluded.media_mime, messages.media_mime),
                media_name = COALESCE(excluded.media_name, messages.media_name),
                media_url = COALESCE(excluded.media_url, messages.media_url),
                has_media = MAX(messages.has_media, excluded.has_media),
                reply_to_id = COALESCE(excluded.reply_to_id, messages.reply_to_id),
                reply_preview = COALESCE(excluded.reply_preview, messages.reply_preview),
                ack = MAX(messages.ack, excluded.ack),
                is_revoked = MAX(messages.is_revoked, excluded.is_revoked),
                is_edited = MAX(messages.is_edited, excluded.is_edited),
                reactions = CASE
                    WHEN excluded.reactions != '[]' THEN excluded.reactions
                    ELSE messages.reactions
                END
            "#,
            params![
                msg.id,
                msg.waha_id,
                msg.session_id,
                msg.chat_id,
                msg.sender_jid,
                msg.sender_name,
                if msg.from_me { 1 } else { 0 },
                msg.body,
                msg.media_type,
                msg.media_mime,
                msg.media_name,
                msg.media_url,
                if msg.has_media { 1 } else { 0 },
                msg.reply_to_id,
                msg.reply_preview,
                msg.ack,
                msg.timestamp,
                if msg.is_revoked { 1 } else { 0 },
                if msg.is_edited { 1 } else { 0 },
                reactions_json
            ],
        )
        .map_err(|e| format!("Gagal menyimpan pesan: {e}"))?;
        Ok(())
    }

    pub fn list_messages(
        &self,
        session_id: &str,
        chat_id: &str,
        before_ts: Option<i64>,
        limit: i64,
    ) -> Result<Vec<MessageRow>, String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        let mut stmt = if before_ts.is_some() {
            conn.prepare(
                r#"
                SELECT id, waha_id, session_id, chat_id, sender_jid, sender_name, from_me,
                       body, media_type, media_mime, media_name, media_url, has_media,
                       reply_to_id, reply_preview, ack, timestamp, is_revoked, is_edited, reactions
                FROM messages
                WHERE session_id = ?1 AND chat_id = ?2 AND timestamp < ?3
                ORDER BY timestamp DESC
                LIMIT ?4
                "#,
            )
        } else {
            conn.prepare(
                r#"
                SELECT id, waha_id, session_id, chat_id, sender_jid, sender_name, from_me,
                       body, media_type, media_mime, media_name, media_url, has_media,
                       reply_to_id, reply_preview, ack, timestamp, is_revoked, is_edited, reactions
                FROM messages
                WHERE session_id = ?1 AND chat_id = ?2
                ORDER BY timestamp DESC
                LIMIT ?3
                "#,
            )
        }
        .map_err(|e| e.to_string())?;

        let map_row = |r: &rusqlite::Row<'_>| -> rusqlite::Result<MessageRow> {
            let reactions_str: String = r.get(19)?;
            let reactions: Vec<ReactionItem> =
                serde_json::from_str(&reactions_str).unwrap_or_default();
            Ok(MessageRow {
                id: r.get(0)?,
                waha_id: r.get(1)?,
                session_id: r.get(2)?,
                chat_id: r.get(3)?,
                sender_jid: r.get(4)?,
                sender_name: r.get(5)?,
                from_me: r.get::<_, i64>(6)? != 0,
                body: r.get(7)?,
                media_type: r.get(8)?,
                media_mime: r.get(9)?,
                media_name: r.get(10)?,
                media_url: r.get(11)?,
                has_media: r.get::<_, i64>(12)? != 0,
                reply_to_id: r.get(13)?,
                reply_preview: r.get(14)?,
                ack: r.get(15)?,
                timestamp: r.get(16)?,
                is_revoked: r.get::<_, i64>(17)? != 0,
                is_edited: r.get::<_, i64>(18)? != 0,
                reactions,
            })
        };

        let mut list = if let Some(ts) = before_ts {
            stmt.query_map(params![session_id, chat_id, ts, limit], map_row)
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?
        } else {
            stmt.query_map(params![session_id, chat_id, limit], map_row)
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?
        };
        list.reverse();
        Ok(list)
    }

    pub fn get_message(
        &self,
        session_id: &str,
        msg_id: &str,
    ) -> Result<Option<MessageRow>, String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        conn.query_row(
            r#"
            SELECT id, waha_id, session_id, chat_id, sender_jid, sender_name, from_me,
                   body, media_type, media_mime, media_name, media_url, has_media,
                   reply_to_id, reply_preview, ack, timestamp, is_revoked, is_edited, reactions
            FROM messages
            WHERE session_id = ?1 AND (id = ?2 OR waha_id = ?2)
            LIMIT 1
            "#,
            params![session_id, msg_id],
            |r| {
                let reactions_str: String = r.get(19)?;
                let reactions: Vec<ReactionItem> =
                    serde_json::from_str(&reactions_str).unwrap_or_default();
                Ok(MessageRow {
                    id: r.get(0)?,
                    waha_id: r.get(1)?,
                    session_id: r.get(2)?,
                    chat_id: r.get(3)?,
                    sender_jid: r.get(4)?,
                    sender_name: r.get(5)?,
                    from_me: r.get::<_, i64>(6)? != 0,
                    body: r.get(7)?,
                    media_type: r.get(8)?,
                    media_mime: r.get(9)?,
                    media_name: r.get(10)?,
                    media_url: r.get(11)?,
                    has_media: r.get::<_, i64>(12)? != 0,
                    reply_to_id: r.get(13)?,
                    reply_preview: r.get(14)?,
                    ack: r.get(15)?,
                    timestamp: r.get(16)?,
                    is_revoked: r.get::<_, i64>(17)? != 0,
                    is_edited: r.get::<_, i64>(18)? != 0,
                    reactions,
                })
            },
        )
        .optional()
        .map_err(|e| e.to_string())
    }

    pub fn update_message_waha_id(
        &self,
        local_id: &str,
        waha_id: &str,
        ack: i64,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        conn.execute(
            "UPDATE messages SET waha_id = ?1, ack = MAX(ack, ?2) WHERE id = ?3",
            params![waha_id, ack, local_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn update_message_ack(
        &self,
        session_id: &str,
        msg_or_waha_id: &str,
        ack: i64,
    ) -> Result<Option<(String, String)>, String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        let found: Option<(String, String, i64)> = conn
            .query_row(
                "SELECT id, chat_id, timestamp FROM messages WHERE session_id = ?1 AND (id = ?2 OR waha_id = ?2) LIMIT 1",
                params![session_id, msg_or_waha_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if let Some((id, chat_id, ts)) = found {
            conn.execute(
                "UPDATE messages SET ack = MAX(ack, ?1) WHERE id = ?2",
                params![ack, id],
            )
            .map_err(|e| e.to_string())?;
            conn.execute(
                "UPDATE chats SET last_ack = MAX(last_ack, ?1) WHERE session_id = ?2 AND chat_id = ?3 AND last_message_ts <= ?4",
                params![ack, session_id, chat_id, ts],
            )
            .map_err(|e| e.to_string())?;
            return Ok(Some((id, chat_id)));
        }
        Ok(None)
    }

    pub fn mark_message_revoked(
        &self,
        session_id: &str,
        msg_or_waha_id: &str,
    ) -> Result<Option<MessageRow>, String> {
        {
            let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
            conn.execute(
                "UPDATE messages SET is_revoked = 1, body = NULL, has_media = 0 WHERE session_id = ?1 AND (id = ?2 OR waha_id = ?2)",
                params![session_id, msg_or_waha_id],
            )
            .map_err(|e| e.to_string())?;
        }
        self.get_message(session_id, msg_or_waha_id)
    }

    pub fn mark_message_edited(
        &self,
        session_id: &str,
        msg_or_waha_id: &str,
        new_body: &str,
    ) -> Result<Option<MessageRow>, String> {
        {
            let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
            conn.execute(
                "UPDATE messages SET body = ?1, is_edited = 1 WHERE session_id = ?2 AND (id = ?3 OR waha_id = ?3)",
                params![new_body, session_id, msg_or_waha_id],
            )
            .map_err(|e| e.to_string())?;
        }
        self.get_message(session_id, msg_or_waha_id)
    }

    pub fn set_message_reactions(
        &self,
        session_id: &str,
        msg_or_waha_id: &str,
        reactions: &[ReactionItem],
    ) -> Result<Option<MessageRow>, String> {
        let json = serde_json::to_string(reactions).unwrap_or_else(|_| "[]".to_string());
        {
            let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
            conn.execute(
                "UPDATE messages SET reactions = ?1 WHERE session_id = ?2 AND (id = ?3 OR waha_id = ?3)",
                params![json, session_id, msg_or_waha_id],
            )
            .map_err(|e| e.to_string())?;
        }
        self.get_message(session_id, msg_or_waha_id)
    }

    pub fn build_fts_query(raw: &str) -> Option<String> {
        let tokens: Vec<String> = raw
            .split_whitespace()
            .map(|t| t.trim().replace('"', "\"\""))
            .filter(|t| !t.is_empty())
            .map(|t| format!("\"{t}\"*"))
            .collect();
        if tokens.is_empty() {
            None
        } else {
            Some(tokens.join(" AND "))
        }
    }

    pub fn search_local(&self, session_id: &str, query: &str) -> Result<Vec<SearchHit>, String> {
        let Some(fts_query) = Self::build_fts_query(query) else {
            return Ok(Vec::new());
        };
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        let mut stmt = conn
            .prepare(
                r#"
                SELECT
                    m.id,
                    m.chat_id,
                    COALESCE(NULLIF(c.name, ''), m.chat_id) AS chat_name,
                    m.sender_name,
                    COALESCE(m.body, '') AS snippet,
                    m.timestamp
                FROM messages_fts f
                JOIN messages m ON m.rowid = f.rowid
                LEFT JOIN chats c ON c.session_id = m.session_id AND c.chat_id = m.chat_id
                WHERE messages_fts MATCH ?1 AND m.session_id = ?2 AND m.is_revoked = 0
                ORDER BY m.timestamp DESC
                LIMIT 40
                "#,
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![fts_query, session_id], |r| {
                Ok(SearchHit {
                    message_id: r.get(0)?,
                    chat_id: r.get(1)?,
                    chat_name: r.get(2)?,
                    sender_name: r.get(3)?,
                    snippet: r.get(4)?,
                    timestamp: r.get(5)?,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())
    }

    pub fn enqueue_outbox(&self, row: &OutboxRow) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        conn.execute(
            r#"
            INSERT INTO outbox (id, session_id, chat_id, kind, payload_json, status, attempts, next_retry_at, created_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
            "#,
            params![
                row.id,
                row.session_id,
                row.chat_id,
                row.kind,
                row.payload_json,
                row.status,
                row.attempts,
                row.next_retry_at,
                row.created_at
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn next_due_outbox(&self, now_ms: i64) -> Result<Option<OutboxRow>, String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        conn.query_row(
            r#"
            SELECT id, session_id, chat_id, kind, payload_json, status, attempts, next_retry_at, created_at
            FROM outbox
            WHERE status = 'pending' AND next_retry_at <= ?1
            ORDER BY created_at ASC
            LIMIT 1
            "#,
            params![now_ms],
            |r| {
                Ok(OutboxRow {
                    id: r.get(0)?,
                    session_id: r.get(1)?,
                    chat_id: r.get(2)?,
                    kind: r.get(3)?,
                    payload_json: r.get(4)?,
                    status: r.get(5)?,
                    attempts: r.get(6)?,
                    next_retry_at: r.get(7)?,
                    created_at: r.get(8)?,
                })
            },
        )
        .optional()
        .map_err(|e| e.to_string())
    }

    pub fn mark_outbox_sent(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        conn.execute("DELETE FROM outbox WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn mark_outbox_retry(
        &self,
        id: &str,
        attempts: i64,
        next_retry_at: i64,
        failed_permanently: bool,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        let status = if failed_permanently {
            "failed"
        } else {
            "pending"
        };
        conn.execute(
            "UPDATE outbox SET attempts = ?1, next_retry_at = ?2, status = ?3 WHERE id = ?4",
            params![attempts, next_retry_at, status, id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn get_media_cache(&self, msg_id: &str) -> Result<Option<(String, Option<String>)>, String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        let found: Option<(String, Option<String>)> = conn
            .query_row(
                "SELECT local_path, mime FROM media_cache WHERE msg_id = ?1",
                params![msg_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if found.is_some() {
            let now = Utc::now().timestamp();
            let _ = conn.execute(
                "UPDATE media_cache SET last_accessed_at = ?1 WHERE msg_id = ?2",
                params![now, msg_id],
            );
        }
        Ok(found)
    }

    pub fn get_message_media_source(
        &self,
        msg_id: &str,
    ) -> Result<Option<(String, Option<String>, Option<String>)>, String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        conn.query_row(
            "SELECT session_id, media_url, media_mime FROM messages WHERE id = ?1 OR waha_id = ?1 LIMIT 1",
            params![msg_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(|e| e.to_string())
    }

    pub fn put_media_cache(
        &self,
        msg_id: &str,
        local_path: &str,
        mime: Option<&str>,
        size_bytes: i64,
        limit_mb: u64,
    ) -> Result<Vec<String>, String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        let now = Utc::now().timestamp();
        conn.execute(
            r#"
            INSERT INTO media_cache (msg_id, local_path, mime, size_bytes, last_accessed_at)
            VALUES (?1, ?2, ?3, ?4, ?5)
            ON CONFLICT(msg_id) DO UPDATE SET
                local_path = excluded.local_path,
                mime = excluded.mime,
                size_bytes = excluded.size_bytes,
                last_accessed_at = excluded.last_accessed_at
            "#,
            params![msg_id, local_path, mime, size_bytes, now],
        )
        .map_err(|e| e.to_string())?;

        let limit_bytes = (limit_mb as i64).saturating_mul(1024 * 1024);
        let mut total: i64 = conn
            .query_row(
                "SELECT COALESCE(SUM(size_bytes), 0) FROM media_cache",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        if total <= limit_bytes {
            return Ok(Vec::new());
        }

        let mut stmt = conn
            .prepare("SELECT msg_id, local_path, size_bytes FROM media_cache ORDER BY last_accessed_at ASC")
            .map_err(|e| e.to_string())?;
        let candidates = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                ))
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        drop(stmt);

        let mut removed = Vec::new();
        for (evict_id, path, bytes) in candidates {
            if total <= limit_bytes {
                break;
            }
            if evict_id == msg_id {
                continue;
            }
            conn.execute("DELETE FROM media_cache WHERE msg_id = ?1", params![evict_id])
                .map_err(|e| e.to_string())?;
            total -= bytes;
            removed.push(path);
        }
        Ok(removed)
    }

    pub fn clear_media_cache_rows(&self) -> Result<Vec<String>, String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        let mut stmt = conn
            .prepare("SELECT local_path FROM media_cache")
            .map_err(|e| e.to_string())?;
        let paths = stmt
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        drop(stmt);
        conn.execute("DELETE FROM media_cache", [])
            .map_err(|e| e.to_string())?;
        Ok(paths)
    }

    pub fn get_settings(&self) -> Result<AppSettings, String> {
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        let raw: Option<String> = conn
            .query_row(
                "SELECT value_json FROM settings WHERE key = 'app'",
                [],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        match raw {
            Some(json) => Ok(serde_json::from_str(&json).unwrap_or_default()),
            None => Ok(AppSettings::default()),
        }
    }

    pub fn set_settings(&self, settings: &AppSettings) -> Result<(), String> {
        let json = serde_json::to_string(settings).map_err(|e| e.to_string())?;
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        conn.execute(
            r#"
            INSERT INTO settings (key, value_json) VALUES ('app', ?1)
            ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
            "#,
            params![json],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn get_stats(&self) -> Result<AppStats, String> {
        let settings = self.get_settings()?;
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        let sessions_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM sessions", [], |r| r.get(0))
            .unwrap_or(0);
        let chats_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM chats", [], |r| r.get(0))
            .unwrap_or(0);
        let messages_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM messages", [], |r| r.get(0))
            .unwrap_or(0);
        let cache_bytes: i64 = conn
            .query_row(
                "SELECT COALESCE(SUM(size_bytes), 0) FROM media_cache",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        Ok(AppStats {
            sessions_count,
            chats_count,
            messages_count,
            cache_bytes,
            cache_limit_mb: settings.cache_limit_mb,
        })
    }

    pub fn purge_all_data(&self) -> Result<Vec<String>, String> {
        let paths = self.clear_media_cache_rows()?;
        let conn = self.conn.lock().map_err(|_| "Kunci database terganggu")?;
        conn.execute_batch(
            r#"
            DELETE FROM outbox;
            DELETE FROM messages;
            DELETE FROM chats;
            DELETE FROM lid_mappings;
            DELETE FROM sessions;
            DELETE FROM servers;
            DELETE FROM settings;
            "#,
        )
        .map_err(|e| e.to_string())?;
        Ok(paths)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fts5_search_handles_special_chars_and_triggers() {
        let db = Database::open_in_memory().expect("open memory db");
        let msg = MessageRow {
            id: "m1".into(),
            waha_id: Some("w1".into()),
            session_id: "s1".into(),
            chat_id: "628111@c.us".into(),
            sender_jid: None,
            sender_name: Some("Budi".into()),
            from_me: false,
            body: Some("Invoice #INV-902 sudah dibayar ya".into()),
            media_type: None,
            media_mime: None,
            media_name: None,
            media_url: None,
            has_media: false,
            reply_to_id: None,
            reply_preview: None,
            ack: 3,
            timestamp: 1000,
            is_revoked: false,
            is_edited: false,
            reactions: vec![],
        };
        db.upsert_message(&msg).expect("insert msg");
        let hits = db.search_local("s1", "INV-902").expect("fts search");
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].message_id, "m1");

        db.mark_message_revoked("s1", "m1").expect("revoke msg");
        let after_revoke = db.search_local("s1", "INV-902").expect("fts after revoke");
        assert!(after_revoke.is_empty());
    }

    #[test]
    fn lid_mapping_merges_chat_and_messages() {
        let db = Database::open_in_memory().expect("open memory db");
        db.upsert_chat(&ChatRow {
            session_id: "s1".into(),
            chat_id: "12345@lid".into(),
            name: "Siti".into(),
            is_group: false,
            unread_count: 2,
            pinned: false,
            last_message_preview: Some("Halo".into()),
            last_message_ts: 500,
            last_from_me: false,
            last_ack: 1,
        })
        .unwrap();
        db.upsert_lid_mapping("s1", "12345@lid", "628123@c.us")
            .unwrap();
        let chats = db.list_chats("s1", "all", 20, 0).unwrap();
        assert_eq!(chats.len(), 1);
        assert_eq!(chats[0].chat_id, "628123@c.us");
    }

    #[test]
    fn media_cache_lru_evicts_oldest() {
        let db = Database::open_in_memory().expect("open memory db");
        let _ = db
            .put_media_cache("old", "/tmp/old.bin", None, 900_000, 1)
            .unwrap();
        let evicted = db
            .put_media_cache("new", "/tmp/new.bin", None, 900_000, 1)
            .unwrap();
        assert_eq!(evicted, vec!["/tmp/old.bin".to_string()]);
    }
}
