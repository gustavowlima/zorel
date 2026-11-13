// Team servers (spec 014/017, T047): besides this computer (the local engine), Zorel servers of a team. The list and
// the place opened last live in servers.json next to the preferences; each server's device key lives in the system
// keychain (net/link.rs), never in a file, and never this computer's secret. What a pasted text points at is checked
// here (https, or http on this machine only, as the server itself requires), as apps/desktop/src/server-link.ts did.
use std::path::PathBuf;

use gpui_kit::*;
use serde::{Deserialize, Serialize};

/// This computer's place id.
pub const LOCAL: &str = "local";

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

impl Global for Servers {}

/// ⌘1 this computer, ⌘2… the servers in their order (Ctrl off macOS): the menu, the tray and the picker send it.
#[derive(Clone, PartialEq, Action)]
#[action(namespace = zorel, no_json)]
pub struct SwitchPlace(pub usize);

/// The places as menu items (the macOS Servers menu, the tray): this computer and each server, the open one checked,
/// ⌘1…⌘9 in order; then Add a server (Settings › General).
pub fn menu_items(cx: &App) -> Vec<MenuItem> {
    let current = crate::app::current_place(cx);
    let servers = cx.global::<Servers>();
    let mut items: Vec<MenuItem> = servers
        .places()
        .into_iter()
        .enumerate()
        .map(|(i, place)| {
            let name = match place {
                LOCAL => rust_i18n::t!("servers.thisComputer").into_owned(),
                origin => servers.name_of(origin).unwrap_or(host_of(origin)).to_string(),
            };
            MenuItem::action(name, SwitchPlace(i)).checked(place == current)
        })
        .collect();
    items.push(MenuItem::separator());
    items.push(MenuItem::action(
        rust_i18n::t!("servers.add").into_owned(),
        crate::shell::menus::OpenSettings,
    ));
    items
}

/// ⌘1…⌘9 (Ctrl off macOS): the places in order.
pub fn key_bindings() -> Vec<KeyBinding> {
    const MAC: [&str; 9] = [
        "cmd-1", "cmd-2", "cmd-3", "cmd-4", "cmd-5", "cmd-6", "cmd-7", "cmd-8", "cmd-9",
    ];
    const OTHERS: [&str; 9] = [
        "ctrl-1", "ctrl-2", "ctrl-3", "ctrl-4", "ctrl-5", "ctrl-6", "ctrl-7", "ctrl-8", "ctrl-9",
    ];
    let keys = if cfg!(target_os = "macos") { MAC } else { OTHERS };
    keys.iter()
        .enumerate()
        .map(|(i, k)| KeyBinding::new(k, SwitchPlace(i), None))
        .collect()
}

fn file() -> Option<PathBuf> {
    crate::state::prefs::config_dir().map(|d| d.join("servers.json"))
}

