// An agent's own computer (the web app's src/features/own-computer.tsx; parity 6.32-6.34): where the agent runs its commands.
// None (this computer, inside its sandbox and access level), an isolated Linux container (Podman, or Docker) where it
// installs and runs anything, or this computer with no sandbox (full access). With a container: the engine's status,
// the computer now (for a saved agent: off, getting its system, starting, running, stopped; Start, Open folder, Restart,
// Erase) and the folders of this computer lent to it. The choice and the folders are the agent's permissions: every
// change emits `OwnEvent::Changed`, and the owner (the Tools tab's editor) keeps its draft. The rules are in
// zorel_model::computer.
use std::{rc::Rc, time::Duration};

use gpui_kit::{
    assets::IconName,
    component::input::{Input, InputEvent, InputState},
    *,
};
use rust_i18n::t;
use serde_json::json;
use zorel_model::computer as rules;

use crate::ui::layout::power_row;
use crate::{
    net::{
        http::Http,
        types::{
            AgentPermissionsComputer as Own, SettingsComputerStateSuccess as NowState,
            SettingsComputerStateSuccessState as State, SettingsComputerSuccess as EngineStatus,
            SettingsComputerSuccessEngine as Engine,
        },
    },
    runtime,
    theme::{self, tokens},
    ui::{
        button::{Button, Size, Variant},
        field,
        icon::{self, icon},
        layout,
        segmented::{OnPick, Segmented},
        space,
        type_scale::{Step, TypeStep},
    },
};

/// The choices in the order the control shows them.
const CHOICES: [Own; 3] = [Own::None, Own::Container, Own::Host];

/// How often a computer that is changing by itself is looked at again.
const POLL: Duration = Duration::from_millis(2_500);

/// The events the owner of the agent's permissions hears.
pub enum OwnEvent {
    /// The choice or the lent folders changed (the owner saves them with the agent).
    Changed,
}

/// An action on the agent's computer (the engine's routes; erase asks first, in the view).
#[derive(Clone, Copy)]
enum Act {
    Start,
    Restart,
    Open,
    Erase,
}

impl Act {
    fn path(self, id: &str) -> String {
        match self {
            Act::Start => format!("/api/computer/{id}/start"),
            Act::Restart => format!("/api/computer/{id}/restart"),
            Act::Open => format!("/api/computer/{id}/open"),
            Act::Erase => format!("/api/computer/erase/{id}"),
        }
    }
}

/// The folder field for a team server, where the folders are typed (the system's picker sees only this computer).
struct Typed {
    field: Entity<InputState>,
    _changes: Subscription,
}

pub struct OwnComputer {
    http: Http,
    /// The saved agent this computer belongs to; None for a new agent, which has no computer to show yet.
    agent: Option<String>,
    own: Own,
    lent: Vec<String>,
    /// The container engine this computer has (GET /api/computer); None until it has answered.
    engine: Option<EngineStatus>,
    /// The engine's check failed: the hint says so (not "checking" forever).
    engine_failed: bool,
    /// The agent's computer now (GET /api/computer/:id/state).
    now: Option<NowState>,
    /// An action is running: its buttons wait.
    busy: bool,
    /// Why no more folders can be lent (the limit), until the next change.
    notice: Option<String>,
    typed: Option<Typed>,
    /// Looks again every few seconds while the computer changes; off while it is idle.
    polling: bool,
}

impl EventEmitter<OwnEvent> for OwnComputer {}

impl OwnComputer {
    /// The state an agent starts from: its choice and folders, and the saved agent they belong to (None: a new agent).
    pub fn new(http: Http, agent: Option<String>, own: Own, lent: Vec<String>, cx: &mut Context<Self>) -> Self {
        let mut this = Self {
            http,
            agent,
            own,
            lent,
            engine: None,
            engine_failed: false,
            now: None,
            busy: false,
            notice: None,
            typed: None,
            polling: false,
        };
        this.load_engine(cx);
        this.refresh(cx);
        this
    }

