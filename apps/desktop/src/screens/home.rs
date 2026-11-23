// Home (spec 018/019, design spec phases 1–2, the web app's src/features/home.tsx): start something (the box, with where the
// chat lives and who answers inside its bar; the chat is created on send, then the screen moves to it), what waits on
// you (the first two, decided in place), who is working now and what the routines brought since the last brief. One
// column on the page width, everything on its left edge.
// - zorel_model::home::feed decides what shows under the box (skeletons, a failed brief, sections, or "Start here"),
//   as a pure function;
// - sections.rs draws each section and the badges;
// - scope.rs is the project / who-answers picker, its own view inside the composer's bar.
// - your_day.rs is Your day (the time zone, the day start, quiet hours), which Settings › General shows.
use zorel_model::home::{activity::Activity, feed};
#[cfg(test)]
pub(crate) mod harness;
mod scope;
mod sections;
pub mod your_day;

use std::{collections::HashMap, rc::Rc};

use gpui_kit::{base::input::TextareaState, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::json;

use self::{
    feed::{HomeFeed, Scope, Section, feed_in},
    scope::{HomeScope, ScopeEvent},
};
use crate::{
    format,
    net::types::{Chat, RoutinesTodaySuccess, Today},
    route::Route,
    runtime,
    screens::{
        composer::{Composer, Draft},
        model_picker::{ModelChoice, ModelPicker},
    },
    state::{
        crew::{self, CHAT_MEMBERS_MAX},
        store::{StatusChanged, Store},
    },
    theme::{
        self,
        tokens::{self, Palette},
    },
    ui::{
        long_list::LongList,
        orbit::Orbit,
        ring::ring,
        space,
        type_scale::{Step, TypeStep},
    },
};

/// The title strip's words for Home: "Início", or a project's new chat as the project's name with "Nova conversa"
/// beside it (its context line).
pub fn strip_words(project_name: Option<&str>) -> (String, Option<String>) {
    match project_name {
        None => (t!("nav.homeScreen").into_owned(), None),
        Some(name) => (name.to_string(), Some(t!("nav.newChat").into_owned())),
    }
}

/// Which feed Home shows: a project's new chat shows only that project, a new chat without one shows everything.
fn feed_scope(project: Option<&str>) -> Scope {
    match project {
        None => Scope::All,
        Some(_) => Scope::Project,
    }
}

/// The context ring under the box.
const RING_SIZE: f32 = 20.;
const RING_STROKE: f32 = 2.5;

/// The empty context ring at the far right of the controls: a new chat has used none of it.
fn context_ring(p: &Palette) -> Div {
    div()
        .flex_none()
        .child(ring(0., RING_SIZE, RING_STROKE, p.text_muted, p.control_active))
}

pub enum HomeEvent {
    Navigate(Route),
}

impl EventEmitter<HomeEvent> for Home {}

pub struct Home {
    store: Entity<Store>,
    /// Where the next chat lives and who answers (drawn inside the composer's bar).
    scope: Entity<HomeScope>,
    /// A model of the person's own; else the lead's.
    picked: Option<ModelChoice>,
    /// The chat a draft created when sending failed after it: the next try reuses it.
    draft_chat: Option<String>,
    composer: Entity<Composer>,
    /// The model the new chat runs on (at the right of the composer's bar).
    model: Entity<ModelPicker>,
    /// The backdrop behind the top: its own entity, so its motion draws it alone, never this screen (ui/orbit).
    orbit: Entity<Orbit>,
    today: Option<Today>,
    /// Today's last read failed (and none came before it): the brief says so, with Try again.
    today_failed: bool,
    /// An answer box per open question shown here.
    answers: HashMap<String, Entity<TextareaState>>,
    /// Working now's rows, as a long list (ui/long_list): only the rows in view are built.
    working: LongList,
    /// When the engine last heard that the person is here (see `ping_activity`).
    activity: Activity,
    _subscriptions: Vec<Subscription>,
}

/// Who a message starts its chat with: the scope's crew or single answer (`members`), then the agents it names with "@"
/// that are in reach and not there yet (`named`), capped at what a chat holds.
fn joining(scope: &HomeScope, store: &Store, text: &str) -> (Vec<String>, Vec<String>) {
    let members: Vec<String> = scope.members(store).iter().map(|a| a.id.clone()).collect();
    let callable = scope.callable(store);
    let pairs: Vec<(&str, &str)> = callable.iter().map(|a| (a.id.as_str(), a.name.as_str())).collect();
    let teams: Vec<(&str, &[String])> = crew::teams_in(&store.teams, scope.project_id())
        .into_iter()
        .map(|t| (t.name.as_str(), t.agent_ids.as_slice()))
        .collect();
    let mut named = crew::to_join(text, &members, &pairs, &teams);
    named.truncate(CHAT_MEMBERS_MAX.saturating_sub(members.len()));
    (members, named)
}

/// Why the box can't send yet: nobody is in the new chat and the message names nobody to answer. None when it can go.
fn nobody_reason(scope: &HomeScope, store: &Store, text: &str) -> Option<String> {
    let (members, named) = joining(scope, store, text);
    (members.is_empty() && named.is_empty()).then(|| t!("home.nobody").into_owned())
}

impl Home {
    pub fn new(store: Entity<Store>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let view = cx.entity().downgrade();
        let composer = cx.new(|cx| {
            let on_submit: crate::screens::composer::OnSubmit = Rc::new(move |draft, window, cx| {
                let _ = view.update(cx, |this, cx| this.submit(draft, window, cx));
            });
            Composer::new(t!("home.placeholder").into_owned(), true, on_submit, window, cx)
        });
        let scope = cx.new(|cx| HomeScope::new(store.clone(), cx));
        let subscriptions = vec![
            cx.observe(&store, |_, _, cx| cx.notify()),
            // Who is working comes and goes with statuses; a run that finishes may bring something for the brief.
            cx.subscribe(&store, |this, _, _: &StatusChanged, cx| this.refresh(cx)),
            // Another project or person answering: forget the model picked for the last one and the draft chat.
            // A project with nobody yet goes to its page, where agents are added.
            cx.subscribe(&scope, |this, scope, event: &ScopeEvent, cx| match event {
                ScopeEvent::Changed => {
                    this.picked = None;
                    this.draft_chat = None;
                    cx.notify();
                }
                ScopeEvent::AddAgents => {
                    if let Some(id) = scope.read(cx).project_id().map(str::to_string) {
                        cx.emit(HomeEvent::Navigate(Route::Project { id }));
                    }
                }
            }),
            // The person is here when the window gains focus (the engine learns their day from it).
            cx.observe_window_activation(window, |this, window, cx| {
                if window.is_window_active() {
                    this.ping_activity(cx);
                }
            }),
        ];
        let view = cx.entity().downgrade();
        let set_up_view = view.clone();
        // The person's pick is the new chat's model, a model or "Automatic" (the default).
        let on_change: crate::screens::model_picker::OnChange = Rc::new(move |choice, _, cx| {
            let _ = view.update(cx, |this, cx| {
                this.picked = Some(choice);
                cx.notify();
            });
        });
        let model = cx.new(|cx| {
            ModelPicker::new(store.clone(), false, on_change, window, cx)
                .with_automatic()
                .on_set_up(Rc::new(move |page, _, cx| {
                    let _ = set_up_view.update(cx, |_, cx| {
                        cx.emit(HomeEvent::Navigate(Route::Settings {
                            section: crate::screens::settings::Section::Providers,
                            provider: Some(page.to_string()),
                            skill: None,
                        }))
                    });
                }))
        });
        // Under the box (the prototype's controls row): project, who answers, the model, and at the far
        // right the context ring (empty: nothing has been said yet). Both pickers are views of their own.
        let (bar_scope, picker) = (scope.clone(), model.clone());
        // Nobody in the chat and nobody named: the box says so and Send waits.
        let (nobody_scope, nobody_store) = (scope.clone(), store.clone());
        composer.update(cx, |c, _| {
            let blocked: crate::screens::composer::Blocked =
                Rc::new(move |text: &str, cx: &App| nobody_reason(nobody_scope.read(cx), nobody_store.read(cx), text));
            c.set_blocked(blocked);
            c.set_tools(Rc::new(move |window, _| {
                let p = theme::palette(window);
                div()
                    .flex()
                    .flex_wrap()
                    .items_center()
                    .gap(px(space::X2))
                    .w_full()
                    .min_w_0()
                    .child(bar_scope.clone())
                    .child(picker.clone())
                    .child(div().flex_1())
                    .child(context_ring(p))
                    .into_any_element()
            }))
        });
        // @ calls the agents and teams of the chosen project (all of them join the new chat when named; the first
        // one answers).
        let (source_scope, sources_store) = (scope.downgrade(), store.clone());
        let sources: crate::screens::composer::Sources = Rc::new(move |trigger, cx| {
            use crate::screens::composer::Trigger;
            let project = source_scope
                .upgrade()
                .and_then(|s| s.read(cx).project_id().map(str::to_string));
            match trigger {
                Trigger::Mention => crate::screens::mentions::people(sources_store.read(cx), project.as_deref(), None),
                _ => Vec::new(),
            }
        });
        composer.update(cx, |c, _| c.set_sources(sources));
        composer.update(cx, |c, cx| c.focus(window, cx));
        let mut home = Self {
            store,
            scope,
            picked: None,
            draft_chat: None,
            composer,
            model,
            orbit: cx.new(Orbit::new),
            today: None,
            today_failed: false,
            answers: HashMap::new(),
            working: LongList::default(),
            activity: Activity::default(),
            _subscriptions: subscriptions,
        };
        home.refresh(cx);
        if window.is_window_active() {
            home.ping_activity(cx);
        }
        home
    }

    /// Tells the engine the person is here, at most every ten minutes (zorel_model::home::activity): the engine learns
    /// when their day starts from it, and starts the day's routines. Nothing pings unless the window is in focus.
    fn ping_activity(&mut self, cx: &mut Context<Self>) {
        let now = format::now_ms();
        if !self.activity.due(now) {
            return;
        }
        self.activity.sent(now);
        let http = self.store.read(cx).http.clone();
        runtime::spawn(async move {
            if let Err(e) = http.post::<_, serde_json::Value>("/api/activity", &json!({})).await {
                eprintln!("activity: {e}");
            }
        });
    }

    /// Start a chat with this agent: its project, it answers.
    pub fn choose(&mut self, agent_id: String, cx: &mut Context<Self>) {
        self.scope.update(cx, |s, cx| s.choose(agent_id, cx));
    }

    /// Puts the caret in the box (the first run lands here with its new agent chosen).
    pub fn focus_composer(&self, window: &mut Window, cx: &mut Context<Self>) {
        self.composer.update(cx, |c, cx| c.focus(window, cx));
    }

    /// The route's project: picking another one forgets who was chosen and the model.
    pub fn set_project(&mut self, project_id: Option<String>, cx: &mut Context<Self>) {
        self.scope.update(cx, |s, cx| s.set_project(project_id, cx));
    }

    /// Re-reads the brief (on arrival, as runs finish, and from Try again). A failure keeps what was shown; with
    /// nothing shown yet, the brief says it couldn't load.
    pub fn refresh(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let read = runtime::spawn(async move { http.get::<RoutinesTodaySuccess>("/api/today").await })
                .await
                .map_err(|e| e.to_string())
                .and_then(|r| r.map_err(|e| e.to_string()));
            let today = read.map(|t| t.0).inspect_err(|e| eprintln!("today: {e}")).ok();
            let _ = this.update(cx, |this, cx| {
                this.today_failed = today.is_none();
                if today.is_some() {
                    this.today = today;
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// Try again after a failed read: back to the skeleton, then read.
    fn retry_today(&mut self, cx: &mut Context<Self>) {
        self.today_failed = false;
        cx.notify();
        self.refresh(cx);
    }

    /// An idea from "Start here" goes into the box, ready to send or change.
    fn use_idea(&mut self, key: &str, window: &mut Window, cx: &mut Context<Self>) {
        let text = t!(key).into_owned();
        self.composer.update(cx, |c, cx| {
            c.set_text(text, window, cx);
            c.focus(window, cx);
        });
    }

    /// The lead's own model, account and level (none: nobody answers yet).
    fn lead_choice(&self, cx: &App) -> Option<ModelChoice> {
        let store = self.store.read(cx);
        self.scope.read(cx).members(store).first().map(|a| ModelChoice::of(a))
    }

    /// The new chat's model: the person's pick, else "Automatic" (each agent answers with its own model). The lead's model
    /// is the one it names, and the fallback when nobody is in it yet.
    fn choice(&self, cx: &App) -> ModelChoice {
        self.picked.clone().unwrap_or_else(|| ModelChoice {
            pinned: false,
            ..self.lead_choice(cx).unwrap_or_default()
        })
    }

    fn submit(&mut self, draft: Draft, window: &mut Window, cx: &mut Context<Self>) {
        let store = self.store.read(cx);
        let scope = self.scope.read(cx);
        let project_id = scope.project_id().map(str::to_string);
        let (members, named) = joining(scope, store, &draft.text);
        // The engine refuses a chat with no agent: the box keeps the text and says why (it also blocks Send).
        if members.is_empty() && named.is_empty() {
            let reason = t!("home.nobody").into_owned();
            self.composer
                .update(cx, |c, cx| c.restore(draft.text.clone(), reason, window, cx));
            return;
        }
        let mut choice = self.choice(cx);
        // Nobody yet: the first one named leads, and the chat takes its model.
        if members.is_empty()
            && let Some(first) = named.first().and_then(|id| store.agent(id))
        {
            choice.model = first.model.clone();
        }
        let agent_ids: Vec<String> = members.iter().chain(named.iter()).cloned().collect();
        let create = json!({
            "projectId": project_id,
            "model": choice.model,
            "accountId": choice.account_id,
            "effort": choice.effort,
            "agentIds": agent_ids,
        });
        let (http, rpc) = (store.http.clone(), store.rpc.clone());
        let existing = self.draft_chat.clone();
        let Draft { text, files } = draft;
        let sent_text = text.clone();
        let task = runtime::spawn(async move {
            let chat_id = match existing {
                Some(id) => {
                    if !named.is_empty() {
                        http.patch::<_, serde_json::Value>(
                            &format!("/api/chats/{id}"),
                            &json!({ "agentIds": agent_ids }),
                        )
                        .await
                        .map_err(|_| (Some(id.clone()), t!("chat.addFailed").into_owned()))?;
                    }
                    id
                }
                None => {
                    http.post::<_, Chat>("/api/chats", &create)
                        .await
                        .map_err(|_| (None, t!("chat.sendFailed").into_owned()))?
                        .id
                }
            };
            crate::net::send::deliver(&http, &rpc, &chat_id, &text, files)
                .await
                .map_err(|msg| (Some(chat_id.clone()), msg))?;
            Ok::<_, (Option<String>, String)>(chat_id)
        });
        cx.spawn_in(window, async move |this, cx| {
            let outcome = task
                .await
                .unwrap_or_else(|_| Err((None, t!("chat.sendFailed").into_owned())));
            let _ = this.update_in(cx, |this, window, cx| match outcome {
                Ok(chat_id) => {
                    this.draft_chat = None;
                    this.store.update(cx, |s, cx| s.reload_chats(cx));
                    cx.emit(HomeEvent::Navigate(Route::Chat { id: chat_id, at: None }));
                }
                Err((chat_id, message)) => {
                    this.draft_chat = chat_id.or(this.draft_chat.take());
                    this.composer
                        .update(cx, |c, cx| c.restore(sent_text, message, window, cx));
                }
            });
        })
        .detach();
    }

    fn go(&self, route: Route, cx: &mut Context<Self>) {
        cx.emit(HomeEvent::Navigate(route));
    }

    /// The project the box is set to (its new chat's project), for the title strip.
    pub fn project_id(&self, cx: &App) -> Option<String> {
        self.scope.read(cx).project_id().map(str::to_string)
    }

    /// The box's scope, observed by the root so the title strip redraws when the project changes.
    pub fn scope(&self) -> &Entity<HomeScope> {
        &self.scope
    }
}

impl Render for Home {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl Home {
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Stateful<Div> {
        crate::bind::rendered("home");
        let p = theme::palette(window);
        let now = format::now_ms();
        let part = match format::hour(now) {
            h if h < 12 => "home.morning",
            h if h < 18 => "home.afternoon",
            _ => "home.evening",
        };
        let name = crate::state::prefs::Prefs::get(cx).person_name.trim().to_string();
        let hello = if name.is_empty() {
            t!(part).into_owned()
        } else {
            t!("home.greetingNamed", greeting = t!(part), name = name).into_owned()
        };
        let greeting = format!("{hello} · {}", format::weekday_date(now, format::lang()));
        // A project's new chat drops the greeting, the date and the brief: only its own work shows.
        let scope = feed_scope(self.scope.read(cx).project_id());
        // The model picker shows the new chat's choice: the person's pick, else "Automatic".
        let choice = self.choice(cx);
        self.model.update(cx, |m, cx| m.set_value(choice, cx));
        let facts = self.facts(cx);
        let badges = self.badges(p, &facts);
        let decided = feed_in(scope, facts);
        // The starter card sits 22 under the controls row; sections keep their 40.
        let gap = if matches!(decided, HomeFeed::StartHere) {
            px(space::X5)
        } else {
            px(space::X10)
        };
        let blocks: Vec<Div> = match decided {
            HomeFeed::StartHere => vec![self.start_here(p, cx)],
            HomeFeed::Sections(shown) => shown
                .into_iter()
                .map(|(section, shown)| match section {
                    Section::NeedsYou => self.needs_you(p, shown, window, cx),
                    Section::Working => self.working_now(p, shown, window, cx),
                    Section::Brief => self.brief(p, shown, window, cx),
                })
                .collect(),
        };
        div()
            .id("home")
            .relative()
            .size_full()
            .overflow_y_scroll()
            // A quiet echo of the mark behind the top only (decoration, 60%).
            .child(
                div()
                    .absolute()
                    .top_0()
                    .left_0()
                    .right_0()
                    .h(px(384.))
                    .opacity(0.6)
                    .overflow_hidden()
                    .child(self.orbit.clone()),
            )
            .child(
                div()
                    .relative()
                    .flex()
                    .flex_col()
                    .items_center()
                    .px(px(space::X7))
                    .pt(px(space::X10))
                    .pb(px(space::X10))
                    .child(
                        div()
                            .w_full()
                            .max_w(px(tokens::HOME_COLUMN_W))
                            .flex()
                            .flex_col()
                            // The prototype's rhythm: 32 from the title to the box, 28 between sections.
                            .gap(px(space::X8))
                            .child(
                                // On the column's left edge, like everything under it: one axis for the screen. The
                                // badges sit on the title's line, at the right.
                                div()
                                    .flex()
                                    .items_end()
                                    .justify_between()
                                    .gap(px(space::X3))
                                    .child(
                                        div()
                                            .flex()
                                            .flex_col()
                                            .items_start()
                                            .gap(px(space::X1))
                                            .min_w_0()
                                            .when(scope == Scope::All, |d| {
                                                d.child(
                                                    div()
                                                        .type_step(Step::Body)
                                                        .text_color(p.text_muted)
                                                        .child(greeting),
                                                )
                                            })
                                            // --text-display (GPUI has no letter-spacing for its -0.03em).
                                            .child(div().type_step(Step::Display).child(t!("home.title").into_owned())),
                                    )
                                    .child(
                                        div()
                                            .flex()
                                            .flex_none()
                                            .items_center()
                                            .gap(px(space::X1_5))
                                            .children(badges),
                                    ),
                            )
                            .child(self.composer.clone()),
                    )
                    .child(
                        div()
                            .w_full()
                            .max_w(px(tokens::HOME_COLUMN_W))
                            .mt(gap)
                            .flex()
                            .flex_col()
                            .gap(px(space::X7))
                            .children(blocks),
                    ),
            )
    }
}

/// The backdrop moves on its own: its frames never draw Home again (AGENTS.md rule 6).
#[cfg(test)]
mod draws {
    use std::time::Duration;

    use gpui_kit::{AnyWindowHandle, AppContext as _, TestAppContext};

    use super::{Home, harness};
    use crate::bind::counts;

    #[gpui_kit::test]
    async fn the_backdrop_animates_without_drawing_home_again(cx: &mut TestAppContext) {
        harness::globals(cx);
        let store = harness::store(cx);
        let window: AnyWindowHandle = cx.update(|cx| {
            gpui_kit::open_window(harness::options(), cx, move |window, cx| {
                cx.new(|cx| Home::new(store, window, cx))
            })
            .expect("the window opens")
            .0
        });
        cx.update_window(window, |_, window, _| window.activate_window())
            .expect("the window is open");
        let frame = |cx: &mut TestAppContext| {
            cx.executor().advance_clock(Duration::from_millis(33));
            cx.run_until_parked();
            cx.update_window(window, |_, window, cx| window.draw(cx).clear(cx))
                .expect("the window is open");
        };
        // Home settles (its brief's read fails, the sections and springs finish).
        for _ in 0..60 {
            frame(cx);
        }
        assert!(counts::of("home") > 0, "Home drew while it settled");
        let (home, orbit) = (counts::of("home"), counts::of("orbit"));
        for _ in 0..60 {
            frame(cx);
        }
        let (home, orbit) = (counts::of("home") - home, counts::of("orbit") - orbit);
        eprintln!("HOME two seconds: home {home}, orbit {orbit}");
        assert!(orbit >= 20, "the backdrop moves: {orbit}");
        assert_eq!(home, 0, "Home does not draw for the backdrop's frames");
    }
}

#[cfg(test)]
mod project_scope {
    use rust_i18n::t;

    use super::{Scope, feed_scope, strip_words};

    #[test]
    fn a_project_new_chat_is_titled_by_its_project_and_home_otherwise() {
        assert_eq!(
            strip_words(Some("apotek")),
            ("apotek".to_string(), Some(t!("nav.newChat").into_owned()))
        );
        assert_eq!(strip_words(None), (t!("nav.homeScreen").into_owned(), None));
    }

    #[test]
    fn only_a_project_new_chat_has_the_project_scope() {
        assert_eq!(feed_scope(Some("p1")), Scope::Project);
        assert_eq!(feed_scope(None), Scope::All);
    }
}
