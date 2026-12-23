// Spec 036 phase 3 (bridge slice): what the page cannot do itself because it cannot hold the engine's secret or a
// WebSocket. Uploads and sockets go through here; the secret and the Origin are added in Rust, never in the page.
use std::sync::LazyLock;

use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use tauri::{
    State,
    ipc::{Channel, InvokeBody, Request},
};
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::{Message, protocol::CloseFrame};

use crate::engine::{Engine, Handles};

/// The engine's base URL (no secret): for "Copy call address" and the like.
#[tauri::command]
pub fn engine_base(engine: State<'_, Engine>) -> Result<String, String> {
    engine.base()
}

/// An engine path the page may name: `/api/...` only (the query included), so nothing the page sends can change the
/// scheme or the host the base URL gives.
fn api_path(path: &str) -> Result<&str, String> {
    let (route, _) = path.split_once('?').unwrap_or((path, ""));
    let bad = !path.starts_with("/api/")
        || route.contains("//")
        || route.contains("..")
        || path
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || c == '\\' || c == '#');
    if bad {
        Err(format!("not an engine path: {path}"))
    } else {
        Ok(path)
    }
}

/// A chat id as the engine makes them: letters, digits, `-` and `_` (it goes into a path).
fn chat_id(id: &str) -> Result<&str, String> {
    let ok = !id.is_empty() && id.len() <= 128 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if ok { Ok(id) } else { Err("bad chat id".into()) }
}

/// What `encodeURIComponent` made, back to text.
fn uri_decode(s: &str) -> Result<String, String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = s.get(i + 1..i + 3).ok_or("bad file name")?;
            out.push(u8::from_str_radix(hex, 16).map_err(|_| "bad file name")?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| "bad file name".into())
}

fn header<'a>(request: &'a Request<'_>, name: &str) -> Result<&'a str, String> {
    request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| format!("missing header {name}"))
}

/// Where an upload goes: the artifacts route when `x-upload-path` is sent (only `/api/artifacts/upload`, with its query),
/// otherwise the chat's attachments route from `x-chat-id`.
fn upload_target(upload_path: Option<&str>, chat: Option<&str>) -> Result<String, String> {
    if let Some(path) = upload_path {
        let route = path.split_once('?').map_or(path, |(route, _)| route);
        if route != "/api/artifacts/upload" {
            return Err(format!("not an upload path: {path}"));
        }
        return api_path(path).map(str::to_string);
    }
    let chat = chat.ok_or("missing header x-chat-id")?;
    Ok(format!("/api/chats/{}/attachments", chat_id(chat)?))
}

/// A file upload: the body is the raw bytes, the headers are `x-file-name` (URI-encoded), `x-file-type` and either
/// `x-chat-id` (a chat attachment, `POST /api/chats/{id}/attachments`) or `x-upload-path` (an artifact,
/// `POST /api/artifacts/upload?...`). Wraps `zorel_wire::Http::upload` and returns the JSON the engine answers.
#[tauri::command]
pub async fn engine_upload(engine: State<'_, Engine>, request: Request<'_>) -> Result<Value, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("upload: the body must be raw bytes".into());
    };
    let get = |name: &str| request.headers().get(name).and_then(|v| v.to_str().ok());
    let path = upload_target(get("x-upload-path"), get("x-chat-id"))?;
    let name = uri_decode(header(&request, "x-file-name")?)?;
    let mime = header(&request, "x-file-type")?.to_string();
    let (bytes, http) = (bytes.clone(), engine.http()?);
    Ok(http.upload::<Value>(&path, &name, &mime, bytes).await?)
}

/// The bytes of a GET route behind the engine's secret (an attachment's picture): the page cannot hold the secret, so it asks here.
/// Only `/api/` paths; at most 64 MiB. Returns the raw bytes (an ArrayBuffer on the page).
#[tauri::command]
pub async fn engine_download(engine: State<'_, Engine>, path: String) -> Result<tauri::ipc::Response, String> {
    const MAX: usize = 64 * 1024 * 1024;
    let (path, http) = (api_path(&path)?.to_string(), engine.http()?);
    let bytes = http.bytes(&path).await?;
    if bytes.len() > MAX {
        return Err("too large to show".into());
    }
    Ok(tauri::ipc::Response::new(bytes))
}