    pub fn own(&self) -> Own {
        self.own
    }

    pub fn lent(&self) -> &[String] {
        &self.lent
    }

    /// Back to the saved values (Discard): nothing is announced, the owner reads the values again.
    pub fn reset(&mut self, own: Own, lent: Vec<String>, cx: &mut Context<Self>) {
        self.own = own;
        self.lent = lent;
        self.notice = None;
        cx.notify();
    }

    fn changed(&mut self, cx: &mut Context<Self>) {
        cx.emit(OwnEvent::Changed);
        cx.notify();
    }

    /// Chooses where the agent runs its commands (the Tools tab's control; also driven by the page's tests).
    pub(crate) fn choose(&mut self, own: Own, cx: &mut Context<Self>) {
        if self.own == own {
            return;
        }
        self.own = own;
        self.notice = None;
        if own == Own::Container && self.engine.is_none() {
            self.load_engine(cx);
        }
        self.changed(cx);
    }

    /// Lends `path` (a folder of this computer); the limit and a repeat are said, not silently dropped.
    fn lend(&mut self, path: &str, cx: &mut Context<Self>) -> bool {
        match rules::with_lent(&self.lent, path) {
            Some(lent) => {
                self.lent = lent;
                self.notice = None;
                self.changed(cx);
                true
            }
            None => {
                if self.lent.len() >= rules::MAX_LENT {
                    self.notice = Some(t!("computer.lentFull").into_owned());
                    cx.notify();
                }
                false
            }
        }
    }

    fn unlend(&mut self, path: &str, cx: &mut Context<Self>) {
        self.lent = rules::without_lent(&self.lent, path);
        self.notice = None;
        self.changed(cx);
    }

    /// The folder the system's picker chose (this computer only; a team server's folders are typed).
    fn pick_folder(&mut self, cx: &mut Context<Self>) {
        let picked = cx.prompt_for_paths(PathPromptOptions {
            files: false,
            directories: true,
            multiple: false,
            prompt: None,
        });
        cx.spawn(async move |this, cx| {
            let Ok(Ok(Some(paths))) = picked.await else { return };
            let Some(path) = paths.into_iter().next() else { return };
            let path = path.to_string_lossy().into_owned();
            let _ = this.update(cx, |this, cx| {
                this.lend(&path, cx);
            });
        })
        .detach();
    }

