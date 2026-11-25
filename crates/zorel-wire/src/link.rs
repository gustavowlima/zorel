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

use crate::http::Credential;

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
    /// The answer wasn't signed by the server's identity key, or that key isn't the one the invite named (`fp`): this
    /// is not the server the invite was made by. Nothing is kept.
    WrongServer,
    Keychain(String),
}

impl std::fmt::Display for LinkError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::SignedOut => write!(f, "signed out"),
            Self::NameNeeded => write!(f, "name needed"),
            Self::WrongServer => write!(f, "wrong server"),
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
        reason: Option<&str>,
    ) -> Result<(), LinkError> {
        let (timestamp, nonce) = (now_ms(), super::random_hex(16));
        // With a reason (a question's answer, why it's denied) the signed text carries its hash, so it can't be
        // dropped or swapped on the way: "<id>.approve-reason.<approval>.<outcome>.<base64url sha256>.<ts>.<nonce>".
        let text = match reason {
            Some(r) => {
                use sha2::Digest as _;
                let hash = B64.encode(sha2::Sha256::digest(r.as_bytes()));
                format!(
                    "{}.approve-reason.{approval}.{outcome}.{hash}.{timestamp}.{nonce}",
                    self.id
                )
            }
            None => format!("{}.approve.{approval}.{outcome}.{timestamp}.{nonce}", self.id),
        };
        let mut body = json!({
            "approvalId": approval,
            "outcome": outcome,
            "timestamp": timestamp,
            "nonce": nonce,
            "signature": self.sign(&text),
        });
        if let Some(r) = reason {
            body["reason"] = json!(r);
        }
        post(
            &format!("{}/api/devices/{}/approve", self.origin, self.id),
            &body,
            Some(bearer),
        )
        .await
        .map(|_| ())
    }

    /// A one-time code for another device of the same person (10 minutes), signed "<id>.pair.<timestamp>.<nonce>" (a
    /// session alone can't make one): the code, when it ends (epoch ms), the QR's text (`{v, url, code, fp}`, the
    /// server's key fingerprint in it) that Settings › Phone draws, and the same as an invite link.
    /// `name`: what the person called the new device; its claim takes that name.
    pub async fn pairing(&self, bearer: (&'static str, String), name: Option<&str>) -> Result<Pairing, LinkError> {
        let (timestamp, nonce) = (now_ms(), super::random_hex(16));
        let body = json!({
            "name": name,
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
        Pairing::from_answer(&answer).ok_or_else(|| LinkError::Refused("no code".into()))
    }
}

/// A code for another device of the person, as the server made it (POST /api/devices/:id/pair, or the desktop's own
/// phone link at POST /api/phone/pairing: the same answer).
#[derive(Clone, Debug, PartialEq)]
pub struct Pairing {
    pub code: String,
    /// When it stops working (epoch ms); 0 when the server didn't say.
    pub expires_at: f64,
    /// The QR's text; absent from older servers.
    pub qr: Option<String>,
    /// The same as an invite link (`zorel://pair?url=…&code=…&fp=…`), to copy and send; absent from older servers.
    pub link: Option<String>,
}

impl Pairing {
    /// The code and its QR from a pairing answer; None when the answer has no code.
    pub fn from_answer(answer: &Value) -> Option<Self> {
        Some(Pairing {
            code: answer["code"].as_str().map(String::from)?,
            expires_at: answer["expiresAt"].as_f64().unwrap_or_default(),
            qr: answer["qr"].as_str().map(String::from),
            link: answer["link"].as_str().map(String::from),
        })
    }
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
    /// The phone's model as it reports it ("iPhone 15 Pro"), when it sent one.
    #[serde(default)]
    pub model: Option<String>,
    /// The phone's system ("iOS 18.2"), when it sent one.
    #[serde(default)]
    pub os: Option<String>,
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

/// Pairs with `origin` by a code typed in the app or read from an invite; an invite's code also needs the person's name
/// (else NameNeeded). `fp`: the fingerprint the invite named, which the server's signing key must have. Makes this
/// computer's key, claims `code` with its public half, checks the answer was signed by the server's identity key, then
/// keeps the new device in the keychain.
pub async fn pair(
    origin: String,
    code: String,
    person: Option<String>,
    fp: Option<String>,
) -> Result<Device, LinkError> {
    let mut seed = [0u8; 32];
    getrandom::fill(&mut seed).map_err(|e| LinkError::Keychain(e.to_string()))?;
    let key = SigningKey::from_slice(&seed).map_err(|e| LinkError::Keychain(e.to_string()))?;
    let point = VerifyingKey::from(&key).to_sec1_point(false);
    let (Some(x), Some(y)) = (point.x(), point.y()) else {
        return Err(LinkError::Keychain("no public key".into()));
    };
    let (x, y) = (B64.encode(x), B64.encode(y));
    let body = json!({
        "code": code,
        "name": device_name(),
        "person": person,
        "publicKey": { "kty": "EC", "crv": "P-256", "x": x, "y": y },
    });
    let answer = post(&format!("{origin}/api/devices/claim"), &body, None).await?;
    let id = answer["deviceId"]
        .as_str()
        .ok_or_else(|| LinkError::Refused("no device".into()))?
        .to_string();
    // The server stored our key as this JSON (devices.ts) and signed "<deviceId>.<sha256 of it>".
    let stored = format!(r#"{{"kty":"EC","crv":"P-256","x":"{x}","y":"{y}"}}"#);
    let server = &answer["server"];
    let signed = claim_signed_by(
        server["publicKey"]["x"].as_str().unwrap_or_default(),
        server["publicKey"]["y"].as_str().unwrap_or_default(),
        server["signature"].as_str().unwrap_or_default(),
        &id,
        &stored,
    );
    match signed {
        Some(found) if fp.as_deref().is_none_or(|fp| fp == found) => {}
        _ => return Err(LinkError::WrongServer),
    }
    let device = Device { origin, id, key };
    device.save()?;
    Ok(device)
}

/// SHA-256 of the server key's SubjectPublicKeyInfo, base64url: the fingerprint an invite and a QR carry (devices.ts).
pub fn fingerprint_of(x: &str, y: &str) -> Option<String> {
    use sha2::Digest as _;
    // DER header of a P-256 SPKI with an uncompressed point.
    const SPKI_P256: [u8; 26] = [
        0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48,
        0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00,
    ];
    let (x, y) = (B64.decode(x).ok()?, B64.decode(y).ok()?);
    if x.len() != 32 || y.len() != 32 {
        return None;
    }
    let mut spki = SPKI_P256.to_vec();
    spki.push(4);
    spki.extend(x);
    spki.extend(y);
    Some(B64.encode(sha2::Sha256::digest(&spki)))
}

/// The fingerprint of the key that signed a claim's answer ("<deviceId>.<base64url sha256 of the stored key>", raw r‖s
/// as WebCrypto makes it, high S accepted as WebCrypto does); None when the signature doesn't verify.
fn claim_signed_by(x: &str, y: &str, signature: &str, id: &str, stored: &str) -> Option<String> {
    use p256::ecdsa::signature::Verifier as _;
    use sha2::Digest as _;
    let fp = fingerprint_of(x, y)?;
    let mut point = vec![4u8];
    point.extend(B64.decode(x).ok()?);
    point.extend(B64.decode(y).ok()?);
    let key = VerifyingKey::from_sec1_bytes(&point).ok()?;
    let signature = Signature::from_slice(&B64.decode(signature).ok()?).ok()?;
    let text = format!("{id}.{}", B64.encode(sha2::Sha256::digest(stored.as_bytes())));
    key.verify(text.as_bytes(), &signature).ok().map(|()| fp)
}

/// What an invite's server said before its code is spent (`server_fingerprint`, against the invite's `fp`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Verdict {
    /// Its key's fingerprint is the invite's.
    Verified,
    /// It's a Zorel server that doesn't say its fingerprint (older), or the invite named none: the claim's signature is
    /// then the only check.
    Unverified,
    /// Its key is not the one the invite named: refuse, the code is not sent.
    WrongServer,
    /// It answers, but not as a Zorel server.
    NotAServer,
    Unreachable,
}

impl Verdict {
    pub fn of(fp: Option<&str>, said: &Result<Option<String>, LinkError>) -> Self {
        match (fp, said) {
            (Some(fp), Ok(Some(found))) if fp == found => Self::Verified,
            (Some(_), Ok(Some(_))) => Self::WrongServer,
            (_, Ok(_)) => Self::Unverified,
            (_, Err(LinkError::Refused(_))) => Self::NotAServer,
            (_, Err(_)) => Self::Unreachable,
        }
    }

    /// Whether the code may be sent.
    pub fn may_pair(self) -> bool {
        matches!(self, Self::Verified | Self::Unverified)
    }
}

/// Asks the server (`server_fingerprint`) and judges its answer against the invite's `fp`.
pub async fn check_server(origin: &str, fp: Option<&str>) -> Verdict {
    Verdict::of(fp, &server_fingerprint(origin).await)
}

/// GET /api/server before a code is spent: the fingerprint of the server's identity key, when it says it (servers from
/// 2026-11-17 on). Refused when the address answers but isn't a Zorel server.
pub async fn server_fingerprint(origin: &str) -> Result<Option<String>, LinkError> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| LinkError::Network(e.to_string()))?;
    let r = client
        .get(format!("{origin}/api/server"))
        .send()
        .await
        .map_err(|e| LinkError::Network(e.to_string()))?;
    let info: Value = r.json().await.unwrap_or(Value::Null);
    if info["mode"] != "server" {
        return Err(LinkError::Refused("not_a_server".into()));
    }
    Ok(info["fingerprint"].as_str().map(String::from))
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
        // A device that is gone (revoked, or the server's data was reset): sign in again. Only that answer: a
        // `bad_signature` (this computer's clock is off, a nonce repeated) or a proxy's 404 is not a sign-out.
        403 | 404 if answer["error"] == "device_not_active" => Err(LinkError::SignedOut),
        400 if answer["error"] == "name_needed" => Err(LinkError::NameNeeded),
        _ => Err(LinkError::Refused(
            answer["error"].as_str().unwrap_or(status.as_str()).to_string(),
        )),
    }
}

