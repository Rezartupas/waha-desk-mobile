use std::path::PathBuf;
use std::sync::Arc;

use sha2::{Digest, Sha256};
use tauri::http::{header, Response, StatusCode};
use tauri::{AppHandle, Manager, Runtime, UriSchemeResponder};

use crate::db::Database;
use crate::waha::WahaClient;

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(val) = u8::from_str_radix(hex, 16) {
                    out.push(val);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn build_error_response(status: StatusCode, msg: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(msg.as_bytes().to_vec())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

fn build_media_response(bytes: Vec<u8>, mime: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::CACHE_CONTROL, "private, max-age=86400")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(bytes)
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

pub fn handle_media_request<R: Runtime>(
    app: AppHandle<R>,
    db: Arc<Database>,
    cache_dir: PathBuf,
    uri_path: &str,
    responder: UriSchemeResponder,
) {
    let raw_id = uri_path.trim_start_matches('/').split('?').next().unwrap_or("");
    let msg_id = percent_decode(raw_id);
    if msg_id.is_empty() {
        responder.respond(build_error_response(
            StatusCode::BAD_REQUEST,
            "Missing message id",
        ));
        return;
    }

    tauri::async_runtime::spawn(async move {
        let _ = &app;
        if let Ok(Some((local_path, cached_mime))) = db.get_media_cache(&msg_id) {
            if let Ok(bytes) = tokio::fs::read(&local_path).await {
                let mime = cached_mime.unwrap_or_else(|| "application/octet-stream".to_string());
                responder.respond(build_media_response(bytes, &mime));
                return;
            }
        }

        let source = match db.get_message_media_source(&msg_id) {
            Ok(Some(s)) => s,
            _ => {
                responder.respond(build_error_response(
                    StatusCode::NOT_FOUND,
                    "Media tidak ditemukan",
                ));
                return;
            }
        };

        let (session_id, Some(media_url), stored_mime) = source else {
            responder.respond(build_error_response(
                StatusCode::NOT_FOUND,
                "URL media kosong",
            ));
            return;
        };

        let server = match db.get_session_and_server(&session_id) {
            Ok(Some((_, srv))) => srv,
            _ => {
                responder.respond(build_error_response(
                    StatusCode::NOT_FOUND,
                    "Server sesi tidak ditemukan",
                ));
                return;
            }
        };

        let Ok(client) = WahaClient::new(&server.base_url, &server.api_key) else {
            responder.respond(build_error_response(
                StatusCode::BAD_GATEWAY,
                "Konfigurasi server tidak valid",
            ));
            return;
        };

        match client.download_media_bytes(&media_url).await {
            Ok((bytes, detected_mime)) => {
                let mime = detected_mime
                    .or(stored_mime)
                    .unwrap_or_else(|| "application/octet-stream".to_string());
                let _ = tokio::fs::create_dir_all(&cache_dir).await;
                let mut hasher = Sha256::new();
                hasher.update(msg_id.as_bytes());
                let hash = format!("{:x}", hasher.finalize());
                let file_path = cache_dir.join(format!("{hash}.bin"));

                if tokio::fs::write(&file_path, &bytes).await.is_ok() {
                    let limit_mb = db
                        .get_settings()
                        .map(|s| s.cache_limit_mb)
                        .unwrap_or(250);
                    if let Ok(evicted) = db.put_media_cache(
                        &msg_id,
                        &file_path.to_string_lossy(),
                        Some(&mime),
                        bytes.len() as i64,
                        limit_mb,
                    ) {
                        for old in evicted {
                            let _ = tokio::fs::remove_file(old).await;
                        }
                    }
                }
                responder.respond(build_media_response(bytes, &mime));
            }
            Err(err) => {
                responder.respond(build_error_response(StatusCode::BAD_GATEWAY, &err));
            }
        }
    });
}

pub fn media_cache_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_cache_dir()
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| format!("Direktori cache tidak tersedia: {e}"))?;
    let dir = base.join("waha-media");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}
