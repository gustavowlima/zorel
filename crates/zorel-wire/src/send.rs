// Sending a message into a chat (Home's new chat and the chat screen): upload the files first (raw bytes, the name in
// `x-file-name`), then RPC `send` with their ids and a client id for idempotency. A failed step says which one (SendError);
// the app words it for the composer under the box.
use std::path::{Path, PathBuf};

use serde_json::json;

use crate::{http::Http, rpc::Rpc, types::Attachment};

/// The step that failed, for the app to say in the person's language.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SendError {
    /// This file didn't upload (its name).
    Upload(String),
    /// The engine refused the send, or didn't answer it.
    Chat,
}

pub async fn deliver(http: &Http, rpc: &Rpc, chat_id: &str, text: &str, files: Vec<PathBuf>) -> Result<(), SendError> {
    let attachment_ids = upload_all(http, chat_id, files).await?;
    let mut payload =
        json!({ "chatId": chat_id, "clientId": format!("native-{}", super::random_hex(16)), "text": text });
    if !attachment_ids.is_empty() {
        payload["attachmentIds"] = json!(attachment_ids);
    }
    rpc.call::<serde_json::Value>("send", Some(payload))
        .await
        .map(|_| ())
        .map_err(|_| SendError::Chat)
}

/// "Send now" from the queue: into the reply in progress when its engine takes it (true), else that reply stops and
/// this is a turn of its own (false).
pub async fn steer(http: &Http, rpc: &Rpc, chat_id: &str, text: &str, files: Vec<PathBuf>) -> Result<bool, SendError> {
    let attachment_ids = upload_all(http, chat_id, files).await?;
    let mut payload = json!({ "chatId": chat_id, "text": text });
    if !attachment_ids.is_empty() {
        payload["attachmentIds"] = json!(attachment_ids);
    }
    rpc.call::<serde_json::Value>("steer", Some(payload))
        .await
        .map(|v| v["joined"].as_bool().unwrap_or(false))
        .map_err(|_| SendError::Chat)
}

/// Uploads the files a message carries; their attachment ids.
async fn upload_all(http: &Http, chat_id: &str, files: Vec<PathBuf>) -> Result<Vec<String>, SendError> {
    let mut attachment_ids = Vec::new();
    for path in files {
        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        let failed = || SendError::Upload(name.clone());
        let bytes = std::fs::read(&path).map_err(|_| failed())?;
        let attachment: Attachment = http
            .upload(
                &format!("/api/chats/{chat_id}/attachments"),
                &name,
                mime_of(&path),
                bytes,
            )
            .await
            .map_err(|_| failed())?;
        attachment_ids.push(attachment.id);
    }
    Ok(attachment_ids)
}

/// A file's media type by its extension (the engine stores it with the attachment).
fn mime_of(path: &Path) -> &'static str {
    const TYPES: [(&str, &str); 14] = [
        ("png", "image/png"),
        ("jpg", "image/jpeg"),
        ("jpeg", "image/jpeg"),
        ("gif", "image/gif"),
        ("webp", "image/webp"),
        ("bmp", "image/bmp"),
        ("tiff", "image/tiff"),
        ("svg", "image/svg+xml"),
        ("pdf", "application/pdf"),
        ("txt", "text/plain"),
        ("md", "text/markdown"),
        ("csv", "text/csv"),
        ("json", "application/json"),
        ("html", "text/html"),
    ];
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    TYPES
        .iter()
        .find(|(e, _)| *e == ext)
        .map_or("application/octet-stream", |(_, m)| m)
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::mime_of;

    #[test]
    fn a_picture_is_sent_with_its_own_type_whatever_the_case_of_its_name() {
        assert_eq!(mime_of(Path::new("/tmp/zorel-paste-1.png")), "image/png");
        assert_eq!(mime_of(Path::new("/tmp/SCAN.TIFF")), "image/tiff");
        assert_eq!(mime_of(Path::new("/tmp/zorel-paste-2.bmp")), "image/bmp");
        assert_eq!(mime_of(Path::new("/tmp/notes")), "application/octet-stream");
    }
}
