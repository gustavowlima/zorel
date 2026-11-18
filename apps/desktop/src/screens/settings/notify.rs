// Settings › General › Desktop notifications (the web app's src/features/notify.tsx, NotifySetting): on or off for this
// computer, and a test that shows one like the real ones; where the system keeps Zorel's notification settings, a button
// that opens them (parity 6.5). The chime (the web's SoundSetting) has its own switch and a Listen button (parity 6.6).
// Both settings are kept in one small file in the config folder (not in the interface preferences: those are
// zorel-model's). Notices read the first before they show, the chime the second when a moment comes (shell/notify.rs).
// Not done: the system's own block. macOS would say it through UNUserNotificationCenter, which answers only inside a
// signed app bundle (T048), and Windows through its toast settings; neither is read here, so the hint says where to allow it.
use super::*;

use crate::ui::button::{Button, Size, Variant};

const FILE: &str = "notify.json";

fn file() -> Option<std::path::PathBuf> {
    zorel_model::prefs::config_dir().map(|dir| dir.join(FILE))
}

fn read() -> Option<String> {
    file().and_then(|path| std::fs::read_to_string(path).ok())
}

/// The flag `key` of a saved file, or `default` when the file is missing, broken or doesn't say.
fn flag(text: Option<&str>, key: &str, default: bool) -> bool {
    text.and_then(|t| serde_json::from_str::<Value>(t).ok())
        .and_then(|v| v[key].as_bool())
        .unwrap_or(default)
}

/// Notices are on unless the file says off (a missing or broken file is on, the default).
fn reads_on(text: Option<&str>) -> bool {
    flag(text, "enabled", true)
}

/// The chime is off unless the file says on (the web's default).
fn reads_sound(text: Option<&str>) -> bool {
    flag(text, "sound", false)
}

/// Whether notices show (read by shell/notify.rs before it shows one).
pub(crate) fn enabled() -> bool {
    reads_on(read().as_deref())
}

/// Whether the chime plays (read by shell/notify.rs when a moment comes).
pub(crate) fn sound() -> bool {
    reads_sound(read().as_deref())
}

/// Saves both settings (the file keeps each value); a failed write is logged, the switches still show the choice.
fn save(enabled: bool, sound: bool) {
    crate::state::prefs::guard_writes();
    let Some(path) = file() else { return };
    let written = path
        .parent()
        .map_or(Ok(()), std::fs::create_dir_all)
        .and_then(|_| std::fs::write(&path, json!({ "enabled": enabled, "sound": sound }).to_string()));
    if let Err(e) = written {
        eprintln!("notify: {e}");
    }
}

