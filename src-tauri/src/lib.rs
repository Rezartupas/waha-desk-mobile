mod commands;
mod db;
mod media;
mod models;
mod realtime;
mod waha;

use std::sync::Arc;

use tauri::Manager;

use commands::AppState;
use db::Database;
use media::{handle_media_request, media_cache_dir};
use realtime::RealtimeHub;

#[allow(deprecated)]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = rustls::crypto::ring::default_provider().install_default();

    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Direktori data tidak tersedia: {e}"))?;
            let db_path = data_dir.join("wahadesk.db");
            let db = Arc::new(Database::open(&db_path)?);
            let hub = Arc::new(RealtimeHub::new());
            hub.start_all_supervisors(app.handle().clone(), Arc::clone(&db));

            app.manage(AppState {
                db: Arc::clone(&db),
                hub,
            });
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol("waha-media", |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            let state = app.state::<AppState>();
            let db = Arc::clone(&state.db);
            let cache_dir = media_cache_dir(&app).unwrap_or_else(|_| std::env::temp_dir());
            let uri_path = request.uri().path().to_string();
            handle_media_request(app, db, cache_dir, &uri_path, responder);
        })
        .invoke_handler(tauri::generate_handler![
            commands::server_connect_and_list,
            commands::servers_list,
            commands::server_remove,
            commands::server_ping,
            commands::sessions_list,
            commands::session_attach,
            commands::session_detach,
            commands::session_restart,
            commands::session_get_qr,
            commands::session_logs,
            commands::chats_list,
            commands::chat_sync,
            commands::chat_open,
            commands::chat_send_seen,
            commands::chat_mark_read,
            commands::messages_list,
            commands::message_send_text,
            commands::message_send_media_bytes,
            commands::message_react,
            commands::message_delete,
            commands::message_forward,
            commands::typing_ping,
            commands::typing_stop,
            commands::search_local,
            commands::settings_get,
            commands::settings_set,
            commands::cache_clear,
            commands::app_stats,
            commands::data_purge_all,
        ])
        .run(tauri::generate_context!())
        .expect("Gagal menjalankan WahaDesk Mobile");
}
