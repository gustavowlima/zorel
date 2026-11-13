// Signing in to a team server (T047, spec 014 M4 devices): the app is one of the person's devices. It makes its own
// P-256 key, opens the server's /link page in the system browser (where the person signs in their usual way: passkey,
// password, the authenticator code), and the page, once they press Connect, sends a one-time code back to this app on
// a loopback port. The app claims the code with its public key; the server answers with the device's id, already
// confirmed (the person confirmed it on that page). From then on it asks for one-hour sessions by signing a challenge,
// and signs each approval. The key and the id stay in the system keychain, one entry per server; forgetting the
// server deletes them.
use std::time::Duration;

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use p256::ecdsa::{Signature, SigningKey, VerifyingKey, signature::Signer};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
};

const KEYCHAIN: &str = "Zorel";
/// How long the browser page may take (signing in included) before the app stops waiting.
const LINK_WITHIN: Duration = Duration::from_secs(10 * 60);
/// A session lasts an hour (devices.ts SESSION_MS): a new one is asked for before that.
pub const RENEW_EVERY: Duration = Duration::from_secs(50 * 60);

/// This app as a device of one server: its id there and its private key.
pub struct Device {
    pub origin: String,
    pub id: String,
    key: SigningKey,
}

#[derive(Serialize, Deserialize)]
struct Stored {
    id: String,
    key: String,
}

#[derive(Debug)]
pub enum LinkError {
    /// No device for this server yet (or it was revoked): sign in.
    SignedOut,
    Network(String),
    /// The server refused (a stale code, a revoked device).
    Refused(String),
    Keychain(String),
}

impl std::fmt::Display for LinkError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::SignedOut => write!(f, "signed out"),
            Self::Network(e) | Self::Refused(e) | Self::Keychain(e) => write!(f, "{e}"),
        }
    }
}

fn entry(origin: &str) -> Result<keyring::Entry, LinkError> {
    keyring::Entry::new(KEYCHAIN, origin).map_err(|e| LinkError::Keychain(e.to_string()))
}

impl Device {
    /// This server's device from the keychain; SignedOut when there is none.
    pub fn stored(origin: &str) -> Result<Self, LinkError> {
        let raw = match entry(origin)?.get_password() {
            Ok(raw) => raw,
            Err(keyring::Error::NoEntry) => return Err(LinkError::SignedOut),
            Err(e) => return Err(LinkError::Keychain(e.to_string())),
        };
        let s: Stored = serde_json::from_str(&raw).map_err(|_| LinkError::SignedOut)?;
        let bytes = B64.decode(s.key).map_err(|_| LinkError::SignedOut)?;
        let key = SigningKey::from_slice(&bytes).map_err(|_| LinkError::SignedOut)?;
        Ok(Self {
            origin: origin.into(),
            id: s.id,
            key,
        })
    }

    fn save(&self) -> Result<(), LinkError> {
        let s = Stored {
            id: self.id.clone(),
            key: B64.encode(self.key.to_bytes()),
        };
        entry(&self.origin)?
            .set_password(&serde_json::to_string(&s).unwrap_or_default())
            .map_err(|e| LinkError::Keychain(e.to_string()))
    }

    /// Deletes this server's device from the keychain (forgetting the server signs out on this computer).
    pub fn forget(origin: &str) {
        if let Ok(e) = entry(origin)
            && let Err(e) = e.delete_credential()
            && !matches!(e, keyring::Error::NoEntry)
        {
            eprintln!("link: couldn't delete the device of {origin}: {e}");
        }
    }

    /// `text` signed as WebCrypto's ECDSA P-256 SHA-256 (r‖s), base64url, as the server verifies.
    fn sign(&self, text: &str) -> String {
        let signature: Signature = self.key.sign(text.as_bytes());
        B64.encode(signature.to_bytes())
    }

    /// A one-hour session (a bearer token), by signing "<id>.session.<timestamp>.<nonce>".
    pub async fn session(&self) -> Result<String, LinkError> {
        let (timestamp, nonce) = (now_ms(), super::random_hex(16));
        let body = json!({
            "timestamp": timestamp,
            "nonce": nonce,
            "signature": self.sign(&format!("{}.session.{timestamp}.{nonce}", self.id)),
        });
        let answer = post(&format!("{}/api/devices/{}/session", self.origin, self.id), &body, None).await?;
        answer["token"]
            .as_str()
            .map(String::from)
            .ok_or_else(|| LinkError::Refused("no token".into()))
    }

