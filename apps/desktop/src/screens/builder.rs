// Build with AI: the direct chat with Zorel, the built-in teammate (it persists: each visit opens the same one), on the
// best model at hand while the person hasn't picked Zorel's (Claude Code's Sonnet, else a Codex model, else any
// subscription, else any). It lives as a chat in Builder mode (screens/chat.rs), proposals previewed on the side. Above it: where the new agents live (every project, or one: picking
// one starts the conversation over in it) and "Build it myself" (the blank form). No model, or the engine failing, says so
// with two ways out: Open Providers and Try again. When the Builder makes exactly one agent here, its page opens (as the
// web's, unless this is the first run: the app's own ready screen takes that).
use std::rc::Rc;

use gpui_kit::{assets::IconName, *};
use rust_i18n::t;
use serde_json::json;

use crate::{
    net::types::{Chat, ModelInfo},
    route::Route,
    runtime,
    screens::chat::{ChatEvent, ChatScreen},
    screens::settings::Section,
    state::store::Store,
    theme,
    ui::{
        button::{Button, Size, Variant},
        face::AgentFace,
        select::{self, Select, SelectOption},
        space,
    },
};

/// The model the Builder starts on: Claude Code's Sonnet when it's there, else a Codex model, else the first
/// subscription model ready, else any ready one.
pub fn builder_model(models: &[ModelInfo]) -> Option<String> {
    let ready: Vec<&ModelInfo> = models.iter().filter(|m| m.available && !m.id.ends_with('…')).collect();
    for preferred in ["claude-cli/sonnet", "codex-cli/"] {
        let hit = ready.iter().find(|m| {
            if preferred.ends_with('/') {
                m.id.starts_with(preferred)
            } else {
                m.id == preferred
            }
        });
        if let Some(m) = hit {
            return Some(m.id.clone());
        }
    }
    ready
        .iter()
        .find(|m| matches!(m.kind, crate::net::types::ModelInfoKind::Subscription))
        .or(ready.first())
        .map(|m| m.id.clone())
}

enum State {
    Starting,
    NoModel,
    Failed,
    Ready(Entity<ChatScreen>),
}

pub struct Builder {
    store: Entity<Store>,
    project_id: Option<String>,
    state: State,
    /// When this visit started (the server's clock): what Zorel makes from then on is this visit's.
    started: f64,
    /// The agents this conversation had made when last looked at (a new one is noticed against it).
    made: Vec<String>,
    _subs: Vec<Subscription>,
}

impl EventEmitter<ChatEvent> for Builder {}

impl Builder {
    pub fn new(store: Entity<Store>, project_id: Option<String>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let subs = vec![cx.observe(&store, |this, _, cx| this.check_made(cx))];
        let mut this = Self {
            store,
            project_id,
            state: State::Starting,
            started: 0.,
            made: Vec::new(),
            _subs: subs,
        };
        this.start(window, cx);
        this
    }

    /// A Builder that starts with the given store and no conversation (tests: its failure states).
    #[cfg(test)]
    fn new_offline(store: Entity<Store>, project_id: Option<String>) -> Self {
        Self {
            store,
            project_id,
            state: State::NoModel,
            started: 0.,
            made: Vec::new(),
            _subs: Vec::new(),
        }
    }

    fn start(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.state = State::Starting;
        let store = self.store.read(cx);
        let Some(model) = builder_model(&store.models) else {
            self.state = State::NoModel;
            return;
        };
        let http = store.http.clone();
        let body = json!({ "projectId": self.project_id, "model": model });
        cx.spawn_in(window, async move |this, cx| {
            let made = runtime::spawn(async move { http.post::<_, Chat>("/api/agents/builder", &body).await }).await;
            let _ = this.update_in(cx, |this, window, cx| {
                this.state = match made {
                    Ok(Ok(chat)) => {
                        // Zorel's chat persists: what it makes counts from this visit (the newest agent so far).
                        let newest = this
                            .store
                            .read(cx)
                            .agents
                            .iter()
                            .map(|a| a.created_at)
                            .fold(0., f64::max);
                        this.started = chat.created_at.max(newest);
                        this.made = this.agents_made(cx);
                        this.store.update(cx, |s, cx| s.reload_chats(cx));
                        let store = this.store.clone();
                        let screen = cx.new(|cx| ChatScreen::new(chat.id, store, window, cx).builder());
                        // What the chat asks for (open a made agent's chat, go somewhere) goes up.
                        cx.subscribe(&screen, |_, _, event: &ChatEvent, cx| match event {
                            ChatEvent::Navigate(r) => cx.emit(ChatEvent::Navigate(r.clone())),
                            ChatEvent::ChatWith(id) => cx.emit(ChatEvent::ChatWith(id.clone())),
                        })
                        .detach();
                        State::Ready(screen)
                    }
                    _ => State::Failed,
                };
                cx.notify();
            });
        })
        .detach();
    }