/// A file name that is only a name: no folders, no control characters, never empty, short.
fn plain_name(name: &str) -> String {
    let last = name.rsplit(['/', '\\']).next().unwrap_or("");
    let clean: String = last.chars().filter(|c| !c.is_control()).collect();
    let clean = clean.trim().trim_start_matches('.').to_string();
    let clean: String = clean.chars().take(120).collect();
    if clean.is_empty() { "attachment".into() } else { clean }
}

/// Only these types are opened from here: pictures, sound, video, documents and plain data the system's viewer shows and
/// never runs. Anything else (a script, a shortcut, a web page, a macro document, no extension) is refused: a list of
/// what runs would always miss one (.terminal, .hta, .webloc, .html were not on it).
fn is_passive(name: &str) -> bool {
    const PASSIVE: [&str; 36] = [
        "png", "jpg", "jpeg", "gif", "webp", "bmp", "tif", "tiff", "heic", "avif", "pdf", "txt", "md", "csv", "tsv",
        "json", "rtf", "docx", "xlsx", "pptx", "odt", "ods", "odp", "mp3", "m4a", "wav", "flac", "ogg", "aac", "mp4",
        "mov", "m4v", "webm", "mkv", "log", "ico",
    ];
    name.rsplit_once('.')
        .is_some_and(|(_, ext)| PASSIVE.iter().any(|p| p.eq_ignore_ascii_case(ext)))
}

/// Saves a copy of an attachment in the temporary folder and opens it with the app the system picks for it.
#[tauri::command]
pub async fn open_attachment(
    app: tauri::AppHandle,
    engine: State<'_, Engine>,
    id: String,
    name: String,
) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let id = chat_id(&id)?.to_string();
    let name = plain_name(&name);
    if !is_passive(&name) {
        return Err("this kind of file is not opened from here".into());
    }
    let http = engine.http()?;
    let route = format!("/api/attachments/{id}");
    let bytes = http.bytes(&route).await.map_err(|e| e.to_string())?;
    let folder = std::env::temp_dir().join("zorel-attachments").join(&id);
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let file = folder.join(&name);
    std::fs::write(&file, bytes).map_err(|e| e.to_string())?;
    app.opener()
        .open_path(file.to_string_lossy(), None::<&str>)
        .map_err(|e| format!("open: {e}"))
}

/// What the page sends up a socket.
enum Up {
    Text(String),
    Binary(Vec<u8>),
    Close,
}

/// The page's sockets by id: each a sender into its pump.
static SOCKETS: LazyLock<Handles<mpsc::UnboundedSender<Up>>> = LazyLock::new(Default::default);

/// A frame from the engine as the page's event; None for frames the page does not see (ping, pong). A binary frame is
/// base64 text on the way to the page (a JSON array of numbers is about four times as large, and live editing and the
/// browser panel send many); the page's `toBytes` reads it.
fn frame_event(message: Message) -> Option<Value> {
    match message {
        Message::Text(text) => Some(json!({ "kind": "text", "text": text.as_str() })),
        Message::Binary(bytes) => Some(json!({ "kind": "binary", "bytes": BASE64.encode(&bytes) })),
        Message::Close(frame) => Some(json!({ "kind": "close", "code": frame.map(|f| u16::from(f.code)) })),
        Message::Ping(_) | Message::Pong(_) | Message::Frame(_) => None,
    }
}