impl Servers {
    pub fn load() -> Self {
        file()
            .and_then(|f| std::fs::read_to_string(f).ok())
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    fn save(&self) {
        let Some(path) = file() else { return };
        let written = path
            .parent()
            .map_or(Ok(()), std::fs::create_dir_all)
            .and_then(|_| std::fs::write(&path, serde_json::to_string_pretty(self).unwrap_or_default()));
        if let Err(e) = written {
            eprintln!("servers: couldn't save {}: {e}", path.display());
        }
    }

    /// Every place in order: this computer first, then the servers (ids are "local" or an origin).
    pub fn places(&self) -> Vec<&str> {
        std::iter::once(LOCAL)
            .chain(self.servers.iter().map(|s| s.origin.as_str()))
            .collect()
    }

    /// Where to open at start: the place opened last, when it is still known.
    pub fn start(&self) -> String {
        self.last
            .clone()
            .filter(|l| l == LOCAL || self.servers.iter().any(|s| &s.origin == l))
            .unwrap_or_else(|| LOCAL.into())
    }

    pub fn name_of(&self, place: &str) -> Option<&str> {
        self.servers.iter().find(|s| s.origin == place).map(|s| s.name.as_str())
    }

    /// Changes the list and saves it.
    pub fn update(cx: &mut App, change: impl FnOnce(&mut Self)) {
        cx.update_global(|s: &mut Self, _| {
            change(s);
            s.save();
        });
    }

    /// Adds the server a pasted text points at (or finds it again); its origin, or None when it isn't one.
    pub fn add(&mut self, found: &Found) -> String {
        if !self.servers.iter().any(|s| s.origin == found.origin) {
            self.servers.push(Server {
                origin: found.origin.clone(),
                name: host_of(&found.origin).to_string(),
            });
        }
        found.origin.clone()
    }

    pub fn forget(&mut self, origin: &str) {
        self.servers.retain(|s| s.origin != origin);
        if self.last.as_deref() == Some(origin) {
            self.last = None;
        }
    }
}

/// A server's address from what the person pasted, and the page of it to open first (an invite, the first owner's
/// setup with its one-time code).
#[derive(Debug, PartialEq)]
pub struct Found {
    pub origin: String,
    pub open: String,
}

const LOOPBACK: [&str; 3] = ["localhost", "127.0.0.1", "[::1]"];

/// What a pasted text points at: HTTPS, or HTTP on this machine only; no user or password in it. None otherwise.
pub fn server_from(text: &str) -> Option<Found> {
    let raw = text.trim();
    let (scheme, rest) = raw.split_once("://")?;
    let scheme = scheme.to_ascii_lowercase();
    let end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let (authority, tail) = rest.split_at(end);
    if authority.is_empty() || authority.contains('@') || authority.contains(char::is_whitespace) {
        return None;
    }
    let authority = authority.to_ascii_lowercase();
    // The host (an IPv6 one in brackets) and the port with its colon, or "".
    let split = match authority.strip_prefix('[') {
        Some(_) => authority.find(']').map(|i| i + 1),
        None => Some(authority.find(':').unwrap_or(authority.len())),
    };
    let (host, port) = authority.split_at(split?);
    let port_ok =
        port.is_empty() || (port.len() > 1 && port[1..].bytes().all(|b| b.is_ascii_digit()) && port.starts_with(':'));
    let ok = scheme == "https" || (scheme == "http" && LOOPBACK.contains(&host));
    if !ok || host.is_empty() || !port_ok {
        return None;
    }
    let default_port = (scheme == "https" && port == ":443") || (scheme == "http" && port == ":80");
    let origin = format!("{scheme}://{host}{}", if default_port { "" } else { port });
    let path_end = tail.find(['?', '#']).unwrap_or(tail.len());
    let (path, query) = (&tail[..path_end], tail[path_end..].split('#').next().unwrap_or(""));
    let open = if path.starts_with("/invite/") {
        format!("{origin}{path}")
    } else if path == "/setup" {
        format!("{origin}/setup{query}")
    } else {
        format!("{origin}/")
    };
    Some(Found { origin, open })
}

/// "team.example.com" from "https://team.example.com".
pub fn host_of(origin: &str) -> &str {
    origin.split_once("://").map_or(origin, |(_, h)| h)
}

/// Whether each server answers now (spec 017): asked when the picker opens, not on a timer (the open place knows
/// through its own connection). `/api/server` needs no sign-in and says it is a Zorel server.
pub async fn answers(origin: String) -> bool {
    let Ok(client) = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(5))
        .build()
    else {
        return false;
    };
    let Ok(r) = client.get(format!("{origin}/api/server")).send().await else {
        return false;
    };
    r.status().is_success() && r.json::<serde_json::Value>().await.is_ok_and(|v| v["mode"] == "server")
}

#[cfg(test)]
mod tests {
    use super::{Found, LOCAL, Servers, server_from};

    fn found(origin: &str, open: &str) -> Option<Found> {
        Some(Found {
            origin: origin.into(),
            open: open.into(),
        })
    }

    #[test]
    fn a_pasted_address_is_a_server_only_over_https_or_on_this_machine() {
        assert_eq!(
            server_from(" https://Team.Example.com/chats/1 "),
            found("https://team.example.com", "https://team.example.com/")
        );
        assert_eq!(
            server_from("https://team.example.com:443"),
            found("https://team.example.com", "https://team.example.com/")
        );
        assert_eq!(
            server_from("https://team.example.com:8443/"),
            found("https://team.example.com:8443", "https://team.example.com:8443/")
        );
        assert_eq!(
            server_from("http://localhost:4317"),
            found("http://localhost:4317", "http://localhost:4317/")
        );
        assert_eq!(
            server_from("http://[::1]:4317/x"),
            found("http://[::1]:4317", "http://[::1]:4317/")
        );
        assert_eq!(server_from("http://team.example.com"), None); // plain http off this machine
        assert_eq!(server_from("https://me:pw@team.example.com"), None); // a credential in the address
        assert_eq!(server_from("ftp://team.example.com"), None);
        assert_eq!(server_from("team.example.com"), None);
        assert_eq!(server_from("https://"), None);
        assert_eq!(server_from("https://team.example.com:80x"), None);
    }

    #[test]
    fn an_invite_opens_its_page_and_a_setup_link_keeps_its_code() {
        assert_eq!(
            server_from("https://team.example.com/invite/abc?x=1"),
            found("https://team.example.com", "https://team.example.com/invite/abc")
        );
        assert_eq!(
            server_from("https://team.example.com/setup?t=123#top"),
            found("https://team.example.com", "https://team.example.com/setup?t=123")
        );
    }

    #[test]
    fn the_places_start_with_this_computer_and_a_forgotten_last_opens_this_computer() {
        let mut s = Servers::default();
        let origin = s.add(&server_from("https://a.example").unwrap());
        s.add(&server_from("https://a.example/again").unwrap()); // the same server once
        s.last = Some(origin.clone());
        assert_eq!(s.places(), vec![LOCAL, "https://a.example"]);
        assert_eq!(s.name_of(&origin), Some("a.example"));
        assert_eq!(s.start(), origin);
        s.forget(&origin);
        assert_eq!(s.places(), vec![LOCAL]);
        assert_eq!(s.start(), LOCAL);
    }
}