    /// The agents made in this conversation so far (teammates created since it started).
    fn agents_made(&self, cx: &App) -> Vec<String> {
        self.store
            .read(cx)
            .agents
            .iter()
            .filter(|a| a.builtin.is_none() && a.archived_at.is_none() && a.created_at > self.started)
            .map(|a| a.id.clone())
            .collect()
    }

    /// When the store changes: one new agent made here opens its page (the first run has its own ready screen).
    fn check_made(&mut self, cx: &mut Context<Self>) {
        if !matches!(self.state, State::Ready(_)) || self.started == 0. {
            return;
        }
        let now = self.agents_made(cx);
        let new: Vec<String> = now.iter().filter(|id| !self.made.contains(id)).cloned().collect();
        self.made = now.clone();
        let first_run = crate::state::prefs::Prefs::get(cx).first_agent_pending;
        if let [only] = new.as_slice()
            && now.len() == 1
            && !first_run
        {
            cx.emit(ChatEvent::Navigate(Route::Agent { id: only.clone() }));
        }
    }

    /// The toolbar above the conversation: where the new agents live, and the blank form.
    fn toolbar(&self, cx: &mut Context<Self>, window: &mut Window) -> AnyElement {
        let p = theme::palette(window);
        let projects: Vec<(String, String)> = self
            .store
            .read(cx)
            .projects
            .iter()
            .map(|pr| (pr.id.clone(), pr.name.clone()))
            .collect();
        let mut options = vec![SelectOption {
            id: String::new(),
            label: t!("builder.everyProject").into_owned().into(),
            mark: select::Mark::None,
            ..Default::default()
        }];
        options.extend(projects.into_iter().map(|(id, name)| SelectOption {
            id,
            label: name.into(),
            mark: select::Mark::None,
            ..Default::default()
        }));
        let view = cx.entity().downgrade();
        let pick: select::OnPick = Rc::new(move |v, _, cx| {
            let project_id = (!v.is_empty()).then(|| v.to_string());
            let _ = view.update(cx, |_, cx| cx.emit(ChatEvent::Navigate(Route::Builder { project_id })));
        });
        let selected = self.project_id.clone().unwrap_or_default();
        let blank_project = self.project_id.clone();
        let view = cx.entity().downgrade();
        div()
            .flex()
            .items_center()
            .gap(px(space::X2))
            .px(px(space::X6))
            .py(px(space::X2))
            .border_b_1()
            .border_color(p.border)
            .child(
                Select::new(
                    "builder-project",
                    t!("home.project").into_owned(),
                    options,
                    selected,
                    pick,
                )
                .prefix(IconName::Folder),
            )
            .child(div().flex_1())
            .child(
                Button::new("builder-manual", t!("builder.manual").into_owned())
                    .icon(IconName::Pencil)
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .on_click(move |_, _, cx| {
                        let project_id = blank_project.clone();
                        let _ = view.update(cx, |_, cx| {
                            cx.emit(ChatEvent::Navigate(Route::NewAgent {
                                project_id,
                                team_id: None,
                            }))
                        });
                    }),
            )
            .into_any_element()
    }
}

impl Render for Builder {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl Builder {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let toolbar = self.toolbar(cx, window);
        let (title, hint) = match &self.state {
            State::Ready(screen) => {
                return div()
                    .size_full()
                    .flex()
                    .flex_col()
                    .child(toolbar)
                    .child(div().flex_1().min_h_0().child(screen.clone()))
                    .into_any_element();
            }
            State::Starting => {
                return div().size_full().flex().flex_col().child(toolbar).into_any_element();
            }
            State::NoModel => ("builder.noModelTitle", "builder.noModel"),
            State::Failed => ("builder.failedTitle", "builder.failed"),
        };
        let view = cx.entity().downgrade();
        div()
            .size_full()
            .flex()
            .flex_col()
            .child(toolbar)
            .child(
                div()
                    .flex_1()
                    .flex()
                    .flex_col()
                    .items_center()
                    .justify_center()
                    .gap(px(space::X2))
                    .child(
                        AgentFace::new("builder-offline", zorel_model::store::ZOREL_TONE)
                            .size(crate::ui::face::FACE_XL),
                    )
                    .child(div().font_weight(FontWeight::SEMIBOLD).child(t!(title).into_owned()))
                    .child(
                        div()
                            .max_w(px(380.))
                            .text_center()
                            .text_color(p.text_muted)
                            .child(t!(hint).into_owned()),
                    )
                    .child(
                        div()
                            .pt(px(space::X2))
                            .flex()
                            .gap(px(space::X2))
                            .child(
                                Button::new("builder-providers", t!("builder.openProviders").into_owned())
                                    .variant(Variant::Primary)
                                    .size(Size::Sm)
                                    .on_click({
                                        let view = view.clone();
                                        move |_, _, cx| {
                                            let _ = view.update(cx, |_, cx| {
                                                cx.emit(ChatEvent::Navigate(Route::Settings {
                                                    section: Section::Providers,
                                                    provider: None,
                                                    skill: None,
                                                }))
                                            });
                                        }
                                    }),
                            )
                            .child(
                                Button::new("builder-retry", t!("common.retry").into_owned())
                                    .variant(Variant::Secondary)
                                    .size(Size::Sm)
                                    .on_click(cx.listener(|this, _, window, cx| this.start(window, cx))),
                            ),
                    ),
            )
            .into_any_element()
    }
}

