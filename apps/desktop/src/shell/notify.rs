// System notifications (spec 019 T043), the web's rules (the web app's src/features/notify.tsx): a chat that starts waiting
// for you, fails, or finishes while you look elsewhere; a routine's notice (its run found something or needs you).
// Routine chats don't notify on their states — their notices do. Clicking one brings Zorel forward and opens that chat.
// notify-rust shows them natively on all three systems; `wait_for_action` blocks, so each waits on its own thread.
// Their switch and the chime's are in Settings › General (screens/settings/notify.rs). macOS shows them only for a
// signed bundle (T048). The chime plays the system's own sound through the system's player: it does not go through a
// notification, so it works with the notices off (parity 6.6).
use std::collections::{HashMap, HashSet};

use tokio::sync::mpsc;

use crate::net::types::{ChatStatusState as State, Notice, NoticeOutcome};

#[derive(Debug, PartialEq, Eq)]
pub enum Moment {
    Waiting,
    Failed,
    Done,
}

/// What a status change is worth telling (labels.ts `noteworthy`).
fn noteworthy(before: Option<&State>, now: &State) -> Option<Moment> {
    match (before, now) {
        (Some(b), n) if b == n => None,
        (_, State::Waiting) => Some(Moment::Waiting),
        (_, State::Failed) => Some(Moment::Failed),
        (Some(State::Running), State::Idle) => Some(Moment::Done),
        _ => None,
    }
}

/// Remembers each chat's last state and which chats belong to routines.
#[derive(Default)]
pub struct Notifier {
    last: HashMap<String, State>,
    pub routine_chats: HashSet<String>,
}

impl Notifier {
    /// The moment to notify for this chat's new state, if any (the state is remembered either way).
    pub fn moment(&mut self, chat_id: &str, state: State) -> Option<Moment> {
        let moment = noteworthy(self.last.get(chat_id), &state);
        self.last.insert(chat_id.to_string(), state);
        moment.filter(|_| !self.routine_chats.contains(chat_id))
    }
}

/// The body of a routine's notice.
pub fn notice_body(notice: &Notice) -> String {
    match notice.outcome {
        NoticeOutcome::Needs => rust_i18n::t!("notify.routineNeeds", text = notice.text).into_owned(),
        _ => notice.text.clone(),
    }
}

/// Shows a notification; a click sends `chat_id` to `clicked`.
pub fn show(title: String, body: String, chat_id: String, clicked: mpsc::UnboundedSender<String>) {
    // Settings › Notifications turned off: nothing reaches the system.
    if !can_notify() || !crate::screens::settings::notify::enabled() {
        return;
    }
    std::thread::spawn(move || {
        let shown = notify_rust::Notification::new()
            .appname("Zorel")
            .summary(&title)
            .body(&body)
            .show();
        match shown {
            Ok(handle) => handle.wait_for_action(|action| {
                if action != "__closed" {
                    let _ = clicked.send(chat_id);
                }
            }),
            Err(e) => eprintln!("notification: {e}"),
        }
    });
}

/// The page per system where the system keeps Zorel's notification settings: the link the system opens (`App::open_url`
/// hands it over). Linux desktops share no such page, so there is none there and Settings offers no button.
const SETTINGS_PAGES: &[(&str, &str)] = &[
    (
        "macos",
        "x-apple.systempreferences:com.apple.Notifications-Settings.extension",
    ),
    ("windows", "ms-settings:notifications"),
];

/// The system's own notification settings for Zorel, where the system has a page for it.
pub fn system_settings_url() -> Option<&'static str> {
    lookup(SETTINGS_PAGES, std::env::consts::OS)
}