/// The dumb pipe: the engine's frames go to `emit` (false = the page is gone), the page's go up. Ends with exactly one
/// `close` event, whichever side ends it.
async fn pump<S>(mut socket: S, mut up: mpsc::UnboundedReceiver<Up>, emit: impl Fn(Value) -> bool)
where
    S: futures_util::Stream<Item = Result<Message, tokio_tungstenite::tungstenite::Error>>
        + futures_util::Sink<Message>
        + Unpin,
{
    if !emit(json!({ "kind": "open" })) {
        return;
    }
    let mut code: Option<u16> = None;
    loop {
        tokio::select! {
            sent = up.recv() => match sent {
                Some(Up::Text(text)) => if socket.send(Message::text(text)).await.is_err() { break },
                Some(Up::Binary(bytes)) => if socket.send(Message::binary(bytes)).await.is_err() { break },
                Some(Up::Close) | None => {
                    let _ = socket.send(Message::Close(None::<CloseFrame>)).await;
                    break;
                }
            },
            got = socket.next() => match got {
                Some(Ok(message)) => {
                    let closing = matches!(message, Message::Close(_));
                    if let Some(event) = frame_event(message) {
                        if closing {
                            code = event["code"].as_u64().map(|c| c as u16);
                            break;
                        }
                        if !emit(event) { return }
                    }
                }
                _ => break,
            },
        }
    }
    emit(json!({ "kind": "close", "code": code }));
}

/// Opens a WebSocket to an engine path starting `/api/` (query included); events go to `on_event` as
/// `{kind:"open"}`, `{kind:"text",text}`, `{kind:"binary",bytes}`, `{kind:"close",code|null}`. Returns the socket's id.
#[tauri::command]
pub async fn engine_socket_open(
    engine: State<'_, Engine>,
    path: String,
    on_event: Channel<Value>,
) -> Result<u64, String> {
    let http = engine.http()?;
    let request = socket_request(&http, api_path(&path)?)?;
    let (socket, _) = tokio_tungstenite::connect_async(request)
        .await
        .map_err(|e| e.to_string())?;
    let (tx, rx) = mpsc::unbounded_channel();
    let id = SOCKETS.insert(tx);
    tokio::spawn(async move {
        pump(socket, rx, |event| on_event.send(event).is_ok()).await;
        SOCKETS.remove(id);
    });
    Ok(id)
}

/// The engine's secret (header) and an Origin that matches its host, both added here.
fn socket_request(
    http: &zorel_wire::http::Http,
    path: &str,
) -> Result<tokio_tungstenite::tungstenite::handshake::client::Request, String> {
    let mut request = http.socket(path)?;
    let origin = http.base().parse().map_err(|_| "bad engine address".to_string())?;
    request.headers_mut().insert("origin", origin);
    Ok(request)
}

#[tauri::command]
pub async fn engine_socket_send(id: u64, text: String) -> Result<(), String> {
    SOCKETS
        .get(id)
        .ok_or("the socket is closed")?
        .send(Up::Text(text))
        .map_err(|_| "the socket is closed".to_string())
}

/// One binary frame up a socket (live editing's Yjs messages): the body is the raw bytes, the header `x-socket-id` the
/// id `engine_socket_open` returned. A text frame still goes through `engine_socket_send`.
#[tauri::command]
pub async fn engine_socket_send_binary(request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("socket: the body must be raw bytes".into());
    };
    let id: u64 = header(&request, "x-socket-id")?
        .parse()
        .map_err(|_| "bad socket id".to_string())?;
    SOCKETS
        .get(id)
        .ok_or("the socket is closed")?
        .send(Up::Binary(bytes.clone()))
        .map_err(|_| "the socket is closed".to_string())
}

#[tauri::command]
pub fn engine_socket_close(id: u64) {
    // A pump that already ended has dropped its receiver: nothing is left to close.
    if let Some(socket) = SOCKETS.get(id) {
        let _ = socket.send(Up::Close);
    }
}

#[cfg(test)]
mod tests {
    use super::{is_passive, plain_name, upload_target};

    #[test]
    fn a_file_name_is_only_a_name() {
        assert_eq!(plain_name("../../etc/passwd"), "passwd");
        assert_eq!(plain_name("C:\\dir\\photo.png"), "photo.png");
        assert_eq!(plain_name(".hidden"), "hidden");
        assert_eq!(plain_name(""), "attachment");
        assert_eq!(plain_name("a\nb.txt"), "ab.txt");
    }

