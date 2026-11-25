use gpui_kit::{
    AppContext as _, Bounds, Entity, TestAppContext, VisualTestContext, Window, WindowBounds, WindowHandle,
    WindowOptions, base::Root, px, size, test::TestWindowExt,
};
use rust_i18n::t;
use serde_json::json;

use std::{cell::RefCell, rc::Rc};

use super::{Onboarding, OnboardingEvent, Step, install_failed};
use crate::{
    route::Route,
    screens::{agents::testing, settings::Section},
    shell::servers::Servers,
    state::{prefs::Prefs, store::Store},
    ui::layout,
};
use zorel_model::onboarding::{TEMPLATES, Trust};

/// The globals the views read; saves go to a temp folder.
fn globals(cx: &mut TestAppContext) {
    crate::screens::settings::harness::isolate_config();
    cx.update(|cx| {
        gpui_kit::init(cx);
        cx.set_global(Prefs::default());
        cx.set_global(Servers::default());
        crate::theme::install(cx);
    });
}

struct Open {
    window: WindowHandle<Root>,
    view: Entity<Onboarding>,
    store: Entity<Store>,
}

/// A window with the first run over `store`.
fn open_with(cx: &mut TestAppContext, store: Entity<Store>) -> Open {
    globals(cx);
    let for_view = store.clone();
    let (window, view) = cx.update(|cx| {
        let options = WindowOptions {
            window_bounds: Some(WindowBounds::Windowed(Bounds {
                origin: Default::default(),
                size: size(px(layout::PANEL_W), px(layout::PANEL_W)),
            })),
            ..Default::default()
        };
        gpui_kit::open_window(options, cx, move |_, cx| cx.new(|cx| Onboarding::new(for_view, cx)))
            .expect("the first run's window opens")
    });
    Open {
        window: window.downcast::<Root>().expect("the window's root"),
        view,
        store,
    }
}

/// A store that can run an agent (Claude signed in), its lists read; no engine answers.
fn ready_store(cx: &mut TestAppContext) -> Entity<Store> {
    testing::store(cx, ready)
}

fn ready(s: &mut crate::state::store::StoreData) {
    s.loaded = true;
    s.models = serde_json::from_value(json!([{
        "id": "claude-cli/sonnet", "provider": "claude-cli", "kind": "subscription", "available": true,
        "hint": "", "name": null, "note": null
    }]))
    .expect("a model");
}

/// Draws one frame and reads it: the motion of a new step finishes first.
fn frame<T>(cx: &mut TestAppContext, window: WindowHandle<Root>, read: impl FnOnce(&mut Window) -> T) -> T {
    cx.executor().advance_clock(std::time::Duration::from_secs(1));
    cx.run_until_parked();
    cx.update_window(window.into(), move |_, window, cx| {
        window.render_frame(cx);
        read(window)
    })
    .expect("the test window is open")
}

fn shows(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) -> bool {
    let id = id.to_string();
    frame(cx, window, move |window| window.try_find(id).is_some())
}

fn step(cx: &mut TestAppContext, open: &Open) -> Step {
    frame(cx, open.window, |_| ());
    open.view.read_with(cx, |v, _| v.step)
}

fn press(cx: &mut TestAppContext, open: &Open, keys: &str) {
    VisualTestContext::from_window(open.window.into(), cx).simulate_keystrokes(keys);
    frame(cx, open.window, |_| ());
}

fn type_in(
    cx: &mut TestAppContext,
    open: &Open,
    field: fn(&Onboarding) -> Option<Entity<gpui_kit::component::input::InputState>>,
    text: &str,
) {
    let input = open.view.read_with(cx, |v, _| field(v)).expect("the field is drawn");
    let text = text.to_string();
    cx.update_window(open.window.into(), |_, window, cx| {
        input.update(cx, |i, cx| i.set_value(text, window, cx))
    })
    .expect("the test window is open");
}

