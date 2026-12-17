// HTTP to the engine (spec 019 T018): the contract's REST routes, with the engine's credential on every request: this
// computer's session secret, or a team server's device session (a bearer, T047).
use std::sync::{Arc, RwLock};

pub use reqwest::StatusCode;
use serde::{Serialize, de::DeserializeOwned};

use crate::link::Device;

const SESSION_HEADER: &str = "x-zorel-token"; // packages/contracts session.ts
const ATTACHMENT_NAME_HEADER: &str = "x-file-name"; // packages/contracts routes.ts

/// Who the app is to an engine: one header, read on every request and socket. A team server's also carries the device that signs (its approvals go signed, spec 014 FR-014).
#[derive(Clone)]
pub struct Credential {
    header: Arc<RwLock<(&'static str, String)>>,
    pub device: Option<Arc<Device>>,
}

impl Credential {
    /// Signed in to a team server as a paired device (not this computer's own engine).
    pub fn is_team(&self) -> bool {
        self.device.is_some()
    }

    /// This computer's engine: the per-launch secret.
    pub fn secret(token: String) -> Self {
        Self {
            header: Arc::new(RwLock::new((SESSION_HEADER, token))),
            device: None,
        }
    }

    /// A team server: a device session.
    pub fn device(device: Device, token: &str) -> Self {
        Self {
            header: Arc::new(RwLock::new(("authorization", format!("Bearer {token}")))),
            device: Some(Arc::new(device)),
        }
    }

    /// The header's name and value (marked sensitive: never printed).
    pub fn header(&self) -> (&'static str, reqwest::header::HeaderValue) {
        let (name, value) = self.header.read().map(|h| h.clone()).unwrap_or_default();
        let mut value =
            reqwest::header::HeaderValue::from_str(&value).unwrap_or(reqwest::header::HeaderValue::from_static(""));
        value.set_sensitive(true);
        (name, value)
    }
}

#[derive(Clone)]
pub struct Http {
    base: String,
    client: reqwest::Client,
    pub credential: Credential,
}

#[derive(Debug)]
pub enum HttpError {
    Network(reqwest::Error),
    /// The engine answered with an error status (its JSON body, when there is one, carries the code).
    Status(reqwest::StatusCode, String),
}

impl std::fmt::Display for HttpError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Network(e) => write!(f, "{e}"),
            Self::Status(s, body) => write!(f, "{s}: {body}"),
        }
    }
}

impl std::error::Error for HttpError {}

/// What the page reads of a failed request: the engine's JSON error body when it sent one, else the error's text.
impl From<HttpError> for String {
    fn from(e: HttpError) -> Self {
        e.body_json().map_or_else(|| e.to_string(), |b| b.to_string())
    }
}

impl HttpError {
    /// The engine's error body as JSON (its `_tag`, `message`, …), when it answered with one.
    pub fn body_json(&self) -> Option<serde_json::Value> {
        match self {
            Self::Status(_, body) => serde_json::from_str(body).ok(),
            Self::Network(_) => None,
        }
    }

    /// The engine's own words for a refusal (its `message`), when it sent some.
    pub fn message(&self) -> Option<String> {
        self.body_json()?
            .get("message")?
            .as_str()
            .filter(|m| !m.is_empty())
            .map(str::to_string)
    }

    /// The engine's error tag (its `_tag`, such as "Conflict"), when the answer carries one (parity 8.3).
    pub fn tag(&self) -> Option<String> {
        self.body_json()?.get("_tag")?.as_str().map(str::to_string)
    }
}

impl Http {
    /// A client for the engine at `base` (its origin), with the credential every request carries.
    pub fn new(base: &str, credential: Credential) -> Self {
        Self {
            base: base.to_string(),
            client: reqwest::Client::new(),
            credential,
        }
    }

    /// The engine's address (a team server's origin, or this computer's loopback one).
    pub fn base(&self) -> &str {
        &self.base
    }

    /// A WebSocket request to the engine's `path` (with its query), carrying the credential.
    pub fn socket(&self, path: &str) -> Result<tokio_tungstenite::tungstenite::handshake::client::Request, String> {
        socket_request(
            &format!("{}{path}", self.base.replacen("http", "ws", 1)),
            &self.credential,
        )
    }

    /// A request to `path` with the credential.
    fn to(&self, method: reqwest::Method, path: &str) -> reqwest::RequestBuilder {
        let (name, value) = self.credential.header();
        self.client
            .request(method, format!("{}{path}", self.base))
            .header(name, value)
    }

    pub async fn get<T: DeserializeOwned>(&self, path: &str) -> Result<T, HttpError> {
        Self::read(self.to(reqwest::Method::GET, path).send().await).await
    }

    /// A GET whose body the caller reads as it arrives (`Response::chunk`): an export too large to hold.
    pub async fn stream(&self, path: &str) -> Result<reqwest::Response, HttpError> {
        let response = self
            .to(reqwest::Method::GET, path)
            .send()
            .await
            .map_err(HttpError::Network)?;
        let status = response.status();
        if !status.is_success() {
            return Err(HttpError::Status(status, response.text().await.unwrap_or_default()));
        }
        Ok(response)
    }