/// A sound player: its program and the arguments it takes.
type Player = (&'static str, &'static [&'static str]);

/// The players of the chime per system, in the order tried: a program that isn't installed is skipped. Windows plays
/// its own sound instead (`play_system_sound`).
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

/// The chime, when Settings › Notifications has it on: a short sound at the moments a notice is shown (the callers
/// decide them, and they skip the chat the person is looking at). Its own switch, so it plays with the notices off.
pub fn chime() {
    if crate::screens::settings::notify::sound() {
        play_chime();
    }
}

/// Plays the system's short sound now (the chime, and Listen in Settings), on a thread of its own: a player takes a
/// moment to start. A test build never starts one.
pub fn play_chime() {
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

/// macOS delivers notifications for an app bundle only: from a bare binary (cargo run) notify-rust falls back to an
/// app named "use_default" and macOS asks the person where that app is. So outside a .app it stays silent.
// ponytail: the packaged app (T048) carries its own bundle identifier; notifications work there.
fn can_notify() -> bool {
    if !cfg!(target_os = "macos") {
        return true;
    }
    let bundled = std::env::current_exe()
        .map(|exe| exe.to_string_lossy().contains(".app/Contents/MacOS/"))
        .unwrap_or(false);
    if !bundled {
        eprintln!("notification skipped: not running from an app bundle");
        return false;
    }
    // Inside a bundle notify-rust still needs the bundle's identifier, or it asks for "use_default" too.
    static SET: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *SET.get_or_init(|| match bundle_identifier() {
        #[cfg(target_os = "macos")]
        Some(id) => notify_rust::set_application(&id).is_ok(),
        _ => false,
    })
}

/// CFBundleIdentifier from the running bundle's Info.plist.
fn bundle_identifier() -> Option<String> {
    let exe = std::env::current_exe().ok()?;
    let plist = std::fs::read_to_string(exe.parent()?.parent()?.join("Info.plist")).ok()?;
    let after = plist.split("<key>CFBundleIdentifier</key>").nth(1)?;
    let value = after.split("<string>").nth(1)?.split("</string>").next()?;
    Some(value.trim().to_string())
}

#[cfg(test)]
mod tests {
    use super::{CHIME, Moment, Notifier, SETTINGS_PAGES, State, lookup, noteworthy};

    #[test]
    fn a_system_with_a_settings_page_has_its_link_and_the_others_have_none() {
        assert_eq!(
            lookup(SETTINGS_PAGES, "macos"),
            Some("x-apple.systempreferences:com.apple.Notifications-Settings.extension")
        );
        assert_eq!(lookup(SETTINGS_PAGES, "windows"), Some("ms-settings:notifications"));
        assert_eq!(
            lookup(SETTINGS_PAGES, "linux"),
            None,
            "no page every Linux desktop shares: no button"
        );
    }

    #[test]
    fn the_chime_has_a_player_on_macos_and_on_linux_with_a_fallback() {
        let (program, args) = lookup(CHIME, "macos")
            .and_then(|players| players.first().copied())
            .expect("macOS player");
        assert_eq!((program, args), ("afplay", &["/System/Library/Sounds/Glass.aiff"][..]));
        let linux = lookup(CHIME, "linux").expect("Linux players");
        assert_eq!(
            linux.iter().map(|(p, _)| *p).collect::<Vec<_>>(),
            ["canberra-gtk-play", "paplay"]
        );
        assert_eq!(
            lookup(CHIME, "windows"),
            None,
            "Windows plays its own alias, not a program"
        );
    }

    #[test]
    fn moments_follow_the_web() {
        assert_eq!(noteworthy(None, &State::Waiting), Some(Moment::Waiting));
        assert_eq!(noteworthy(Some(&State::Running), &State::Idle), Some(Moment::Done));
        assert_eq!(noteworthy(Some(&State::Idle), &State::Idle), None);
        assert_eq!(noteworthy(None, &State::Idle), None);
        let mut n = Notifier::default();
        n.routine_chats.insert("r".into());
        assert_eq!(n.moment("r", State::Failed), None); // a routine's chat tells through its notices
        assert_eq!(n.moment("c", State::Failed), Some(Moment::Failed));
        assert_eq!(n.moment("c", State::Failed), None);
    }
}
