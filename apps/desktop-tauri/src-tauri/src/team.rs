// Spec 036 phase 3 (team slice): team servers, places and the workspace's export and import. The device key lives in the
// system keychain (zorel-wire link.rs); the page never sees it, nor the engine's secret.
use std::{
    future::Future,
    path::{Component, Path, PathBuf},
};

use serde_json::{Value, json};
use tauri::State;
use zorel_wire::{
    http::{Http, HttpError},
    invite,
    link::{self, LinkError, Verdict},
};

use crate::{engine::Engine, places::Servers};

/// A skill file is text; this is far above any real one.
const SKILL_MAX: u64 = 1 << 20;

/// What pairing needs from the outside world: the server's answer and the keychain. The real one is zorel-wire's;
/// tests use a fake so no keychain and no network is touched.
trait Link {
    fn check(&self, origin: &str, fp: Option<&str>) -> impl Future<Output = Verdict> + Send;
    /// Claims the code, verifies the server's signature and keeps the device key; the new device's id.
    fn pair(
        &self,
        origin: String,
        code: String,
        person: Option<String>,
        fp: Option<String>,
    ) -> impl Future<Output = Result<String, LinkError>> + Send;
}

struct RealLink;

impl Link for RealLink {
    async fn check(&self, origin: &str, fp: Option<&str>) -> Verdict {
        link::check_server(origin, fp).await
    }

    async fn pair(
        &self,
        origin: String,
        code: String,
        person: Option<String>,
        fp: Option<String>,
    ) -> Result<String, LinkError> {
        link::pair(origin, code, person, fp).await.map(|d| d.id)
    }
}

/// The words the page reads a verdict by.
fn verdict_name(v: Verdict) -> &'static str {
    match v {
        Verdict::Verified => "verified",
        Verdict::Unverified => "unverified",
        Verdict::WrongServer => "wrongServer",
        Verdict::NotAServer => "notAServer",
        Verdict::Unreachable => "unreachable",
    }
}

/// The failure the page reads (`PairFailure`); anything unknown reads as a network error there.
fn failure_name(e: &LinkError) -> &'static str {
    match e {
        LinkError::NameNeeded => "nameNeeded",
        LinkError::WrongServer => "wrongServer",
        LinkError::Refused(r) if r == "not_a_server" => "notAServer",
        LinkError::Refused(_) => "refused",
        LinkError::SignedOut | LinkError::Network(_) | LinkError::Keychain(_) => "network",
    }
}

/// A verdict that stops the claim, as the failure the page reads.
fn blocked(v: Verdict) -> &'static str {
    match v {
        Verdict::WrongServer => "wrongServer",
        Verdict::NotAServer => "notAServer",
        _ => "network",
    }
}

async fn check_server(link: &impl Link, origin: &str, fp: Option<&str>) -> Result<&'static str, String> {
    let origin = invite::server_origin(origin).ok_or("notAServer")?;
    Ok(verdict_name(link.check(&origin, fp).await))
}

/// The whole pairing: validate the input, check the server before the code is spent, claim, then register the place.
async fn pair(
    link: &impl Link,
    config: &Path,
    origin: &str,
    code: &str,
    person: Option<String>,
    fp: Option<String>,
) -> Result<(), String> {
    let origin = invite::server_origin(origin).ok_or("notAServer")?;
    let code = invite::pairing_code(code).ok_or("refused")?;
    let person = person.map(|p| p.trim().to_string()).filter(|p| !p.is_empty());
    let verdict = link.check(&origin, fp.as_deref()).await;
    if !verdict.may_pair() {
        return Err(blocked(verdict).into());
    }
    link.pair(origin.clone(), code, person, fp)
        .await
        .map_err(|e| failure_name(&e).to_string())?;
    let mut places = Servers::load(config);
    places.add_and_open(&origin);
    places.save(config).map_err(|e| {
        eprintln!("places: {e}");
        "network".to_string()
    })
}

/// Which file a request may read: exactly one the engine listed as a skill, with no `..`, resolved through symlinks
/// to a regular file of reasonable size. Never a path the engine did not name.
fn skill_file(requested: &str, listed: &[String]) -> Result<PathBuf, String> {
    let path = Path::new(requested);
    if !path.is_absolute() || path.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err("not a skill file".into());
    }
    if !listed.iter().any(|l| l == requested) {
        return Err("not a skill file".into());
    }
    let real = std::fs::canonicalize(path).map_err(|e| format!("couldn't read the skill: {e}"))?;
    let meta = std::fs::metadata(&real).map_err(|e| format!("couldn't read the skill: {e}"))?;
    if !meta.is_file() || meta.len() > SKILL_MAX {
        return Err("not a skill file".into());
    }
    Ok(real)
}