    /// A file's bytes as the engine serves it (an attachment).
    pub async fn bytes(&self, path: &str) -> Result<Vec<u8>, HttpError> {
        let response = self.stream(path).await?;
        response.bytes().await.map(|b| b.to_vec()).map_err(HttpError::Network)
    }

    pub async fn post<B: Serialize, T: DeserializeOwned>(&self, path: &str, body: &B) -> Result<T, HttpError> {
        Self::read(self.to(reqwest::Method::POST, path).json(body).send().await).await
    }

    pub async fn patch<B: Serialize, T: DeserializeOwned>(&self, path: &str, body: &B) -> Result<T, HttpError> {
        Self::read(self.to(reqwest::Method::PATCH, path).json(body).send().await).await
    }

    pub async fn put<B: Serialize, T: DeserializeOwned>(&self, path: &str, body: &B) -> Result<T, HttpError> {
        Self::read(self.to(reqwest::Method::PUT, path).json(body).send().await).await
    }

    /// A file's raw bytes (an attachment): its name travels URI-encoded in `x-file-name`, as the web sends it.
    pub async fn upload<T: DeserializeOwned>(
        &self,
        path: &str,
        name: &str,
        mime: &str,
        bytes: Vec<u8>,
    ) -> Result<T, HttpError> {
        Self::read(
            self.to(reqwest::Method::POST, path)
                .header("content-type", mime)
                .header(ATTACHMENT_NAME_HEADER, uri_encode(name))
                .body(bytes)
                .send()
                .await,
        )
        .await
    }

    /// DELETE; the engine answers 204 or a small JSON body, neither read.
    pub async fn delete(&self, path: &str) -> Result<(), HttpError> {
        let response = self
            .to(reqwest::Method::DELETE, path)
            .send()
            .await
            .map_err(HttpError::Network)?;
        match response.status() {
            s if s.is_success() => Ok(()),
            s => Err(HttpError::Status(s, response.text().await.unwrap_or_default())),
        }
    }

    async fn read<T: DeserializeOwned>(sent: reqwest::Result<reqwest::Response>) -> Result<T, HttpError> {
        let response = sent.map_err(HttpError::Network)?;
        let status = response.status();
        if !status.is_success() {
            return Err(HttpError::Status(status, response.text().await.unwrap_or_default()));
        }
        // An empty body (204, or a route that answers nothing) reads as JSON null, so `()`/`Value` callers don't fail.
        let body = response.bytes().await.map_err(HttpError::Network)?;
        let text = if body.is_empty() { &b"null"[..] } else { &body[..] };
        serde_json::from_slice(text).map_err(|e| HttpError::Status(status, format!("bad JSON: {e}")))
    }
}

/// A WebSocket request to `url` carrying the credential (RPC, terminals, the browser panel).
pub fn socket_request(
    url: &str,
    credential: &Credential,
) -> Result<tokio_tungstenite::tungstenite::handshake::client::Request, String> {
    use tokio_tungstenite::tungstenite::client::IntoClientRequest;
    let mut req = url.into_client_request().map_err(|e| e.to_string())?;
    let (name, value) = credential.header();
    req.headers_mut().insert(name, value);
    Ok(req)
}

/// JavaScript's encodeURIComponent: what the engine decodes the file name with.
pub fn uri_encode(s: &str) -> String {
    use std::fmt::Write as _;
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')' => {
                out.push(b as char);
            }
            _ => {
                let _ = write!(out, "%{b:02X}");
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::{HttpError, uri_encode};
    use reqwest::StatusCode;

    #[test]
    fn a_refusal_says_the_engines_words_when_it_has_some() {
        let said = HttpError::Status(StatusCode::BAD_REQUEST, r#"{"message":"npm is missing."}"#.to_string());
        assert_eq!(said.message().as_deref(), Some("npm is missing."));
        let blank = HttpError::Status(StatusCode::BAD_REQUEST, r#"{"message":""}"#.to_string());
        assert_eq!(blank.message(), None, "an empty message is none");
        assert_eq!(
            HttpError::Status(StatusCode::BAD_REQUEST, "oops".into()).message(),
            None
        );
    }

    #[test]
    fn a_refusal_says_its_engine_tag_when_it_has_one() {
        let conflict = HttpError::Status(StatusCode::CONFLICT, r#"{"_tag":"Conflict"}"#.to_string());
        assert_eq!(conflict.tag().as_deref(), Some("Conflict"));
        let plain = HttpError::Status(StatusCode::BAD_REQUEST, "not json".to_string());
        assert_eq!(plain.tag(), None);
    }

    #[test]
    fn the_page_reads_the_engines_error_body_or_the_error() {
        let json = HttpError::Status(StatusCode::CONFLICT, r#"{"_tag":"Conflict"}"#.to_string());
        assert_eq!(String::from(json), r#"{"_tag":"Conflict"}"#);
        let plain = HttpError::Status(StatusCode::BAD_GATEWAY, "down".to_string());
        assert_eq!(String::from(plain), "502 Bad Gateway: down");
    }

    #[test]
    fn names_are_encoded_like_encode_uri_component() {
        assert_eq!(
            uri_encode("relatório final (v2).pdf"),
            "relat%C3%B3rio%20final%20(v2).pdf"
        );
    }
}