impl Settings {
    /// The group: the notices' switch (it takes effect at once), and while on, Send a test and the system's page for
    /// Zorel (where there is one) on the quiet line under its hint; then the chime's switch, with Listen under its hint.
    pub(super) fn notify_group(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let view = cx.entity().downgrade();
        let view_sound = view.clone();
        let on = self.notify_on;
        let system = on.then(crate::shell::notify::system_settings_url).flatten();
        let test = on.then(|| {
            Button::new("notify-test", t!("notify.sendTest").into_owned())
                .variant(Variant::Link)
                .size(Size::Sm)
                .on_click(cx.listener(|_, _, _, _| {
                    let (sender, _receiver) = tokio::sync::mpsc::unbounded_channel();
                    crate::shell::notify::show(
                        t!("app.name").into_owned(),
                        t!("notify.test").into_owned(),
                        "notify.test".to_string(),
                        sender,
                    );
                }))
                .into_any_element()
        });
        let open = system.map(|url| {
            Button::new("notify-system", t!("notify.systemSettings").into_owned())
                .variant(Variant::Link)
                .size(Size::Sm)
                .on_click(move |_, _, cx| cx.open_url(url))
                .into_any_element()
        });
        let switch = bare(
            "settings-notify",
            t!("notify.title").into_owned(),
            on,
            Rc::new(move |next, _, cx| {
                let _ = view.update(cx, |this, cx| {
                    this.notify_on = next;
                    save(this.notify_on, this.notify_sound);
                    cx.notify();
                });
            }),
            window,
            cx,
        );
        // Where the system has a page, its hint says the system decides too (the web's second line).
        let hint = if system.is_some() {
            format!("{} {}", t!("notify.hint"), t!("notify.systemHint"))
        } else {
            t!("notify.hint").into_owned()
        };
        let sound_on = self.notify_sound;
        let sound_switch = bare(
            "settings-notify-sound",
            t!("notify.sound").into_owned(),
            sound_on,
            Rc::new(move |next, _, cx| {
                let _ = view_sound.update(cx, |this, cx| {
                    this.notify_sound = next;
                    save(this.notify_on, this.notify_sound);
                    cx.notify();
                });
            }),
            window,
            cx,
        );
        let listen = Button::new("notify-listen", t!("notify.listen").into_owned())
            .variant(Variant::Link)
            .size(Size::Sm)
            .on_click(|_, _, _| crate::shell::notify::play_chime())
            .into_any_element();
        group(
            t!("notify.group").into_owned(),
            vec![
                row_actions(
                    t!("notify.title").into_owned(),
                    hint,
                    switch,
                    test.into_iter().chain(open).collect(),
                    p,
                ),
                row_actions(
                    t!("notify.sound").into_owned(),
                    t!("notify.soundHint").into_owned(),
                    sound_switch,
                    vec![listen],
                    p,
                ),
            ],
            p,
        )
        .into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::{reads_on, reads_sound};

    #[test]
    fn notices_are_on_unless_the_file_says_off() {
        assert!(reads_on(None), "no file yet: on");
        assert!(reads_on(Some("not json")), "a broken file: on");
        assert!(reads_on(Some(r#"{"enabled": true}"#)));
        assert!(!reads_on(Some(r#"{"enabled": false}"#)));
    }

    #[test]
    fn the_chime_is_off_unless_the_file_says_on_and_it_is_apart_from_the_notices() {
        assert!(!reads_sound(None), "no file yet: no chime (the web's default)");
        assert!(!reads_sound(Some("not json")));
        assert!(!reads_sound(Some(r#"{"enabled": true}"#)));
        assert!(
            reads_sound(Some(r#"{"enabled": false, "sound": true}"#)),
            "the chime plays with notices off"
        );
        assert!(!reads_on(Some(r#"{"enabled": false, "sound": true}"#)));
    }
}

#[cfg(test)]
mod ui_tests {
    use gpui_kit::TestAppContext;

    use crate::screens::settings::harness;

    fn draw(
        s: &mut crate::screens::settings::Settings,
        window: &mut gpui_kit::Window,
        cx: &mut gpui_kit::Context<crate::screens::settings::Settings>,
    ) -> gpui_kit::AnyElement {
        s.notify_group(window, cx)
    }

    #[gpui_kit::test]
    async fn the_test_notice_is_offered_only_while_notices_are_on(cx: &mut TestAppContext) {
        let open = harness::open_part(cx, draw);
        open.edit(cx, |s, _| s.notify_on = true);
        assert!(
            open.shows(cx, "notify-test"),
            "a test notice can be sent while notices are on"
        );
        open.edit(cx, |s, _| s.notify_on = false);
        assert!(!open.shows(cx, "notify-test"), "nothing to test while they are off");
    }

    #[gpui_kit::test]
    async fn the_system_page_is_offered_only_while_notices_are_on_and_the_system_has_one(cx: &mut TestAppContext) {
        let open = harness::open_part(cx, draw);
        let has_page = crate::shell::notify::system_settings_url().is_some();
        open.edit(cx, |s, _| s.notify_on = true);
        assert_eq!(
            open.shows(cx, "notify-system"),
            has_page,
            "the system's notification settings are offered where the system has a page"
        );
        open.edit(cx, |s, _| s.notify_on = false);
        assert!(
            !open.shows(cx, "notify-system"),
            "nothing to open while notices are off"
        );
    }

    // The row keeps one control on the right (the switch, on the title's line); Send a test sits on the quiet line under
    // the hint, on the text's left edge, never squeezed beside the switch.
    #[gpui_kit::test]
    async fn the_switch_is_alone_on_the_right_and_the_test_sits_under_the_hint(cx: &mut TestAppContext) {
        let open = harness::open_part(cx, draw);
        open.edit(cx, |s, _| s.notify_on = true);
        let switch = open.bounds(cx, "settings-notify").expect("the switch is drawn");
        let test = open.bounds(cx, "notify-test").expect("Send a test is drawn");
        assert!(test.top() >= switch.bottom(), "the test is under the switch's line");
        assert!(test.right() < switch.left(), "the test is on the text's side");
    }

    #[gpui_kit::test]
    async fn the_chime_has_its_own_switch_and_listen_whatever_the_notices_say(cx: &mut TestAppContext) {
        let open = harness::open_part(cx, draw);
        open.edit(cx, |s, _| {
            s.notify_on = false;
            s.notify_sound = true;
        });
        assert!(open.shows(cx, "notify-listen"), "Listen is there with the notices off");
        assert_eq!(
            open.checked(cx, "settings-notify-sound"),
            Some(true),
            "the chime's switch shows its own setting"
        );
        assert_eq!(open.checked(cx, "settings-notify"), Some(false));
    }
}