/// Keeps a team server's session fresh: a new one, signed, before the hour is up. A revoked device stops renewing (its
/// requests answer 401 and the next start asks to sign in).
pub async fn renew(credential: Credential) {
    let Some(device) = credential.device.clone() else {
        return;
    };
    let mut wait = RENEW_EVERY;
    loop {
        tokio::time::sleep(wait).await;
        wait = match device.session().await {
            Ok(token) => {
                credential.renew(&token);
                RENEW_EVERY
            }
            Err(LinkError::SignedOut) => return,
            // Unreachable for now: again in a minute (the session has ten left).
            Err(e) => {
                eprintln!("link: couldn't renew the session: {e}");
                std::time::Duration::from_secs(60)
            }
        };
    }
}

fn now_ms() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis())
}

#[cfg(test)]
mod tests {
    use super::{LinkError, Verdict, claim_signed_by, fingerprint_of};

    // Made by WebCrypto, as the server makes them (devices.ts serverIdentity): its key, its SPKI fingerprint, and its
    // signature over a claim's text. Its S is high, which WebCrypto makes and the phone accepts.
    const X: &str = "SAgg_qlW0zINDznRNn8aq95V8RWhGZuQ5npsIlWq5jE";
    const Y: &str = "BUyclr8GG1yjWJPX2xKa5zFDcsIQK0KLSfjh0Ah9TuM";
    const FP: &str = "R4ELcVLBUcuyZhe0axjRdImTY2qWzdEQoD7tf1EtSvY";
    const SIG: &str = "nKB47gfIgkkVSalFMajPlhzwh-utrOESQWizGtZPu6jff8mXMEVrYFjqc7krXxzWv4pJBWx17KyEa1PNw14k7g";
    const STORED: &str = r#"{"kty":"EC","crv":"P-256","x":"AAAA","y":"BBBB"}"#;

