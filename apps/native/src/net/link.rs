// Signing in to a team server (T047, spec 014 M4 devices): the app is one of the person's devices, and that's the only
// way in (no password, no e-mail, no browser). The person types the server's address and a one-time code: an invite
// (then their name too: the claim makes them), one another of their devices made, or one the server printed
// (`zorel-server pair`). The app makes its own P-256 key and claims the code with the public half. From then on it
// asks for one-hour sessions by signing a challenge, and signs each approval and each code for another computer. The
// key and the id stay in the system keychain, one entry per server; forgetting the server deletes them.
use std::time::Duration;

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use p256::ecdsa::{Signature, SigningKey, VerifyingKey, signature::Signer};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

const KEYCHAIN: &str = "Zorel";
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
    /// The server refused (a stale code, a revoked device), with its reason.
    Refused(String),
    /// The code is an invite: the person's name must come with it (nothing was spent).
    NameNeeded,
    Keychain(String),
}

impl std::fmt::Display for LinkError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::SignedOut => write!(f, "signed out"),
            Self::NameNeeded => write!(f, "name needed"),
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

    /// A one-time code for another computer of the same person (10 minutes), signed "<id>.pair.<timestamp>.<nonce>":
    /// a session alone can't make one.
    pub async fn code_for_another(&self, bearer: (&'static str, String)) -> Result<String, LinkError> {
        self.pairing(bearer).await.map(|p| p.code)
    }

    /// The same request with all the server answers: the code, when it ends (epoch ms) and the QR's text
    /// (`{v, url, code, fp}`, the server's key fingerprint in it) that Settings › Phone draws.
    pub async fn pairing(&self, bearer: (&'static str, String)) -> Result<Pairing, LinkError> {
        let (timestamp, nonce) = (now_ms(), super::random_hex(16));
        let body = json!({
            "timestamp": timestamp,
            "nonce": nonce,
            "signature": self.sign(&format!("{}.pair.{timestamp}.{nonce}", self.id)),
        });
        let answer = post(
            &format!("{}/api/devices/{}/pair", self.origin, self.id),
            &body,
            Some(bearer),
        )
        .await?;
        let code = answer["code"]
            .as_str()
            .map(String::from)
            .ok_or_else(|| LinkError::Refused("no code".into()))?;
        Ok(Pairing {
            code,
            expires_at: answer["expiresAt"].as_f64().unwrap_or_default(),
            qr: answer["qr"].as_str().map(String::from),
        })
    }
}

/// A code for another device of the person, as the server made it (POST /api/devices/:id/pair).
#[derive(Clone, Debug, PartialEq)]
pub struct Pairing {
    pub code: String,
    /// When it stops working (epoch ms); 0 when the server didn't say.
    pub expires_at: f64,
    /// The QR's text; absent from older servers.
    pub qr: Option<String>,
}

/// What a device is (the contract's DeviceKind): what it said when it claimed its code. Servers before `kind`, and any
/// kind this app doesn't know, read as a computer.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DeviceKind {
    Phone,
    #[default]
    #[serde(other)]
    Computer,
}

/// One row of GET /api/devices (the contract's DeviceSummary). Hand-written as Pairing is: the device routes aren't in
/// the wire schema build.rs reads.
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceSummary {
    pub id: String,
    #[serde(default)]
    pub person_id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub kind: DeviceKind,
    /// When it connected (epoch ms).
    #[serde(default)]
    pub created_at: Option<f64>,
    /// When it last signed in (epoch ms); None before its first time.
    #[serde(default)]
    pub used_at: Option<f64>,
}

/// GET /api/devices: a member's own devices; an admin's answer holds everyone's.
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
pub struct DeviceList {
    pub devices: Vec<DeviceSummary>,
}

impl DeviceList {
    /// The person this computer belongs to (its own row's), when the list has it.
    pub fn owner(&self, here: Option<&str>) -> Option<&str> {
        let here = here?;
        self.devices.iter().find(|d| d.id == here).map(|d| d.person_id.as_str())
    }

    /// The devices of this computer's person; all of them when the list doesn't say whose this computer is.
    pub fn mine(&self, here: Option<&str>) -> Vec<&DeviceSummary> {
        let owner = self.owner(here);
        self.devices
            .iter()
            .filter(|d| owner.is_none_or(|o| d.person_id == o))
            .collect()
    }
}

/// Pairs with `origin` by a code typed in the app; an invite's code also needs the person's name (else NameNeeded).
pub async fn pair(origin: String, code: String, person: Option<String>) -> Result<Device, LinkError> {
    claim(origin, &code, person).await
}

/// Makes this computer's key, claims `code` with its public half and keeps the new device in the keychain.
async fn claim(origin: String, code: &str, person: Option<String>) -> Result<Device, LinkError> {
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
        "person": person,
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
        400 if answer["error"] == "name_needed" => Err(LinkError::NameNeeded),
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