/// What the page reads of an import's answer. The engine refuses a file that is not an export with a 4xx.
fn import_answer(got: Result<Value, HttpError>) -> Result<Value, String> {
    match got {
        Ok(v) => Ok(json!({
            "status": "staged",
            "projects": v["projects"].as_u64().unwrap_or(0),
            "chats": v["chats"].as_u64().unwrap_or(0),
        })),
        Err(HttpError::Status(s, _)) if s.is_client_error() => Ok(json!({ "status": "notAnExport" })),
        Err(e) => Err(e.message().unwrap_or_else(|| e.to_string())),
    }
}

/// Whether the engine this app is bound to is a team server.
#[tauri::command]
pub fn is_team_server(engine: State<'_, Engine>) -> bool {
    engine.http().is_ok_and(|h| h.credential.is_team())
}

/// This computer's device id on its team server, or null in desktop mode.
#[tauri::command]
pub fn team_device(engine: State<'_, Engine>) -> Option<String> {
    engine.http().ok()?.credential.device.as_ref().map(|d| d.id.clone())
}

/// `{code, expiresAt, qr, link}`: a pairing code signed by the device key (POST /api/devices/:id/pair).
#[tauri::command]
pub async fn team_pairing(engine: State<'_, Engine>, name: Option<String>) -> Result<Value, String> {
    let device = engine
        .http()?
        .credential
        .device
        .ok_or_else(|| "not signed in to a team server".to_string())?;
    let name = name.map(|n| n.trim().to_string()).filter(|n| !n.is_empty());
    let token = device.session().await.map_err(|e| e.to_string())?;
    let p = device
        .pairing(("authorization", format!("Bearer {token}")), name.as_deref())
        .await
        .map_err(|e| e.to_string())?;
    Ok(json!({ "code": p.code, "expiresAt": p.expires_at, "qr": p.qr, "link": p.link }))
}

/// "verified" | "unverified" | "wrongServer" | "notAServer" | "unreachable"
#[tauri::command]
pub async fn places_check_server(origin: String, fp: Option<String>) -> Result<String, String> {
    check_server(&RealLink, &origin, fp.as_deref()).await.map(String::from)
}

/// Claims the code, keeps the key in the keychain, adds the server and makes it the place to open. Rejects with one of
/// `nameNeeded`, `wrongServer`, `notAServer`, `refused`; any other failure reads as a network error.
#[tauri::command]
pub async fn places_pair(
    origin: String,
    code: String,
    person: Option<String>,
    fp: Option<String>,
) -> Result<(), String> {
    let config = crate::places::config_dir().ok_or("network")?;
    pair(&RealLink, &config, &origin, &code, person, fp).await
}

/// Reads a skill file the engine listed (only those paths).
#[tauri::command]
pub async fn read_skill_file(engine: State<'_, Engine>, path: String) -> Result<String, String> {
    let http = engine.http()?;
    let listed: Vec<Value> = http.get("/api/skills/files").await.map_err(|e| e.to_string())?;
    let paths: Vec<String> = listed
        .iter()
        .filter_map(|f| f["path"].as_str().map(String::from))
        .collect();
    let real = skill_file(&path, &paths)?;
    std::fs::read_to_string(real).map_err(|e| format!("couldn't read the skill: {e}"))
}

/// Streams GET /api/workspace/export into `path` (through a sibling .part file, so a failure never leaves half a file).
async fn download_export(http: &Http, path: &Path) -> Result<(), String> {
    use std::io::Write;
    let (name, value) = http.credential.header();
    let mut response = reqwest::Client::new()
        .get(format!("{}/api/workspace/export", http.base()))
        .header(name, value)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("the engine answered {}", response.status()));
    }
    let mut part = path.as_os_str().to_owned();
    part.push(".part");
    let part = PathBuf::from(part);
    let written = async {
        let mut file = std::fs::File::create(&part).map_err(|e| e.to_string())?;
        while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
            file.write_all(&chunk).map_err(|e| e.to_string())?;
        }
        file.flush().map_err(|e| e.to_string())
    }
    .await;
    match written.and_then(|()| std::fs::rename(&part, path).map_err(|e| e.to_string())) {
        Ok(()) => Ok(()),
        Err(e) => {
            let _ = std::fs::remove_file(&part);
            Err(format!("couldn't save the export: {e}"))
        }
    }
}

/// A save dialog plus GET /api/workspace/export; true when saved (false: the person cancelled).
#[tauri::command]
pub async fn workspace_export(engine: State<'_, Engine>) -> Result<bool, String> {
    let http = engine.http()?;
    let picked = rfd::AsyncFileDialog::new()
        .set_file_name("zorel-workspace.tar.gz")
        .save_file()
        .await;
    let Some(picked) = picked else { return Ok(false) };
    download_export(&http, picked.path()).await.map(|()| true)
}

