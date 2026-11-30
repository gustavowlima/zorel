// System notifications and the chime (spec 019 T043). The page decides the moments (a chat that waits for you, fails or
// finishes while you look elsewhere; a routine's notice) and calls `notify_show`; this side keeps the two switches
// (Settings › General: notices, and the chime) in `notify.json` in the config folder, shows the notice through
// tauri-plugin-notification (notify-rust underneath, native on all three systems; macOS shows them only for a signed
// bundle) and plays the chime through the system's own player. The chime has its own switch and works with the notices off.
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

const FILE: &str = "notify.json";
/// The most a notice shows of a title and of a body: a longer text is cut.
const TITLE_MAX: usize = 120;
const BODY_MAX: usize = 400;

/// The two switches. Notices are on unless the file says off; the chime is off unless the file says on (the web's defaults).
#[derive(Serialize, Deserialize, Debug, PartialEq, Eq, Clone, Copy)]
pub struct Prefs {
    pub enabled: bool,
    pub sound: bool,
}

impl Default for Prefs {
    fn default() -> Self {
        Self {
            enabled: true,
            sound: false,
        }
    }
}

fn file(dir: &Path) -> PathBuf {
    dir.join(FILE)
}

/// The switches of a saved file; a missing or broken file, or a key it doesn't say, takes the default.
pub fn parse(text: Option<&str>) -> Prefs {
    let value: serde_json::Value = text.and_then(|t| serde_json::from_str(t).ok()).unwrap_or_default();
    let default = Prefs::default();
    Prefs {
        enabled: value["enabled"].as_bool().unwrap_or(default.enabled),
        sound: value["sound"].as_bool().unwrap_or(default.sound),
    }
}

fn load() -> Prefs {
    let text = crate::places::config_dir().and_then(|dir| std::fs::read_to_string(file(&dir)).ok());
    parse(text.as_deref())
}

fn save(prefs: Prefs) -> Result<(), String> {
    let dir = crate::places::config_dir().ok_or("no config folder")?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("notify: {e}"))?;
    std::fs::write(
        file(&dir),
        serde_json::json!({ "enabled": prefs.enabled, "sound": prefs.sound }).to_string(),
    )
    .map_err(|e| format!("notify: {e}"))
}