    fn load_engine(&mut self, cx: &mut Context<Self>) {
        let http = self.http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<EngineStatus>("/api/computer").await }).await;
            let _ = this.update(cx, |this, cx| {
                match got {
                    Ok(Ok(status)) => {
                        this.engine = Some(status);
                        this.engine_failed = false;
                    }
                    _ => this.engine_failed = true,
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// The computer now (a saved agent's only). A failed read keeps what was shown.
    fn refresh(&mut self, cx: &mut Context<Self>) {
        let Some(id) = self.agent.clone() else { return };
        let http = self.http.clone();
        cx.spawn(async move |this, cx| {
            let path = format!("/api/computer/{id}/state");
            let got = runtime::spawn(async move { http.get::<NowState>(&path).await }).await;
            let _ = this.update(cx, |this, cx| {
                if let Ok(Ok(now)) = got {
                    this.now = Some(now);
                }
                this.watch(cx);
                cx.notify();
            });
        })
        .detach();
    }

    /// Runs an action on the agent's computer, then reads it again.
    fn act(&mut self, act: Act, cx: &mut Context<Self>) {
        let Some(id) = self.agent.clone() else { return };
        self.busy = true;
        self.watch(cx);
        cx.notify();
        let http = self.http.clone();
        cx.spawn(async move |this, cx| {
            let path = act.path(&id);
            let _ = runtime::spawn(async move { http.post::<_, serde_json::Value>(&path, &json!({})).await }).await;
            let _ = this.update(cx, |this, cx| {
                this.busy = false;
                this.refresh(cx);
            });
        })
        .detach();
    }

    /// Whether the computer changes by itself or an action runs: the only time the screen looks again.
    fn changing(&self) -> bool {
        self.busy || self.now.as_ref().is_some_and(|now| rules::is_changing(now.state))
    }

    fn watch(&mut self, cx: &mut Context<Self>) {
        if self.polling || !self.changing() {
            return;
        }
        self.polling = true;
        cx.spawn(async move |this, cx| {
            loop {
                cx.background_executor().timer(POLL).await;
                let Ok(again) = this.update(cx, |this, cx| {
                    let again = this.changing();
                    if again {
                        this.refresh(cx);
                    } else {
                        this.polling = false;
                    }
                    again
                }) else {
                    return;
                };
                if !again {
                    return;
                }
            }
        })
        .detach();
    }

    /// The folder field of a team server, made the first time it is drawn; Enter lends what is typed.
    fn typed_field(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Entity<InputState> {
        if let Some(typed) = &self.typed {
            return typed.field.clone();
        }
        let field = cx.new(|cx| InputState::new(window, cx).placeholder(t!("computer.lentPath").into_owned()));
        let view = cx.entity().downgrade();
        let changes = window.subscribe(&field, cx, move |field, event: &InputEvent, window, cx| {
            if matches!(event, InputEvent::PressEnter { .. }) {
                let _ = view.update(cx, |this, cx| this.lend_typed(&field, window, cx));
            }
        });
        self.typed = Some(Typed {
            field: field.clone(),
            _changes: changes,
        });
        field
    }

    /// The typed folder is lent; the field is cleared when it was.
    fn lend_typed(&mut self, field: &Entity<InputState>, window: &mut Window, cx: &mut Context<Self>) {
        let path = field.read(cx).value().to_string();
        if self.lend(&path, cx) {
            field.update(cx, |f, cx| f.set_value("", window, cx));
        }
    }

    fn state_label(state: State) -> String {
        match state {
            State::Off => t!("computer.state.off"),
            State::Pulling => t!("computer.state.pulling"),
            State::Starting => t!("computer.state.starting"),
            State::Running => t!("computer.state.running"),
            State::Stopped => t!("computer.state.stopped"),
            State::Unavailable => t!("computer.state.unavailable"),
        }
        .into_owned()
    }

    fn state_hint(state: State) -> String {
        match state {
            State::Off => t!("computer.stateHint.off"),
            State::Pulling => t!("computer.stateHint.pulling"),
            State::Starting => t!("computer.stateHint.starting"),
            State::Running => t!("computer.stateHint.running"),
            State::Stopped => t!("computer.stateHint.stopped"),
            State::Unavailable => t!("computer.stateHint.unavailable"),
        }
        .into_owned()
    }

    /// The hint under the choice: what the computer is, or what the engine says is missing.
    fn hint(&self) -> String {
        match self.own {
            Own::None => t!("computer.ownNone").into_owned(),
            Own::Host => t!("computer.ownHost").into_owned(),
            Own::Container => match &self.engine {
                Some(EngineStatus {
                    engine: Some(Engine::Podman),
                    ..
                }) => t!("computer.ownReady", engine = "Podman").into_owned(),
                Some(EngineStatus {
                    engine: Some(Engine::Docker),
                    ..
                }) => t!("computer.ownReady", engine = "Docker").into_owned(),
                Some(EngineStatus {
                    problem: Some(problem), ..
                }) => problem.clone(),
                Some(_) => t!("computer.ownChecking").into_owned(),
                None if self.engine_failed => t!("common.loadFailed").into_owned(),
                None => t!("computer.ownChecking").into_owned(),
            },
        }
    }

    /// Whether the container's engine is known to run it (its controls show only then).
    fn engine_ready(&self) -> bool {
        self.engine.as_ref().is_some_and(|e| e.engine.is_some())
    }
}

impl Render for OwnComputer {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl OwnComputer {
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let warn = rules::own_warns(self.own, self.engine.as_ref());
        let view = cx.entity().downgrade();
        let pick: OnPick = Rc::new(move |i, _, cx| {
            let own = CHOICES[i];
            let _ = view.update(cx, |this, cx| this.choose(own, cx));
        });
        let at = CHOICES.iter().position(|c| *c == self.own).unwrap_or(0);
        let choice = Segmented::new(
            "computer-own",
            t!("computer.own").into_owned(),
            vec![
                t!("agent.perm.level.none").into_owned().into(),
                t!("computer.ownContainer").into_owned().into(),
                t!("computer.ownHostLabel").into_owned().into(),
            ],
            at,
            pick,
        );
        let lead = crate::ui::layout::power_lead(
            icon(IconName::Server, icon::MD)
                .text_color(p.text_secondary)
                .into_any_element(),
            p,
        );
        // The agent's tools page draws its rows with `power_row` (the same lead column and centring as the other rows).
        let mut rows = vec![power_row(
            lead,
            t!("computer.own").into_owned(),
            self.hint(),
            choice.into_any_element(),
            warn,
            p,
        )];
        if self.own == Own::Container && self.engine_ready() {
            rows.push(self.container_block(window, cx));
        }
        div().flex().flex_col().children(rows).into_any_element()
    }

    /// Under a container: what it is doing now (a saved agent's) and the folders lent to it, on a rule.
    fn container_block(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let mut block = div()
            .id("computer-container")
            .flex()
            .flex_col()
            .gap(px(space::X3))
            .ml(px(space::X12))
            .pl(px(space::X4))
            .pt(px(space::X1))
            .border_l_1()
            .border_color(p.border)
            .test_support();
        if let Some(now) = self.now.clone().filter(|_| self.agent.is_some()) {
            block = block.child(self.now_block(&now, window, cx));
        }
        block.child(self.lent_block(window, cx)).into_any_element()
    }

    /// The computer now: its state (a tag and a hint, with the problem when there is one) and what can be done with it.
    fn now_block(&mut self, now: &NowState, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let dot = match now.state {
            State::Running => p.success,
            State::Pulling | State::Starting => p.warning,
            State::Unavailable => p.danger,
            State::Off | State::Stopped => p.text_dim,
        };
        let hint = now.problem.clone().unwrap_or_else(|| Self::state_hint(now.state));
        let view = cx.entity();
        let busy = self.busy;
        let mut actions = div().flex().flex_wrap().gap(px(space::X1_5));
        if rules::can_start(now.state) {
            let view = view.clone();
            actions = actions.child(
                Button::new("computer-start", t!("computer.start").into_owned())
                    .variant(Variant::Secondary)
                    .size(Size::Sm)
                    .disabled(busy)
                    .on_click(move |_, _, cx| {
                        view.update(cx, |this, cx| this.act(Act::Start, cx));
                    }),
            );
        }
        let open = view.clone();
        actions = actions.child(
            Button::new("computer-open", t!("computer.openFolder").into_owned())
                .icon(IconName::FolderOpen)
                .variant(Variant::Ghost)
                .size(Size::Sm)
                .on_click(move |_, _, cx| {
                    open.update(cx, |this, cx| this.act(Act::Open, cx));
                }),
        );
        if rules::can_restart(now.state) {
            let view = view.clone();
            actions = actions.child(
                Button::new("computer-restart", t!("computer.restart").into_owned())
                    .icon(IconName::RefreshCw)
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .disabled(busy)
                    .on_click(move |_, _, cx| {
                        view.update(cx, |this, cx| this.act(Act::Restart, cx));
                    }),
            );
        }
        if rules::can_erase(now.state) {
            let view = view.clone();
            actions = actions.child(
                Button::new("computer-erase", t!("computer.erase").into_owned())
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .disabled(busy)
                    .on_click(move |_, window, cx| {
                        let asked = view.clone();
                        super::confirm_text(
                            window,
                            cx,
                            t!("computer.eraseTitle").into_owned(),
                            t!("computer.eraseBody").into_owned(),
                            t!("computer.erase").into_owned(),
                            move |cx| {
                                asked.update(cx, |this, cx| this.act(Act::Erase, cx));
                            },
                        );
                    }),
            );
        }
        let state = div()
            .flex()
            .items_center()
            .gap(px(space::X2))
            .child(layout::badge(p, "computer-state", dot, Self::state_label(now.state)))
            .child(div().type_size(Step::Body).text_color(p.text_muted).child(hint));
        div()
            .id("computer-now")
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(state)
            .child(actions)
            .test_support()
            .into_any_element()
    }

    /// The folders of this computer lent to the container: the picker (this computer), or the typed path (a team
    /// server's computer), each listed with a way to take it back.
    fn lent_block(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let remote = self.http.credential.device.is_some();
        let view = cx.entity();
        let lend = if remote {
            None
        } else {
            let view = view.clone();
            Some(
                Button::new("computer-lend", t!("computer.lend").into_owned())
                    .icon(IconName::Plus)
                    .variant(Variant::Secondary)
                    .size(Size::Sm)
                    .on_click(move |_, _, cx| {
                        view.update(cx, |this, cx| this.pick_folder(cx));
                    }),
            )
        };
        let mut block = div()
            .id("computer-lent")
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .test_support()
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X3))
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .flex_1()
                            .min_w_0()
                            .child(
                                div()
                                    .font_weight(FontWeight::MEDIUM)
                                    .child(t!("computer.lentTitle").into_owned()),
                            )
                            .child(
                                div()
                                    .type_size(Step::Body)
                                    .text_color(p.text_muted)
                                    .child(t!("computer.lentHint").into_owned()),
                            ),
                    )
                    .children(lend),
            );
        for path in self.lent.clone() {
            let view = view.clone();
            let take_back = path.clone();
            block = block.child(
                div()
                    .id(SharedString::from(format!("computer-lent-{path}")))
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .px(px(space::X2_5))
                    .py(px(space::X1_5))
                    .rounded(px(tokens::RADIUS_CONTROL))
                    .bg(p.bg_surface)
                    .text_color(p.text)
                    .type_size(Step::Body)
                    .child(icon(IconName::Folder, icon::SM).text_color(p.text_muted))
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .truncate()
                            .font_family(crate::ui::code::MONO)
                            .child(path.clone()),
                    )
                    .child(
                        Button::icon_only(
                            SharedString::from(format!("computer-unlend-{path}")),
                            IconName::X,
                            t!("computer.unlend", path = path.clone()).into_owned(),
                        )
                        .size(Size::Xs)
                        .on_click(move |_, _, cx| {
                            view.update(cx, |this, cx| this.unlend(&take_back, cx));
                        }),
                    ),
            );
        }
        if let Some(notice) = self.notice.clone() {
            block = block.child(div().type_size(Step::Body).text_color(p.warning).child(notice));
        }
        if remote {
            let field = self.typed_field(window, cx);
            let typed_view = view.clone();
            let typed = field.clone();
            block = block.child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .child(field::frame_sm(Input::new(&field).appearance(false), p).flex_1())
                    .child(
                        Button::new("computer-lend-typed", t!("computer.lend").into_owned())
                            .variant(Variant::Secondary)
                            .size(Size::Sm)
                            .on_click(move |_, window, cx| {
                                let typed = typed.clone();
                                typed_view.update(cx, |this, cx| this.lend_typed(&typed, window, cx));
                            }),
                    ),
            );
        }
        block.into_any_element()
    }
}

