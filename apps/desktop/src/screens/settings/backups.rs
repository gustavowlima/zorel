// Settings › General › Backup models (ARCHITECTURE §6.1; owner, 2026-11-17): the default list every agent whose own list
// is empty falls back to, in order. The editor is the agent page's (screens/failover.rs). It lives in General, beside
// the other defaults for all agents (how many work at once, the memory model), not in Providers, whose pages are one
// provider each while this list mixes providers. It saves as it changes, as the rest of General, except while the
// terms of two subscriptions wait: "I understand" saves it then.
use super::*;

use crate::screens::failover::{FailoverEditor, FailoverEvent};
use zorel_model::agents::Target;

impl Settings {
    /// The group: what the list does as its hint, then the editor in the card (made once the preferences arrive, from the list they hold).
    pub(super) fn backups_group(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let title = t!("failover.title").into_owned();
        let Some(prefs) = self.prefs.as_ref() else {
            return group(title, vec![crate::ui::skeleton::row("backups-sk", window, cx)], p).into_any_element();
        };
        let initial: Vec<Target> = prefs
            .failover
            .iter()
            .map(|f| Target {
                model: (*f.model).to_string(),
                account_id: f.account_id.clone(),
            })
            .collect();
        let store = self.store.clone();
        let editor = match &self.backups {
            Some(editor) => editor.clone(),
            None => {
                let editor = cx.new(|cx| FailoverEditor::new(store, None, initial, window, cx));
                cx.subscribe(&editor, |this, editor, e: &FailoverEvent, cx| match e {
                    FailoverEvent::Changed => this.save_backups(&editor, cx),
                    // A row's Set up opens that provider's page (parity 6.17).
                    FailoverEvent::SetUp(page) => cx.emit(SettingsEvent::Navigate(crate::route::Route::Settings {
                        section: Section::Providers,
                        provider: Some(page.to_string()),
                        skill: None,
                    })),
                    FailoverEvent::OpenDefaults => {}
                })
                .detach();
                self.backups = Some(editor.clone());
                editor
            }
        };
        group_with(
            title,
            Some(t!("failover.globalIntro").into_owned()),
            None,
            vec![
                div()
                    .px(px(space::X3))
                    .py(px(space::X2))
                    .child(editor)
                    .into_any_element(),
            ],
            p,
        )
        .into_any_element()
    }

    /// Saves the list as it is now, unless the terms still wait (their "I understand" saves it).
    fn save_backups(&mut self, editor: &Entity<FailoverEditor>, cx: &mut Context<Self>) {
        let editor = editor.read(cx);
        if editor.terms_pending(cx) {
            return;
        }
        let list: Vec<Value> = editor.targets().iter().map(Target::json).collect();
        self.put_pref("failover", json!({ "failover": list }), cx);
    }
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::rc::Rc;
    use std::sync::Mutex;
    use std::time::Duration;

    use gpui_kit::{AppContext as _, Context, Entity, IntoElement, Render, TestAppContext, Window, WindowHandle};
    use gpui_kit::{base::Root, test::TestWindowExt as _};
    use serde_json::{Value, json};

    use crate::net::types::{ModelInfo, ProviderAccount};
    use crate::screens::agents::testing::{Sent, frame, host, recording_engine_with, store_at};
    use crate::screens::settings::{Section, Settings};
    use crate::state::prefs::Prefs;

    /// Draws only the backup models group of a General Settings.
    struct Group(Entity<Settings>);