/// A file picker plus the upload to POST /api/workspace/import: `{status:"staged",projects,chats}` | `{status:"notAnExport"}`
/// | `{status:"cancelled"}`.
#[tauri::command]
pub async fn workspace_import(engine: State<'_, Engine>) -> Result<Value, String> {
    let http = engine.http()?;
    let Some(picked) = rfd::AsyncFileDialog::new().pick_file().await else {
        return Ok(json!({ "status": "cancelled" }));
    };
    let path = picked.path().to_path_buf();
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let bytes = std::fs::read(&path).map_err(|e| format!("couldn't read the file: {e}"))?;
    import_answer(
        http.upload::<Value>("/api/workspace/import", &name, "application/gzip", bytes)
            .await,
    )
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;

    const FP: &str = "R4ELcVLBUcuyZhe0axjRdImTY2qWzdEQoD7tf1EtSvY";

    /// No keychain, no network: a verdict to say, a result to give, and what it was asked to claim.
    struct Fake {
        verdict: Verdict,
        claim: Result<String, fn() -> LinkError>,
        claimed: Mutex<Vec<(String, String, Option<String>)>>,
    }

    impl Fake {
        fn new(verdict: Verdict, claim: Result<String, fn() -> LinkError>) -> Self {
            Self {
                verdict,
                claim,
                claimed: Mutex::default(),
            }
        }
    }

    impl Link for Fake {
        async fn check(&self, _: &str, _: Option<&str>) -> Verdict {
            self.verdict
        }

        async fn pair(
            &self,
            origin: String,
            code: String,
            person: Option<String>,
            _: Option<String>,
        ) -> Result<String, LinkError> {
            self.claimed.lock().unwrap().push((origin, code, person));
            self.claim.clone().map_err(|e| e())
        }
    }

    fn run<F: Future>(f: F) -> F::Output {
        tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap()
            .block_on(f)
    }

    fn paired(fake: &Fake, origin: &str, code: &str, person: Option<&str>, dir: &Path) -> Result<(), String> {
        run(pair(fake, dir, origin, code, person.map(String::from), Some(FP.into())))
    }

    #[test]
    fn verdicts_and_failures_have_the_words_the_page_reads() {
        for (v, w) in [
            (Verdict::Verified, "verified"),
            (Verdict::Unverified, "unverified"),
            (Verdict::WrongServer, "wrongServer"),
            (Verdict::NotAServer, "notAServer"),
            (Verdict::Unreachable, "unreachable"),
        ] {
            assert_eq!(verdict_name(v), w);
        }
        assert_eq!(failure_name(&LinkError::NameNeeded), "nameNeeded");
        assert_eq!(failure_name(&LinkError::WrongServer), "wrongServer");
        assert_eq!(failure_name(&LinkError::Refused("not_a_server".into())), "notAServer");
        assert_eq!(failure_name(&LinkError::Refused("code_expired".into())), "refused");
        assert_eq!(failure_name(&LinkError::Network("x".into())), "network");
        assert_eq!(failure_name(&LinkError::Keychain("x".into())), "network");
    }

    #[test]
    fn checking_a_server_reads_a_bad_address_as_not_a_server() {
        let fake = Fake::new(Verdict::Verified, Ok("d".into()));
        assert_eq!(
            run(check_server(&fake, "ftp://x.example", None)),
            Err("notAServer".into())
        );
        assert_eq!(run(check_server(&fake, "team.example.com", Some(FP))), Ok("verified"));
    }

    #[test]
    fn pairing_claims_the_code_and_registers_the_place() {
        let dir = tempfile::tempdir().unwrap();
        let fake = Fake::new(Verdict::Verified, Ok("dev-1".into()));
        paired(&fake, "Team.Example.com", "abcd efgh jkmn", Some("  Ana "), dir.path()).unwrap();
        assert_eq!(
            fake.claimed.lock().unwrap()[0],
            (
                "https://team.example.com".into(),
                "ABCD-EFGH-JKMN".into(),
                Some("Ana".into())
            )
        );
        let places = Servers::load(dir.path());
        assert_eq!(places.last.as_deref(), Some("https://team.example.com"));
        assert_eq!(places.servers.len(), 1);
    }

    #[test]
    fn a_server_that_is_not_the_invites_never_gets_the_code() {
        let dir = tempfile::tempdir().unwrap();
        for (verdict, want) in [
            (Verdict::WrongServer, "wrongServer"),
            (Verdict::NotAServer, "notAServer"),
            (Verdict::Unreachable, "network"),
        ] {
            let fake = Fake::new(verdict, Ok("d".into()));
            assert_eq!(
                paired(&fake, "https://a.example", "ABCDEFGHJKMN", None, dir.path()),
                Err(want.into())
            );
            assert!(fake.claimed.lock().unwrap().is_empty(), "{want}: the code was sent");
        }
        assert_eq!(Servers::load(dir.path()), Servers::default());
    }

    #[test]
    fn bad_input_is_refused_before_any_request() {
        let dir = tempfile::tempdir().unwrap();
        let fake = Fake::new(Verdict::Verified, Ok("d".into()));
        assert_eq!(
            paired(&fake, "http://192.168.0.2", "ABCDEFGHJKMN", None, dir.path()),
            Err("notAServer".into())
        );
        assert_eq!(
            paired(&fake, "https://a.example", "ABCD", None, dir.path()),
            Err("refused".into())
        );
        assert!(fake.claimed.lock().unwrap().is_empty());
    }

    #[test]
    fn a_failed_claim_registers_nothing_and_maps_to_the_pages_words() {
        let dir = tempfile::tempdir().unwrap();
        let fake = Fake::new(Verdict::Unverified, Err(|| LinkError::NameNeeded));
        assert_eq!(
            paired(&fake, "https://a.example", "ABCDEFGHJKMN", None, dir.path()),
            Err("nameNeeded".into())
        );
        let fake = Fake::new(Verdict::Unverified, Err(|| LinkError::WrongServer));
        assert_eq!(
            paired(&fake, "https://a.example", "ABCDEFGHJKMN", None, dir.path()),
            Err("wrongServer".into())
        );
        let fake = Fake::new(Verdict::Unverified, Err(|| LinkError::Refused("code_expired".into())));
        assert_eq!(
            paired(&fake, "https://a.example", "ABCDEFGHJKMN", None, dir.path()),
            Err("refused".into())
        );
        assert_eq!(Servers::load(dir.path()), Servers::default());
    }

    #[test]
    fn only_a_listed_absolute_path_without_dots_is_read() {
        let dir = tempfile::tempdir().unwrap();
        let skill = dir.path().join("SKILL.md");
        std::fs::write(&skill, "# steps").unwrap();
        let secret = dir.path().join("secret.txt");
        std::fs::write(&secret, "no").unwrap();
        let s = skill.to_string_lossy().into_owned();
        let listed = vec![s.clone()];
        assert_eq!(skill_file(&s, &listed).unwrap(), std::fs::canonicalize(&skill).unwrap());
        // not listed
        assert!(skill_file(&secret.to_string_lossy(), &listed).is_err());
        // traversal that would land on a listed file is still refused
        let sneaky = format!("{}/sub/../SKILL.md", dir.path().display());
        assert!(skill_file(&sneaky, std::slice::from_ref(&sneaky)).is_err());
        // relative, a directory, a missing file
        assert!(skill_file("SKILL.md", &["SKILL.md".into()]).is_err());
        let d = dir.path().to_string_lossy().into_owned();
        assert!(skill_file(&d, std::slice::from_ref(&d)).is_err());
        let gone = dir.path().join("gone.md").to_string_lossy().into_owned();
        assert!(skill_file(&gone, std::slice::from_ref(&gone)).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn a_listed_symlink_is_resolved_and_an_oversized_file_refused() {
        let dir = tempfile::tempdir().unwrap();
        let real = dir.path().join("real.md");
        std::fs::write(&real, "x").unwrap();
        let link = dir.path().join("SKILL.md");
        std::os::unix::fs::symlink(&real, &link).unwrap();
        let l = link.to_string_lossy().into_owned();
        assert_eq!(
            skill_file(&l, std::slice::from_ref(&l)).unwrap(),
            std::fs::canonicalize(&real).unwrap()
        );
        let big = dir.path().join("big.md");
        std::fs::File::create(&big).unwrap().set_len(SKILL_MAX + 1).unwrap();
        let b = big.to_string_lossy().into_owned();
        assert!(skill_file(&b, std::slice::from_ref(&b)).is_err());
    }

    #[test]
    fn an_import_answer_is_staged_not_an_export_or_an_error() {
        let staged = import_answer(Ok(json!({"pending": true, "projects": 3, "chats": 12}))).unwrap();
        assert_eq!(staged, json!({"status": "staged", "projects": 3, "chats": 12}));
        let bad = import_answer(Err(HttpError::Status(reqwest::StatusCode::BAD_REQUEST, "{}".into()))).unwrap();
        assert_eq!(bad, json!({"status": "notAnExport"}));
        let down = import_answer(Err(HttpError::Status(
            reqwest::StatusCode::BAD_GATEWAY,
            r#"{"message":"down"}"#.into(),
        )));
        assert_eq!(down, Err("down".into()));
    }
}