#[cfg(test)]
mod tests {
    // The built-in #[test]: `use super::*` brings gpui_kit's `test` macro in (the kit's guide warns of it).
    use super::builder_model;
    use crate::net::types::ModelInfo;
    use core::prelude::v1::test;

    fn model(id: &str, available: bool, kind: &str) -> ModelInfo {
        serde_json::from_value(serde_json::json!({
            "id": id, "provider": id.split('/').next().unwrap_or(""), "kind": kind, "available": available,
            "hint": "", "name": null, "note": null
        }))
        .expect("a model")
    }

    #[test]
    fn the_builder_prefers_sonnet_then_codex_then_any_subscription() {
        let models = [
            model("codex-cli/default", true, "subscription"),
            model("claude-cli/sonnet", true, "subscription"),
        ];
        assert_eq!(builder_model(&models).as_deref(), Some("claude-cli/sonnet"));
        let models = [
            model("openai/gpt-x", true, "api"),
            model("codex-cli/default", true, "subscription"),
        ];
        assert_eq!(builder_model(&models).as_deref(), Some("codex-cli/default"));
        assert_eq!(
            builder_model(&[model("claude-cli/sonnet", false, "subscription")]),
            None
        );
    }

    use std::cell::RefCell;
    use std::rc::Rc;

    use gpui_kit::{Entity, TestAppContext, WindowHandle, base::Root, test::TestWindowExt as _};

    use super::*;
    use crate::screens::agents::testing::{frame, host, store};

    fn window_has(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) -> bool {
        cx.update_window(window.into(), |_, window, _| window.try_find(id.to_string()).is_some())
            .unwrap()
    }

    /// Without a model the Builder can't start: it offers Open Providers and Try again, and keeps its toolbar.
    fn without_a_model_the_builder_says_so_and_offers_a_way_out(cx: &mut TestAppContext) {
        let store = store(cx, |s| s.loaded = true);
        let log: Rc<RefCell<Vec<String>>> = Rc::new(RefCell::new(Vec::new()));
        let sink = log.clone();
        let builder: Entity<Builder> = cx.update(|cx| {
            let builder = cx.new(|_| Builder::new_offline(store.clone(), None));
            cx.subscribe(&builder, move |_, event: &ChatEvent, _| {
                if let ChatEvent::Navigate(route) = event {
                    sink.borrow_mut().push(format!("{route:?}"));
                }
            })
            .detach();
            builder
        });
        let window = host(cx, |_, _| builder.clone());
        frame(cx, window);
        assert!(window_has(cx, window, "builder-providers"));
        assert!(window_has(cx, window, "builder-retry"));
        assert!(window_has(cx, window, "builder-manual"));
        cx.update_window(window.into(), |_, window, cx| window.click("builder-providers", cx))
            .unwrap();
        cx.run_until_parked();
        cx.update_window(window.into(), |_, window, cx| window.click("builder-manual", cx))
            .unwrap();
        cx.run_until_parked();
        assert_eq!(
            log.borrow().as_slice(),
            [
                format!(
                    "{:?}",
                    Route::Settings {
                        section: Section::Providers,
                        provider: None,
                        skill: None,
                    }
                ),
                format!(
                    "{:?}",
                    Route::NewAgent {
                        project_id: None,
                        team_id: None
                    }
                ),
            ]
        );
    }

    #[gpui_kit::test]
    async fn without_a_model_the_builder_offers_providers_and_a_retry(cx: &mut TestAppContext) {
        without_a_model_the_builder_says_so_and_offers_a_way_out(cx);
    }
}