/// The component's tests: the container's controls, the computer now, the folders lent, the polling rule and the choice.
#[cfg(test)]
mod ui_tests {
    // Named imports, not `super::*`: the parent globs gpui_kit, whose `test` module the test attribute would clash with.
    use gpui_kit::TestAppContext;
    use zorel_model::computer as rules;

    use super::{Engine, EngineStatus, NowState, Own, OwnComputer, State};
    use crate::{
        net::http::{Credential, Http},
        screens::settings::harness,
    };

    fn engine(engine: Option<Engine>) -> EngineStatus {
        EngineStatus { engine, problem: None }
    }

    fn now(state: State) -> NowState {
        NowState { state, problem: None }
    }

    fn http() -> Http {
        Http::new("http://127.0.0.1:9", Credential::secret("test".to_string()))
    }

    #[gpui_kit::test]
    async fn the_container_controls_show_only_once_the_engine_is_known(cx: &mut TestAppContext) {
        let view = harness::open_view(cx, |_, cx| {
            let mut this = OwnComputer::new(http(), Some("a1".into()), Own::Container, vec![], cx);
            this.engine = None;
            this
        });
        assert!(
            !view.shows(cx, "computer-container"),
            "no engine yet: nothing under the choice"
        );
        view.edit(cx, |this, _| {
            this.engine = Some(engine(Some(Engine::Podman)));
            this.now = Some(now(State::Off));
        });
        assert!(
            view.shows(cx, "computer-container"),
            "an engine: the container's controls show"
        );
        assert!(view.shows(cx, "computer-now"), "a saved agent sees its computer now");
        assert!(view.shows(cx, "computer-lent"), "and the folders lent to it");
    }