    /// An approval, signed "<id>.approve.<approvalId>.<outcome>.<timestamp>.<nonce>" (a device's plain decide is
    /// refused, spec 014 FR-014).
    pub async fn approve(
        &self,
        bearer: (&'static str, String),
        approval: &str,
        outcome: &str,
    ) -> Result<(), LinkError> {
        let (timestamp, nonce) = (now_ms(), super::random_hex(16));
        let body = json!({
            "approvalId": approval,
            "outcome": outcome,
            "timestamp": timestamp,
            "nonce": nonce,
            "signature": self.sign(&format!("{}.approve.{approval}.{outcome}.{timestamp}.{nonce}", self.id)),
        });
        post(
            &format!("{}/api/devices/{}/approve", self.origin, self.id),
            &body,
            Some(bearer),
        )
        .await
        .map(|_| ())
    }
}

/// Signs in to `origin` through the browser and keeps the new device in the keychain. `open` shows a page in the
/// system browser.
pub async fn link(origin: String, open: impl FnOnce(String)) -> Result<Device, LinkError> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| LinkError::Network(e.to_string()))?;
    let port = listener
        .local_addr()
        .map_err(|e| LinkError::Network(e.to_string()))?
        .port();
    let state = super::random_hex(16);
    open(format!("{origin}/link?port={port}&state={state}"));
    let code = tokio::time::timeout(LINK_WITHIN, wait_for_code(&listener, &state))
        .await
        .map_err(|_| LinkError::Refused("the browser didn't come back".into()))??;

    let mut seed = [0u8; 32];
    getrandom::fill(&mut seed).map_err(|e| LinkError::Keychain(e.to_string()))?;
    let key = SigningKey::from_slice(&seed).map_err(|e| LinkError::Keychain(e.to_string()))?;
    let point = VerifyingKey::from(&key).to_sec1_point(false);
    let (Some(x), Some(y)) = (point.x(), point.y()) else {
        return Err(LinkError::Keychain("no public key".into()));
    };
    let body = json!({
        "code": code,
        "name": device_name(),
        "publicKey": { "kty": "EC", "crv": "P-256", "x": B64.encode(x), "y": B64.encode(y) },
    });
    let answer = post(&format!("{origin}/api/devices/claim"), &body, None).await?;
    let id = answer["deviceId"]
        .as_str()
        .ok_or_else(|| LinkError::Refused("no device".into()))?
        .to_string();
    let device = Device { origin, id, key };
    device.save()?;
    Ok(device)
}

/// Accepts loopback requests until one brings the code with our state; each gets a small page back.
async fn wait_for_code(listener: &TcpListener, state: &str) -> Result<String, LinkError> {
    loop {
        let (mut socket, _) = listener.accept().await.map_err(|e| LinkError::Network(e.to_string()))?;
        let mut buf = vec![0u8; 4096];
        let n = socket.read(&mut buf).await.unwrap_or(0);
        let request = String::from_utf8_lossy(&buf[..n]);
        let found = code_from(&request, state);
        let page = if found.is_some() { LINKED_PAGE } else { "" };
        let status = if found.is_some() { "200 OK" } else { "404 Not Found" };
        let reply = format!(
            "HTTP/1.1 {status}\r\ncontent-type: text/html; charset=utf-8\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{page}",
            page.len()
        );
        let _ = socket.write_all(reply.as_bytes()).await;
        if let Some(code) = found {
            return Ok(code);
        }
    }
}

/// The code from "GET /linked?state=…&code=… HTTP/1.1" when the state is ours.
fn code_from(request: &str, state: &str) -> Option<String> {
    let target = request
        .lines()
        .next()?
        .strip_prefix("GET /linked?")?
        .split(' ')
        .next()?;
    let mut code = None;
    let mut ours = false;
    for pair in target.split('&') {
        match pair.split_once('=') {
            Some(("state", s)) => ours = s == state,
            Some(("code", c)) if c.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') => {
                code = Some(c.to_string())
            }
            _ => {}
        }
    }
    code.filter(|c| ours && !c.is_empty())
}

/// What the browser tab shows once the app has the code (it can be closed).
const LINKED_PAGE: &str = "<!doctype html><meta charset=utf-8><title>Zorel</title><body style=\"margin:0;height:100vh;display:grid;place-items:center;font:15px -apple-system,system-ui,sans-serif;background:#0d0d0d;color:#e8e8e8\"><p>Zorel is connected. You can close this tab.</p></body>";

/// How the device shows in the person's list on the server.
fn device_name() -> String {
    let os = match std::env::consts::OS {
        "macos" => "macOS",
        "windows" => "Windows",
        "linux" => "Linux",
        other => other,
    };
    format!("Zorel · {os}")
}

async fn post(url: &str, body: &Value, bearer: Option<(&'static str, String)>) -> Result<Value, LinkError> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| LinkError::Network(e.to_string()))?;
    let mut req = client.post(url).json(body);
    if let Some((name, value)) = bearer {
        req = req.header(name, value);
    }
    let r = req.send().await.map_err(|e| LinkError::Network(e.to_string()))?;
    let status = r.status();
    let answer: Value = r.json().await.unwrap_or(Value::Null);
    match status.as_u16() {
        200..=299 => Ok(answer),
        // A device that is gone (revoked, or the server's data was reset): sign in again.
        403 | 404 if answer["error"] == "device_not_active" || url.ends_with("/session") => Err(LinkError::SignedOut),
        _ => Err(LinkError::Refused(
            answer["error"].as_str().unwrap_or(status.as_str()).to_string(),
        )),
    }
}

fn now_ms() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis())
}

#[cfg(test)]
mod tests {
    use super::code_from;

    #[test]
    fn the_code_comes_back_only_with_our_state() {
        let ok = "GET /linked?state=abc&code=Zx-9_q HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n";
        assert_eq!(code_from(ok, "abc").as_deref(), Some("Zx-9_q"));
        assert_eq!(code_from(ok, "other"), None);
        assert_eq!(code_from("GET /linked?code=Zx HTTP/1.1", "abc"), None); // no state
        assert_eq!(code_from("GET /linked?state=abc&code=a%20b HTTP/1.1", "abc"), None); // not a code
        assert_eq!(code_from("GET /favicon.ico HTTP/1.1", "abc"), None);
    }
}