/// Enter goes on from every step (a field's Enter, or the step's own on Scan and Trust), Ask waits for words that
/// make an agent, ←/→ move the trust level, and Back walks back.
#[gpui_kit::test]
async fn enter_walks_the_steps_and_back_returns(cx: &mut TestAppContext) {
    let store = ready_store(cx);
    let open = open_with(cx, store);
    assert_eq!(step(cx, &open), Step::Hello);
    type_in(cx, &open, |v| v.person.clone(), "Ana");
    press(cx, &open, "enter");
    assert_eq!(step(cx, &open), Step::Scan, "the name's Enter goes on");

    open.view.update(cx, |v, cx| {
        v.cli_read = true;
        cx.notify();
    });
    assert!(
        shows(cx, open.window, "onboarding-continue"),
        "everything known: Continue"
    );
    press(cx, &open, "enter");
    assert_eq!(step(cx, &open), Step::Ask);

    press(cx, &open, "enter");
    assert_eq!(step(cx, &open), Step::Ask, "no words, no agent: Enter waits");
    type_in(cx, &open, |v| v.wish.clone(), "responder meus clientes");
    open.view.update(cx, |v, cx| v.wish_changed(cx));
    assert_eq!(open.view.read_with(cx, |v, _| v.template.map(|t| t.name)), Some("Duda"));
    press(cx, &open, "enter");
    assert_eq!(step(cx, &open), Step::Trust);

    assert_eq!(open.view.read_with(cx, |v, _| v.level), Trust::Workspace);
    press(cx, &open, "left");
    assert_eq!(open.view.read_with(cx, |v, _| v.level), Trust::Ask);
    press(cx, &open, "enter");
    assert_eq!(step(cx, &open), Step::Perms);
    press(cx, &open, "enter");
    assert_eq!(
        step(cx, &open),
        Step::Suggest,
        "permissions lead to the suggestions question"
    );

    cx.update_window(open.window.into(), |_, window, cx| window.click("onboarding-back", cx))
        .expect("the test window is open");
    assert_eq!(step(cx, &open), Step::Perms, "Back walks back");
    assert_eq!(open.view.read_with(cx, |v, _| v.dir), -1.);
}