    #[test]
    fn an_invites_server_is_verified_only_by_the_key_it_named() {
        let said = |fp: &str| Ok(Some(fp.to_string()));
        assert_eq!(Verdict::of(Some(FP), &said(FP)), Verdict::Verified);
        assert_eq!(Verdict::of(Some(FP), &said("other")), Verdict::WrongServer);
        assert!(
            !Verdict::WrongServer.may_pair(),
            "a key that differs: the code is never sent"
        );
        assert_eq!(
            Verdict::of(Some(FP), &Ok(None)),
            Verdict::Unverified,
            "an older server says no key"
        );
        assert_eq!(
            Verdict::of(None, &said(FP)),
            Verdict::Unverified,
            "an invite that named no key"
        );
        assert_eq!(
            Verdict::of(Some(FP), &Err(LinkError::Refused("x".into()))),
            Verdict::NotAServer
        );
        assert_eq!(
            Verdict::of(Some(FP), &Err(LinkError::Network("x".into()))),
            Verdict::Unreachable
        );
        assert!(!Verdict::NotAServer.may_pair() && !Verdict::Unreachable.may_pair());
    }

    #[test]
    fn the_fingerprint_is_the_servers() {
        assert_eq!(fingerprint_of(X, Y).as_deref(), Some(FP));
        assert_eq!(fingerprint_of(X, "AAAA"), None);
    }

    #[test]
    fn a_claim_signed_by_the_server_names_its_key() {
        assert_eq!(claim_signed_by(X, Y, SIG, "dev-1", STORED).as_deref(), Some(FP));
    }

    #[test]
    fn a_claim_for_another_device_or_key_is_not_signed() {
        assert_eq!(claim_signed_by(X, Y, SIG, "dev-2", STORED), None, "another device id");
        let other = STORED.replace("AAAA", "CCCC");
        assert_eq!(claim_signed_by(X, Y, SIG, "dev-1", &other), None, "another device key");
        assert_eq!(claim_signed_by(X, Y, "", "dev-1", STORED), None, "no signature");
        // A key in between (a valid point that is not the server's) signs nothing the server signed.
        let theirs = p256::ecdsa::SigningKey::from_slice(&[7u8; 32]).unwrap();
        let point = p256::ecdsa::VerifyingKey::from(&theirs).to_sec1_point(false);
        use base64::Engine as _;
        let b64 = |b: &[u8]| base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(b);
        let (x, y) = (b64(point.x().unwrap()), b64(point.y().unwrap()));
        assert_eq!(claim_signed_by(&x, &y, SIG, "dev-1", STORED), None);
    }
}