    impl Render for Group {
        fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            self.0.update(cx, |s, cx| s.backups_group(window, cx))
        }
    }

    fn model(id: &str, kind: &str) -> ModelInfo {
        let provider = id.split('/').next().unwrap_or_default();
        serde_json::from_value(json!({
            "id": id, "provider": provider, "kind": kind, "available": true, "hint": "", "name": null, "note": null
        }))
        .expect("a model")
    }

    fn account(id: &str) -> ProviderAccount {
        serde_json::from_value(json!({
            "id": id, "label": id, "kind": "subscription", "provider": "claude", "isDefault": id == "home",
            "installed": true, "loggedIn": true, "loggingIn": false, "identity": null,
            "limitedUntil": null, "usage": null, "createdAt": 0
        }))
        .expect("an account")
    }

    fn prefs(failover: Value, accepted: bool) -> String {
        json!({
            "failoverTermsAcceptedAt": if accepted { json!(1) } else { Value::Null }, "failover": failover,
            "paused": false, "nativeSkills": false, "maxRunning": 4, "maxPerChat": 0, "memoryModel": "",
            "timeProfile": { "timeZone": "UTC", "quietHours": null, "dayStartMinutes": 480, "dayStartSet": null, "learned": 0 }
        })
        .to_string()
    }

    /// The engine answers the preferences with this list (terms accepted) and leaves the rest open.
    fn three_backups(sent: &Sent) -> Option<String> {
        (sent.method == "GET" && sent.path == "/api/preferences").then(|| {
            prefs(
                json!([
                    { "model": "claude-cli/sonnet", "accountId": "work" },
                    { "model": "claude-cli/sonnet", "accountId": null },
                    { "model": "claude-cli/opus", "accountId": null }
                ]),
                true,
            )
        })
    }

    fn one_api_backup(sent: &Sent) -> Option<String> {
        (sent.method == "GET" && sent.path == "/api/preferences")
            .then(|| prefs(json!([{ "model": "openai/gpt-4o", "accountId": null }]), true))
    }

    /// Two subscriptions of one provider in the list, the terms not accepted yet (until "I understand" is sent).
    fn terms_waiting(sent: &Sent) -> Option<String> {
        let list = json!([
            { "model": "claude-cli/sonnet", "accountId": "work" },
            { "model": "claude-cli/opus", "accountId": "home" }
        ]);
        match (sent.method.as_str(), sent.path.as_str()) {
            ("GET", "/api/preferences") => Some(prefs(list, false)),
            ("POST", "/api/preferences/failover-terms") => Some(prefs(list, true)),
            _ => None,
        }
    }

    /// The group in a window, over an engine that answers with `answer`.
    fn open(
        cx: &mut TestAppContext,
        answer: fn(&Sent) -> Option<String>,
    ) -> (WindowHandle<Root>, Entity<Settings>, std::sync::Arc<Mutex<Vec<Sent>>>) {
        crate::screens::settings::harness::isolate_config();
        let (url, sent) = recording_engine_with(answer);
        cx.update(|cx| cx.set_global(Prefs::default()));
        let store = store_at(cx, &url, |s| {
            s.loaded = true;
            s.accounts = vec![account("home"), account("work")];
            s.models = vec![
                model("claude-cli/sonnet", "subscription"),
                model("claude-cli/opus", "subscription"),
                model("openai/gpt-4o", "api"),
            ];
        });
        let slot: Rc<RefCell<Option<Entity<Settings>>>> = Rc::default();
        let keep = slot.clone();
        let window = host(cx, move |_, cx| {
            let settings = cx.new(|cx| Settings::new(store, Section::General, cx));
            *keep.borrow_mut() = Some(settings.clone());
            cx.new(|cx| {
                cx.observe(&settings, |_, _, cx| cx.notify()).detach();
                Group(settings)
            })
        });
        let settings = slot.borrow().clone().expect("the settings are made");
        (window, settings, sent)
    }

    fn shows(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) -> bool {
        frame(cx, window);
        cx.update_window(window.into(), |_, window, _| window.try_find(id.to_string()).is_some())
            .expect("the window is open")
    }

    /// Waits (2 s at most) until the element is drawn: the preferences come from the network thread.
    fn arrives(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) -> bool {
        for _ in 0..400 {
            if shows(cx, window, id) {
                return true;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        false
    }

    fn press(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) {
        let id = id.to_string();
        cx.update_window(window.into(), move |_, window, cx| window.click(id, cx))
            .expect("the window is open");
    }

    /// The last request with this method and path, once one has arrived (2 s at most).
    fn last_to(cx: &mut TestAppContext, sent: &Mutex<Vec<Sent>>, method: &str, path: &str) -> Sent {
        sent_with(cx, sent, method, path, |_| true)
    }

    /// The first request with this method and path whose body `fits`, once it has arrived (2 s at most).
    fn sent_with(
        cx: &mut TestAppContext,
        sent: &Mutex<Vec<Sent>>,
        method: &str,
        path: &str,
        fits: impl Fn(&Value) -> bool,
    ) -> Sent {
        for _ in 0..400 {
            cx.run_until_parked();
            let found = sent
                .lock()
                .expect("the request log")
                .iter()
                .rev()
                .find(|r| r.method == method && r.path == path && fits(&r.body))
                .cloned();
            if let Some(found) = found {
                return found;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        panic!(
            "{method} {path} with that body did not reach the engine in 2 s: {:?}",
            sent.lock()
        );
    }

    /// Saves of the default list carrying this list.
    fn saved(cx: &mut TestAppContext, sent: &Mutex<Vec<Sent>>, list: Value) -> Sent {
        sent_with(cx, sent, "PUT", "/api/preferences/failover", |body| {
            body["failover"] == list
        })
    }

    /// Where an element was drawn on the last frame.
    fn bounds(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) -> gpui_kit::Bounds<gpui_kit::Pixels> {
        frame(cx, window);
        cx.update_window(window.into(), |_, window, _| window.find(id.to_string()).bounds())
            .expect("the window is open")
    }

    fn requests_to(sent: &Mutex<Vec<Sent>>, method: &str, path: &str) -> usize {
        sent.lock()
            .expect("the request log")
            .iter()
            .filter(|r| r.method == method && r.path == path)
            .count()
    }

    // The default list (parity 3.16, as the owner decided on 2026-11-17): Settings edits it with the agent page's editor,
    // and each change saves it in order.
    #[gpui_kit::test]
    async fn the_default_backups_are_edited_in_settings_and_saved_in_order(cx: &mut TestAppContext) {
        let (window, _, sent) = open(cx, three_backups);
        assert!(arrives(cx, window, "failover-manage"));
        press(cx, window, "failover-manage");
        assert!(
            arrives(cx, window, "failover-manage-remove-2"),
            "the saved list is shown"
        );
        assert!(
            !shows(cx, window, "failover-manage-remove-3"),
            "three backups are listed"
        );
        press(cx, window, "failover-manage-add");
        assert!(shows(cx, window, "failover-manage-remove-3"), "Add starts a fourth row");
        press(cx, window, "failover-manage-remove-2");
        press(cx, window, "failover-manage-remove-3");
        assert!(!shows(cx, window, "failover-manage-remove-2"), "Remove takes a row out");
        // Each change saves the rows in their order, without the removed ones.
        saved(
            cx,
            &sent,
            json!([
                { "model": "claude-cli/sonnet", "accountId": "work" },
                { "model": "claude-cli/sonnet", "accountId": null }
            ]),
        );
    }

    // Alt+↑ on a focused row moves it one place up (the keyboard way of the drag), and the new order is saved.
    #[gpui_kit::test]
    async fn alt_up_on_a_focused_row_moves_it_and_saves_the_order(cx: &mut TestAppContext) {
        let (window, _, sent) = open(cx, three_backups);
        assert!(arrives(cx, window, "failover-manage"));
        press(cx, window, "failover-manage");
        assert!(arrives(cx, window, "failover-manage-row-1-grip"), "each row has a grip");
        // The grip shows on hover; a press on it focuses the row.
        cx.update_window(window.into(), |_, window, cx| {
            window.hover("failover-manage-row-1".to_string(), cx)
        })
        .expect("the window is open");
        frame(cx, window);
        press(cx, window, "failover-manage-row-1-grip");
        cx.update_window(window.into(), |_, window, cx| window.press("alt-up", cx))
            .expect("the window is open");
        // The second row is now the first.
        saved(
            cx,
            &sent,
            json!([
                { "model": "claude-cli/sonnet", "accountId": null },
                { "model": "claude-cli/sonnet", "accountId": "work" },
                { "model": "claude-cli/opus", "accountId": null }
            ]),
        );
    }

    // Dragging a row's grip past another row moves it there, live as the sidebar's rows, and the drop saves the order.
    #[gpui_kit::test]
    async fn dragging_a_grip_moves_the_row_and_the_drop_saves_the_order(cx: &mut TestAppContext) {
        let (window, _, sent) = open(cx, three_backups);
        assert!(arrives(cx, window, "failover-manage"));
        press(cx, window, "failover-manage");
        assert!(arrives(cx, window, "failover-manage-row-0-grip"));
        let from = bounds(cx, window, "failover-manage-row-0-grip").center();
        let last = bounds(cx, window, "failover-manage-row-2");
        // Into the lower half of the last row: past its middle in the direction of travel.
        let to = gpui_kit::point(last.center().x, last.bottom() - gpui_kit::px(crate::ui::space::X0_5));
        cx.update_window(window.into(), move |_, window, cx| window.drag(from, to, cx))
            .expect("the window is open");
        saved(
            cx,
            &sent,
            json!([
                { "model": "claude-cli/sonnet", "accountId": null },
                { "model": "claude-cli/opus", "accountId": null },
                { "model": "claude-cli/sonnet", "accountId": "work" }
            ]),
        );
    }

    /// The list holds eight at most: Add goes off at the eighth.
    #[gpui_kit::test]
    async fn the_default_list_holds_eight_backups_at_most(cx: &mut TestAppContext) {
        let (window, _, _) = open(cx, one_api_backup);
        assert!(arrives(cx, window, "failover-manage"));
        press(cx, window, "failover-manage");
        assert!(arrives(cx, window, "failover-manage-remove-0"));
        for _ in 0..7 {
            press(cx, window, "failover-manage-add");
        }
        assert!(
            shows(cx, window, "failover-manage-remove-7"),
            "the eighth backup is listed"
        );
        frame(cx, window);
        let off = cx
            .update_window(window.into(), |_, window, _| {
                window
                    .try_find("failover-manage-add".to_string())
                    .and_then(|e| e.disabled())
            })
            .expect("the window is open");
        assert_eq!(off, Some(true), "at eight, Add is off");
    }

    /// A backup on an API model is charged by usage, and its row in the Manage dialog says so.
    #[gpui_kit::test]
    async fn a_default_backup_on_an_api_model_is_charged_by_usage(cx: &mut TestAppContext) {
        let (window, _, _) = open(cx, one_api_backup);
        assert!(arrives(cx, window, "failover-manage"));
        press(cx, window, "failover-manage");
        assert!(
            arrives(cx, window, "failover-per-token-0"),
            "a backup on an API model says it is charged by usage"
        );
    }

    /// Two subscriptions of one provider: nothing is saved until "I understand", which accepts the terms and saves.
    #[gpui_kit::test]
    async fn the_terms_hold_the_save_until_accepted(cx: &mut TestAppContext) {
        let (window, _, sent) = open(cx, terms_waiting);
        assert!(
            arrives(cx, window, "failover-terms-accept"),
            "the terms of two subscriptions are asked"
        );
        press(cx, window, "failover-manage");
        assert!(arrives(cx, window, "failover-manage-add"));
        press(cx, window, "failover-manage-add");
        cx.run_until_parked();
        assert_eq!(
            requests_to(&sent, "PUT", "/api/preferences/failover"),
            0,
            "a change waits for the terms"
        );
        press(cx, window, "failover-manage-done");
        press(cx, window, "failover-terms-accept");
        let accepted = last_to(cx, &sent, "POST", "/api/preferences/failover-terms");
        assert_eq!(accepted.body, json!({}), "I understand sends the acceptance");
        let saved = last_to(cx, &sent, "PUT", "/api/preferences/failover");
        assert_eq!(
            saved.body["failover"].as_array().map(Vec::len),
            Some(3),
            "once accepted, the list waiting is saved"
        );
    }
}