/// `text` cut to at most `max` characters.
fn clip(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

fn show(app: &AppHandle, title: &str, body: &str) -> Result<(), String> {
    app.notification()
        .builder()
        .title(clip(title, TITLE_MAX))
        .body(clip(body, BODY_MAX))
        .show()
        .map_err(|e| format!("notification: {e}"))
}

#[tauri::command]
pub fn notify_prefs_get() -> Prefs {
    load()
}

#[tauri::command]
pub fn notify_prefs_set(prefs: Prefs) -> Result<(), String> {
    save(prefs)
}

/// A notice the page chose to tell: shown when notices are on, with the chime when that is on (each on its own switch).
#[tauri::command]
pub fn notify_show(app: AppHandle, title: String, body: String) -> Result<(), String> {
    let prefs = load();
    if prefs.sound {
        play_chime();
    }
    if prefs.enabled {
        show(&app, &title, &body)
    } else {
        Ok(())
    }
}

/// Settings' test: one notice like the real ones, whatever the switch says (the person asked to see it).
#[tauri::command]
pub fn notify_test(app: AppHandle, title: String, body: String) -> Result<(), String> {
    show(&app, &title, &body)
}

/// Settings' Listen: the chime now, whatever the switch says.
#[tauri::command]
pub fn notify_chime() -> Result<(), String> {
    play_chime();
    Ok(())
}

/// The page per system where the system keeps Zorel's notification settings. Linux desktops share no such page.
const SETTINGS_PAGES: &[(&str, &str)] = &[
    (
        "macos",
        "x-apple.systempreferences:com.apple.Notifications-Settings.extension",
    ),
    ("windows", "ms-settings:notifications"),
];

/// A sound player: its program and the arguments it takes.
type Player = (&'static str, &'static [&'static str]);

/// The players of the chime per system, in the order tried: a program that isn't installed is skipped. Windows plays its
/// own sound instead (`play_system_sound`).
const CHIME: &[(&str, &[Player])] = &[
    ("macos", &[("afplay", &["/System/Library/Sounds/Glass.aiff"])]),
    (
        "linux",
        &[
            ("canberra-gtk-play", &["-i", "message-new-instant"]),
            (
                "paplay",
                &["/usr/share/sounds/freedesktop/stereo/message-new-instant.oga"],
            ),
        ],
    ),
];

/// The entry of a per-system table for `os`.
fn lookup<T: Copy>(table: &[(&str, T)], os: &str) -> Option<T> {
    table.iter().find(|(name, _)| *name == os).map(|(_, value)| *value)
}

#[tauri::command]
pub fn notify_system_settings_available() -> bool {
    lookup(SETTINGS_PAGES, std::env::consts::OS).is_some()
}

#[tauri::command]
pub fn notify_system_settings_open(app: AppHandle) -> Result<(), String> {
    let url = lookup(SETTINGS_PAGES, std::env::consts::OS).ok_or("this system has no notification settings page")?;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| format!("settings: {e}"))
}

/// Plays the system's short sound now, on a thread of its own: a player takes a moment to start. A test build never starts one.
fn play_chime() {
    if cfg!(test) {
        return;
    }
    std::thread::spawn(|| {
        #[cfg(windows)]
        play_system_sound();
        for (program, args) in lookup(CHIME, std::env::consts::OS).unwrap_or(&[]) {
            if std::process::Command::new(program).args(*args).status().is_ok() {
                break;
            }
        }
    });
}

/// Windows' own "asterisk" sound from the user's sound scheme, played by winmm (by its alias, so no file is needed).
#[cfg(windows)]
fn play_system_sound() {
    #[link(name = "winmm")]
    unsafe extern "system" {
        fn PlaySoundW(sound: *const u16, module: *mut std::ffi::c_void, flags: u32) -> i32;
    }
    const SND_ALIAS: u32 = 0x0001_0000;
    const SND_NODEFAULT: u32 = 0x0002;
    let alias: Vec<u16> = "SystemAsterisk\0".encode_utf16().collect();
    // SAFETY: `alias` is a NUL-terminated UTF-16 string that lives until the call returns; an alias needs no module.
    unsafe { PlaySoundW(alias.as_ptr(), std::ptr::null_mut(), SND_ALIAS | SND_NODEFAULT) };
}

#[cfg(test)]
mod tests {
    use super::{CHIME, Prefs, SETTINGS_PAGES, clip, lookup, parse};

    #[test]
    fn a_missing_or_broken_file_has_the_defaults_and_a_partial_one_keeps_what_it_says() {
        assert_eq!(
            parse(None),
            Prefs {
                enabled: true,
                sound: false
            }
        );
        assert_eq!(
            parse(Some("{broken")),
            Prefs {
                enabled: true,
                sound: false
            }
        );
        assert_eq!(
            parse(Some(r#"{"enabled":false}"#)),
            Prefs {
                enabled: false,
                sound: false
            }
        );
        assert_eq!(
            parse(Some(r#"{"enabled":true,"sound":true}"#)),
            Prefs {
                enabled: true,
                sound: true
            }
        );
    }

    #[test]
    fn the_prefs_reach_the_page_as_enabled_and_sound() {
        let json = serde_json::to_value(Prefs {
            enabled: false,
            sound: true,
        })
        .expect("json");
        assert_eq!(json, serde_json::json!({ "enabled": false, "sound": true }));
    }

    #[test]
    fn a_system_with_a_settings_page_has_its_link_and_the_others_have_none() {
        assert_eq!(
            lookup(SETTINGS_PAGES, "macos"),
            Some("x-apple.systempreferences:com.apple.Notifications-Settings.extension")
        );
        assert_eq!(lookup(SETTINGS_PAGES, "windows"), Some("ms-settings:notifications"));
        assert_eq!(lookup(SETTINGS_PAGES, "linux"), None);
    }

    #[test]
    fn the_chime_has_players_on_macos_and_linux_and_none_on_windows() {
        let mac = lookup(CHIME, "macos")
            .and_then(|p| p.first().copied())
            .expect("macOS player");
        assert_eq!(mac, ("afplay", &["/System/Library/Sounds/Glass.aiff"][..]));
        let linux = lookup(CHIME, "linux").expect("Linux players");
        assert_eq!(
            linux.iter().map(|(p, _)| *p).collect::<Vec<_>>(),
            ["canberra-gtk-play", "paplay"]
        );
        assert_eq!(lookup(CHIME, "windows"), None);
    }

    #[test]
    fn a_long_text_is_cut_by_characters() {
        assert_eq!(clip("açaí", 3), "aça");
        assert_eq!(clip("ok", 10), "ok");
    }
}