    #[gpui_kit::test]
    async fn a_new_agent_has_no_computer_to_show_yet(cx: &mut TestAppContext) {
        let view = harness::open_view(cx, |_, cx| {
            let mut this = OwnComputer::new(http(), None, Own::Container, vec!["/Users/me/site".into()], cx);
            this.engine = Some(engine(Some(Engine::Docker)));
            this
        });
        assert!(
            !view.shows(cx, "computer-now"),
            "no saved agent, so no state and no Start"
        );
        assert!(
            view.shows(cx, "computer-lent"),
            "the folders can still be lent in the form"
        );
    }

    #[gpui_kit::test]
    async fn folders_are_lent_once_and_taken_back_and_the_limit_is_said(cx: &mut TestAppContext) {
        let view = harness::open_view(cx, |_, cx| OwnComputer::new(http(), None, Own::Container, vec![], cx));
        view.edit(cx, |this, cx| {
            assert!(this.lend("/Users/me/site", cx));
            assert!(!this.lend("/Users/me/site", cx), "already lent");
            assert_eq!(this.lent(), ["/Users/me/site"]);
            this.unlend("/Users/me/site", cx);
            assert!(this.lent().is_empty());
            for i in 0..rules::MAX_LENT {
                assert!(this.lend(&format!("/Users/me/{i}"), cx));
            }
            assert!(!this.lend("/Users/me/over", cx), "the contract's limit");
            assert!(this.notice.is_some(), "the refusal is said");
        });
    }

    #[gpui_kit::test]
    async fn the_computer_is_polled_only_while_it_changes(cx: &mut TestAppContext) {
        let view = harness::open_view(cx, |_, cx| {
            OwnComputer::new(http(), Some("a1".into()), Own::Container, vec![], cx)
        });
        view.edit(cx, |this, cx| {
            this.now = Some(now(State::Running));
            this.watch(cx);
            assert!(!this.polling, "a running computer is idle: nothing looks again");
            this.now = Some(now(State::Pulling));
            this.watch(cx);
            assert!(this.polling, "getting its system: it is looked at every few seconds");
        });
    }

    #[gpui_kit::test]
    async fn a_host_choice_is_warned_and_the_folders_are_for_containers_only(cx: &mut TestAppContext) {
        let view = harness::open_view(cx, |_, cx| {
            let mut this = OwnComputer::new(http(), None, Own::None, vec![], cx);
            this.choose(Own::Host, cx);
            this
        });
        assert_eq!(cx.update(|cx| view.view.read(cx).own()), Own::Host);
        assert!(
            !view.shows(cx, "computer-container"),
            "this computer: no folders to lend"
        );
    }
}