/// Finishing makes the agent from the template with the chosen access, names the person and the first workspace,
/// and hands Home the new agent.
#[gpui_kit::test]
async fn finishing_creates_the_agent_for_the_person(cx: &mut TestAppContext) {
    let (url, sent) = testing::recording_engine_with(|s| {
        (s.method == "POST" && s.path == "/api/agents").then(|| {
            json!({
                "id": "a1", "projectId": null, "name": "Duda", "title": "", "description": "", "instructions": "",
                "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "full",
                "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
                "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
            })
            .to_string()
        })
    });
    let store = testing::store_at(cx, &url, ready);
    let open = open_with(cx, store);
    let finished: Rc<RefCell<Vec<String>>> = Default::default();
    let sink = finished.clone();
    cx.update(|cx| {
        cx.subscribe(&open.view, move |_, event: &OnboardingEvent, _| {
            if let OnboardingEvent::Finished(id) = event {
                sink.borrow_mut().push(id.clone())
            }
        })
        .detach();
    });
    type_in(cx, &open, |v| v.person.clone(), "Ana");
    open.view.update(cx, |v, cx| {
        v.template = Some(TEMPLATES[0]);
        v.level = Trust::Full;
        v.perms.folder = None;
        v.step = Step::Suggest;
        cx.notify();
    });
    frame(cx, open.window, |_| ());
    open.view.update(cx, |v, cx| v.advance(cx));
    for _ in 0..400 {
        frame(cx, open.window, |_| ());
        if !finished.borrow().is_empty() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
    assert_eq!(finished.borrow().as_slice(), ["a1"], "Home gets the new agent");
    let body = sent
        .lock()
        .expect("the request log")
        .iter()
        .find(|s| s.method == "POST" && s.path == "/api/agents")
        .map(|s| s.body.clone())
        .expect("the agent was sent");
    assert_eq!(body["name"], "Duda");
    assert_eq!(body["access"], "full", "the trust chosen");
    assert_eq!(body["model"], "claude-cli/sonnet");
    assert_eq!(body["instructions"], TEMPLATES[0].instructions);
    assert!(
        open.store.read_with(cx, |s, _| s.agents.iter().any(|a| a.id == "a1")),
        "the store knows it at once"
    );
    assert_eq!(
        body["projectId"],
        serde_json::Value::Null,
        "no folder chosen, no project"
    );
    assert_eq!(cx.update(|cx| Prefs::get(cx).person_name.clone()), "Ana");
}

/// "Turn on suggestions" and "Not now" each send the person's answer once, with the agent, as the setting.
#[gpui_kit::test]
async fn the_suggestions_answer_is_sent_with_the_first_run(cx: &mut TestAppContext) {
    for (button, expected) in [("onboarding-continue", true), ("onboarding-suggest-no", false)] {
        let (url, sent) = testing::recording_engine_with(|s| {
            (s.method == "POST" && s.path == "/api/agents").then(|| {
                json!({
                    "id": "a1", "projectId": null, "name": "Duda", "title": "", "description": "", "instructions": "",
                    "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "full",
                    "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
                    "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
                })
                .to_string()
            })
        });
        let store = testing::store_at(cx, &url, ready);
        let open = open_with(cx, store);
        open.view.update(cx, |v, cx| {
            v.template = Some(TEMPLATES[0]);
            v.perms.folder = None;
            v.step = Step::Suggest;
            cx.notify();
        });
        frame(cx, open.window, |_| ());
        cx.update_window(open.window.into(), |_, window, cx| window.click(button, cx))
            .expect("the test window is open");
        for _ in 0..400 {
            frame(cx, open.window, |_| ());
            if sent
                .lock()
                .expect("the request log")
                .iter()
                .any(|s| s.method == "PUT" && s.path == "/api/suggestions/setting")
            {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        let log = sent.lock().expect("the request log").clone();
        let put = log
            .iter()
            .find(|s| s.method == "PUT" && s.path == "/api/suggestions/setting")
            .expect("the answer was sent");
        assert_eq!(put.body["enabled"], expected);
    }
}

/// A work folder chosen on the permissions step is made a project first, and the agent is made in it.
#[gpui_kit::test]
async fn a_chosen_folder_becomes_the_agents_project(cx: &mut TestAppContext) {
    let (url, sent) = testing::recording_engine_with(|s| match (s.method.as_str(), s.path.as_str()) {
        ("POST", "/api/projects") => Some(json!({ "id": "p1" }).to_string()),
        ("POST", "/api/agents") => Some(
            json!({
                "id": "a1", "projectId": "p1", "name": "Duda", "title": "", "description": "", "instructions": "",
                "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "workspace",
                "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
                "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
            })
            .to_string(),
        ),
        _ => None,
    });
    let store = testing::store_at(cx, &url, ready);
    let open = open_with(cx, store);
    open.view.update(cx, |v, cx| {
        v.template = Some(TEMPLATES[0]);
        v.perms.folder = Some("/work/loja".into());
        v.step = Step::Suggest;
        cx.notify();
    });
    frame(cx, open.window, |_| ());
    open.view.update(cx, |v, cx| v.advance(cx));
    for _ in 0..400 {
        frame(cx, open.window, |_| ());
        if sent
            .lock()
            .expect("the request log")
            .iter()
            .any(|s| s.method == "POST" && s.path == "/api/agents")
        {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
    let log = sent.lock().expect("the request log").clone();
    let project = log
        .iter()
        .find(|s| s.method == "POST" && s.path == "/api/projects")
        .expect("the project was made");
    assert_eq!(project.body["path"], "/work/loja");
    assert_eq!(project.body["name"], "loja");
    let agent = log
        .iter()
        .find(|s| s.method == "POST" && s.path == "/api/agents")
        .unwrap_or_else(|| {
            panic!(
                "the agent was made; sent: {:?}",
                log.iter().map(|s| (&s.method, &s.path)).collect::<Vec<_>>()
            )
        });
    assert_eq!(agent.body["projectId"], "p1", "the agent works in that project");
}

/// Skip works on any step: it makes no agent (nothing is sent to the engine), keeps the name typed so far, and
/// leaves the preference the app reads to keep the first run away.
#[gpui_kit::test]
async fn skipping_makes_no_agent_and_keeps_the_name(cx: &mut TestAppContext) {
    let (url, sent) = testing::recording_engine();
    let store = testing::store_at(cx, &url, ready);
    let open = open_with(cx, store);
    let skipped: Rc<RefCell<usize>> = Default::default();
    let sink = skipped.clone();
    cx.update(|cx| {
        cx.subscribe(&open.view, move |_, event: &OnboardingEvent, _| {
            if let OnboardingEvent::Skipped = event {
                *sink.borrow_mut() += 1
            }
        })
        .detach();
    });
    type_in(cx, &open, |v| v.person.clone(), "Ana");
    open.view.update(cx, |v, cx| {
        v.step = Step::Ask;
        cx.notify();
    });
    frame(cx, open.window, |_| ());
    cx.update_window(open.window.into(), |_, window, cx| window.click("onboarding-skip", cx))
        .expect("the test window is open");
    assert_eq!(*skipped.borrow(), 1, "Skip is announced once");
    assert!(
        sent.lock()
            .expect("the request log")
            .iter()
            .all(|s| !(s.method == "POST" && s.path == "/api/agents")),
        "no agent is made"
    );
    assert_eq!(
        cx.update(|cx| Prefs::get(cx).person_name.clone()),
        "Ana",
        "the name is kept"
    );
    assert!(
        cx.update(|cx| Prefs::get(cx).first_run_skipped),
        "the first run is not shown again"
    );
}

#[gpui_kit::test]
async fn the_agy_command_is_copied_to_the_clipboard(cx: &mut TestAppContext) {
    let store = ready_store(cx);
    let open = open_with(cx, store);
    open.view.update(cx, |v, cx| {
        v.cli = Some(json!([{ "id": "antigravity", "version": "1.0" }]));
        v.cli_read = true;
        v.step = Step::Scan;
        cx.notify();
    });
    frame(cx, open.window, |_| ());
    cx.update_window(open.window.into(), |_, window, cx| window.click("agy-copy", cx))
        .expect("the test window is open");
    let copied = cx.update(|cx| cx.read_from_clipboard()).and_then(|item| item.text());
    assert_eq!(copied.as_deref(), Some("agy"));
}

#[gpui_kit::test]
async fn a_sign_in_that_waits_offers_its_page_again(cx: &mut TestAppContext) {
    let store = ready_store(cx);
    let open = open_with(cx, store);
    open.view.update(cx, |v, cx| {
        v.step = Step::Scan;
        cx.notify();
    });
    let waiting = |logging_in: bool| {
        json!([{
            "id": "acc-claude", "label": "Claude", "kind": "subscription", "provider": "claude",
            "isDefault": true, "installed": true, "loggedIn": false, "identity": null,
            "loggingIn": logging_in, "limitedUntil": null, "usage": null, "createdAt": 0
        }])
    };
    open.store.update(cx, |s, cx| {
        s.accounts = serde_json::from_value(waiting(true)).expect("an account");
        cx.notify();
    });
    open.view.update(cx, |v, cx| {
        v.links.insert("claude", "https://example.test/login".to_string());
        cx.notify();
    });
    assert!(
        shows(cx, open.window, "signin-link-claude"),
        "the page is offered while the sign-in waits"
    );
    open.store.update(cx, |s, cx| {
        s.accounts = serde_json::from_value(waiting(false)).expect("an account");
        cx.notify();
    });
    assert!(!shows(cx, open.window, "signin-link-claude"), "not once nothing waits");
}

#[test]
fn a_failed_install_says_the_engines_reason() {
    let reason = "Couldn't install Claude Code: npm is missing.".to_string();
    assert_eq!(
        install_failed(Some(reason), "Claude Code"),
        "Couldn't install Claude Code: npm is missing."
    );
    assert_eq!(
        install_failed(None, "Claude Code"),
        t!("providers.installFailed", name = "Claude Code").into_owned()
    );
}

/// "I don't subscribe to anything" → "Use an API key" asks the app for the providers' settings.
#[gpui_kit::test]
async fn an_api_key_leads_to_the_providers_settings(cx: &mut TestAppContext) {
    let store = ready_store(cx);
    let open = open_with(cx, store);
    let asked: Rc<RefCell<Vec<Route>>> = Default::default();
    let sink = asked.clone();
    cx.update(|cx| {
        cx.subscribe(&open.view, move |_, event: &OnboardingEvent, _| {
            if let OnboardingEvent::Navigate(route) = event {
                sink.borrow_mut().push(route.clone())
            }
        })
        .detach();
    });
    open.view.update(cx, |v, cx| {
        v.step = Step::Scan;
        v.cli_read = true;
        cx.notify();
    });
    assert!(shows(cx, open.window, "scan-api-key"));
    cx.update_window(open.window.into(), |_, window, cx| window.click("scan-api-key", cx))
        .expect("the test window is open");
    assert_eq!(
        asked.borrow().as_slice(),
        [Route::Settings {
            section: Section::Providers,
            provider: None,
            skill: None,
        }]
    );
}

/// The agent's face travels to the step's slot and rests on it (Trust: small, over the question).
#[gpui_kit::test]
async fn the_face_travels_to_the_steps_slot(cx: &mut TestAppContext) {
    let store = ready_store(cx);
    let open = open_with(cx, store);
    open.view.update(cx, |v, cx| {
        v.template = Some(TEMPLATES[1]);
        v.arrive(Step::Trust, cx);
    });
    // Each drawn frame moves it at most a tenth of a second's way (a late frame doesn't jump it).
    for _ in 0..30 {
        frame(cx, open.window, |_| ());
    }
    let at = open.view.read_with(cx, |v, _| v.traveller.at);
    let anchor = open
        .view
        .read_with(cx, |v, _| v.traveller.anchors.borrow().get(&Step::Trust).copied())
        .expect("Trust's slot was laid out");
    let (x, y, side) = at.expect("the face is shown");
    assert!(f32::from((x - anchor.center().x).abs()) < 1. && f32::from((y - anchor.center().y).abs()) < 1.);
    assert_eq!(side, super::face_trust(), "the face settled on Trust's slot");
}