    #[test]
    fn only_passive_types_are_opened() {
        for name in ["photo.PNG", "notes.txt", "report.pdf", "sheet.xlsx", "clip.mp4"] {
            assert!(is_passive(name), "{name}");
        }
        for name in [
            "setup.EXE",
            "run.sh",
            "x.command",
            "Thing.app",
            "a.ps1",
            "x.terminal",
            "x.hta",
            "x.webloc",
            "page.html",
            "pic.svg",
            "macro.docm",
            "noext",
            "photo.png.exe",
        ] {
            assert!(!is_passive(name), "{name}");
        }
    }

    use std::sync::{Arc, Mutex};

    use tokio::net::TcpListener;
    use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;

    use super::*;

    #[test]
    fn only_api_paths_pass() {
        for ok in [
            "/api/terminals?chat=c1&cols=80&rows=24",
            "/api/browser/x",
            "/api/a?next=http://x",
        ] {
            assert_eq!(api_path(ok), Ok(ok));
        }
        for bad in [
            "",
            "api/x",
            "/apix",
            "/api",
            "http://evil/api/x",
            "//evil/api/x",
            "/api//evil",
            "/api/../x",
            "/other/api/",
            "/api/x y",
            "/api/x\r\nHost: e",
            "/api/a\\b",
            "/api/a#f",
            "@evil/api/",
        ] {
            assert!(api_path(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn an_upload_goes_to_a_chat_or_to_artifacts_and_nowhere_else() {
        assert_eq!(upload_target(None, Some("c-1")).unwrap(), "/api/chats/c-1/attachments");
        assert!(upload_target(None, None).is_err());
        assert!(upload_target(None, Some("../x")).is_err());
        assert_eq!(
            upload_target(Some("/api/artifacts/upload"), None).unwrap(),
            "/api/artifacts/upload"
        );
        assert_eq!(
            upload_target(Some("/api/artifacts/upload?chat=c1&title=a%20b"), Some("ignored")).unwrap(),
            "/api/artifacts/upload?chat=c1&title=a%20b"
        );
        for bad in [
            "/api/chats/c1/attachments",
            "/api/artifacts/upload/../x",
            "/api/artifacts/uploads",
            "/api/artifacts/upload?a b",
            "https://x/api/artifacts/upload",
        ] {
            assert!(upload_target(Some(bad), None).is_err(), "{bad}");
        }
    }

    #[test]
    fn chat_ids_are_plain() {
        assert!(chat_id("abc-12_X").is_ok());
        for bad in ["", "a/b", "a b", "../x", "a?b"] {
            assert!(chat_id(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn names_decode_like_decode_uri_component() {
        assert_eq!(
            uri_decode("relat%C3%B3rio%20final%20(v2).pdf").unwrap(),
            "relatório final (v2).pdf"
        );
        assert!(uri_decode("bad%2").is_err());
        assert!(uri_decode("bad%zz").is_err());
        assert!(uri_decode("%FF").is_err(), "not utf-8");
    }

    #[test]
    fn frames_map_to_page_events() {
        assert_eq!(
            frame_event(Message::text("hi")),
            Some(json!({"kind":"text","text":"hi"}))
        );
        assert_eq!(
            frame_event(Message::binary(vec![1u8, 2, 255])),
            Some(json!({"kind":"binary","bytes":"AQL/"}))
        );
        let close = |code| {
            frame_event(Message::Close(Some(CloseFrame {
                code,
                reason: "".into(),
            })))
        };
        assert_eq!(close(CloseCode::from(4000)), Some(json!({"kind":"close","code":4000})));
        assert_eq!(
            frame_event(Message::Close(None)),
            Some(json!({"kind":"close","code":null}))
        );
        assert_eq!(frame_event(Message::Ping(vec![].into())), None);
    }

    /// A fake engine: checks the secret and the Origin on the handshake, echoes text as text, answers "bin" with a
    /// binary frame, echoes binary frames back reversed and answers "end" with a close 4000.
    #[allow(clippy::result_large_err)] // the handshake callback's signature is tungstenite's
    async fn fake_engine() -> (String, Arc<Mutex<Vec<(String, String)>>>) {
        use tokio_tungstenite::tungstenite::handshake::server::{Request, Response};
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = seen.clone();
        tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let check = |req: &Request, resp: Response| {
                let h = |n: &str| {
                    req.headers()
                        .get(n)
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or("")
                        .to_string()
                };
                log.lock().unwrap().push((h("x-zorel-token"), h("origin")));
                log.lock().unwrap().push((req.uri().to_string(), String::new()));
                Ok(resp)
            };
            let mut ws = tokio_tungstenite::accept_hdr_async(stream, check).await.unwrap();
            while let Some(Ok(message)) = ws.next().await {
                match message {
                    Message::Text(t) if t.as_str() == "bin" => ws.send(Message::binary(vec![9u8, 8])).await.unwrap(),
                    Message::Binary(b) => ws
                        .send(Message::binary(b.iter().rev().copied().collect::<Vec<u8>>()))
                        .await
                        .unwrap(),
                    Message::Text(t) if t.as_str() == "end" => {
                        let frame = CloseFrame {
                            code: CloseCode::from(4000),
                            reason: "".into(),
                        };
                        ws.send(Message::Close(Some(frame))).await.unwrap();
                    }
                    Message::Text(t) => ws.send(Message::text(format!("echo {t}"))).await.unwrap(),
                    Message::Close(_) => break,
                    _ => {}
                }
            }
        });
        (base, seen)
    }

    async fn open(
        base: &str,
    ) -> (
        mpsc::UnboundedSender<Up>,
        mpsc::UnboundedReceiver<Value>,
        tokio::task::JoinHandle<()>,
    ) {
        use zorel_wire::http::{Credential, Http};
        let http = Http::new(base, Credential::secret("s3cret".into()));
        let request = socket_request(&http, "/api/terminals?chat=c1").unwrap();
        let (socket, _) = tokio_tungstenite::connect_async(request).await.unwrap();
        let (up_tx, up_rx) = mpsc::unbounded_channel();
        let (ev_tx, ev_rx) = mpsc::unbounded_channel();
        let task = tokio::spawn(pump(socket, up_rx, move |e| ev_tx.send(e).is_ok()));
        (up_tx, ev_rx, task)
    }

    #[tokio::test]
    async fn the_pipe_carries_text_binary_and_the_engines_close_code() {
        let (base, seen) = fake_engine().await;
        let (up, mut events, task) = open(&base).await;
        assert_eq!(events.recv().await.unwrap(), json!({"kind":"open"}));
        up.send(Up::Text("hello".into())).unwrap();
        assert_eq!(events.recv().await.unwrap(), json!({"kind":"text","text":"echo hello"}));
        up.send(Up::Text("bin".into())).unwrap();
        assert_eq!(events.recv().await.unwrap(), json!({"kind":"binary","bytes":"CQg="}));
        // A binary frame up goes out as binary, whole (all 256 byte values), and comes back the same way.
        let all: Vec<u8> = (0..=255u8).collect();
        up.send(Up::Binary(all.clone())).unwrap();
        let back: Vec<u8> = all.iter().rev().copied().collect();
        assert_eq!(
            events.recv().await.unwrap(),
            json!({"kind":"binary","bytes":BASE64.encode(&back)})
        );
        up.send(Up::Text("end".into())).unwrap();
        assert_eq!(events.recv().await.unwrap(), json!({"kind":"close","code":4000}));
        task.await.unwrap();
        assert!(events.recv().await.is_none(), "exactly one close");
        let seen = seen.lock().unwrap();
        assert_eq!(
            seen[0],
            ("s3cret".to_string(), base.clone()),
            "secret and origin added in Rust"
        );
        assert_eq!(seen[1].0, "/api/terminals?chat=c1");
    }

    #[tokio::test]
    async fn the_page_closing_ends_the_pipe_with_a_close_event() {
        let (base, _) = fake_engine().await;
        let (up, mut events, task) = open(&base).await;
        events.recv().await.unwrap();
        up.send(Up::Close).unwrap();
        assert_eq!(events.recv().await.unwrap(), json!({"kind":"close","code":null}));
        task.await.unwrap();
    }
}
