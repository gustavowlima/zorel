// The places registry (spec 036 R3): the team servers this computer is paired with, in servers.json next to the
// preferences, in the same shape as the GPUI app's (apps/desktop/src/shell/servers.rs) so both read one file. Each
// server's device key is NOT here: it lives in the system keychain (zorel-wire link.rs).
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Server {
    pub origin: String,
    pub name: String,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Servers {
    pub servers: Vec<Server>,
    /// The place opened last ("local" or a server's origin): Zorel opens it again next time.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last: Option<String>,
}

/// The app's config folder: `ZOREL_CONFIG_DIR` (clean profiles), else the system's, as zorel-model's prefs.
pub fn config_dir() -> Option<PathBuf> {
    std::env::var_os("ZOREL_CONFIG_DIR")
        .map(PathBuf::from)
        .or_else(|| dirs::config_dir().map(|d| d.join("Zorel")))
}

impl Servers {
    fn file(dir: &Path) -> PathBuf {
        dir.join("servers.json")
    }

    /// A missing or broken file reads as an empty list.
    pub fn load(dir: &Path) -> Self {
        std::fs::read_to_string(Self::file(dir))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, dir: &Path) -> Result<(), String> {
        std::fs::create_dir_all(dir).map_err(|e| format!("couldn't create {}: {e}", dir.display()))?;
        let text = serde_json::to_string_pretty(self).map_err(|e| e.to_string())?;
        std::fs::write(Self::file(dir), text).map_err(|e| format!("couldn't save the places: {e}"))
    }

    /// Adds the server (once) and makes it the place to open next.
    pub fn add_and_open(&mut self, origin: &str) {
        if !self.servers.iter().any(|s| s.origin == origin) {
            self.servers.push(Server {
                origin: origin.to_string(),
                name: host_of(origin).to_string(),
            });
        }
        self.last = Some(origin.to_string());
    }
}

/// "team.example.com" from "https://team.example.com".
pub fn host_of(origin: &str) -> &str {
    origin.split_once("://").map_or(origin, |(_, h)| h)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_server_is_added_once_and_becomes_the_last_place() {
        let mut list = Servers::default();
        list.add_and_open("https://team.example.com");
        list.add_and_open("https://team.example.com");
        assert_eq!(
            list.servers,
            vec![Server {
                origin: "https://team.example.com".into(),
                name: "team.example.com".into()
            }]
        );
        assert_eq!(list.last.as_deref(), Some("https://team.example.com"));
    }

    #[test]
    fn the_file_round_trips_in_a_temp_folder_and_a_broken_one_reads_empty() {
        let dir = tempfile::tempdir().unwrap();
        let nested = dir.path().join("cfg");
        assert_eq!(Servers::load(&nested), Servers::default());
        let mut list = Servers::default();
        list.add_and_open("http://localhost:4317");
        list.save(&nested).unwrap();
        assert_eq!(Servers::load(&nested), list);
        std::fs::write(nested.join("servers.json"), "{ nope").unwrap();
        assert_eq!(Servers::load(&nested), Servers::default());
    }

    #[test]
    fn the_file_keeps_the_gpui_apps_shape() {
        let gpui = r#"{"servers":[{"origin":"https://a.example","name":"a.example"}],"last":"https://a.example"}"#;
        let list: Servers = serde_json::from_str(gpui).unwrap();
        assert_eq!(list.last.as_deref(), Some("https://a.example"));
        let none: Servers = serde_json::from_str(r#"{"servers":[]}"#).unwrap();
        assert!(!serde_json::to_string(&none).unwrap().contains("last"));
    }
}
