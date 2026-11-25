// The app (spec 019): one window on gpui-kit. Starts this computer's engine (development: the server in this
// checkout, run by bun), or attaches to a running one with `--engine <url> --token <secret>`. Once the engine is up,
// the Store loads what every screen reads; the sidebar and the main area follow a Route, as the web's.
use std::collections::BTreeSet;

use crate::bind::{self, Binding};
use crate::ui::button::{self as btn, Button, Variant};
use gpui_kit::assets::IconName;

use gpui_kit::{component as gpui_component, prelude::FluentBuilder, *};
use rust_i18n::t;
use zorel_reactive::Signal;

use crate::ui::{
    header::Header,
    orbit::Orbit,
    space,
    type_scale::{Step, TypeStep},
};
use crate::{
    i18n,
    net::types::{ChatStatus, Notice},
    route::{History, Route},
    screens::{
        agents::{Agents, AgentsEvent},
        builder::Builder,
        chat::{ChatEvent, ChatScreen},
        home::{Home, HomeEvent},
        inbox::{Inbox, InboxEvent},
        palette,
        sidebar::{Sidebar, SidebarEvent},
    },
    shell::{
        menus::{OpenPalette, ToggleSidebar},
        notify::{self, Moment, Notifier},
        updates::Turns,
    },
    state::{
        connection::{ConnectionState, EngineConnection, Target},
        store::{StatusChanged, Store},
    },
    theme,
};

pub(crate) struct Root {
    connection: Entity<EngineConnection>,
    store: Option<Entity<Store>>,
    route: Route,
    /// Where the person has been: title-bar Back and Forward (route.rs `History`).
    history: History,
    /// The engine was away (reconnecting or down): the next time it is up, the lists are read again (1.6).
    offline: bool,
    /// The open chat's screen (kept while its chat is open; a new chat builds a new one).
    chat: Option<(String, Entity<ChatScreen>)>,
    /// The open chat's header signals (see `ChatHeader`): the header reads them, not the chat.
    chat_header: Option<ChatHeader>,
    inbox: Option<Entity<Inbox>>,
    home: Option<Entity<Home>>,
    agents: Option<Entity<Agents>>,
    usage: Option<Entity<crate::screens::usage::Usage>>,
    routines: Option<Entity<crate::screens::routines::Routines>>,
    memory: Option<Entity<crate::screens::memory::MemoryScreen>>,
    tasks: Option<Entity<crate::screens::tasks::Tasks>>,
    agenda: Option<Entity<crate::screens::agenda::Agenda>>,
    onboarding: Option<Entity<crate::screens::onboarding::Onboarding>>,
    flow: Option<Entity<crate::screens::routines::flow::FlowEditor>>,
    trace: Option<Entity<crate::screens::routines::flow::RunTrace>>,
    /// The agent page open now (made per visit).
    agent_page: Option<Entity<crate::screens::agent_page::AgentPage>>,
    project: Option<Entity<crate::screens::project::ProjectPage>>,
    /// Settings, made on first visit and kept.
    settings: Option<Entity<crate::screens::settings::Settings>>,
    /// Build with AI: a fresh conversation with the Builder per visit.
    builder: Option<Entity<Builder>>,
    sidebar: Option<Entity<Sidebar>>,
    /// The splash's orbits and mark while the first data loads; dropped once the first screen is up.
    splash_orbit: Option<Entity<Orbit>>,
    splash_mark: Option<Entity<crate::ui::mark::Mark>>,
    notifier: Notifier,
    /// `--open <chat id>`: the chat to open once loaded (measurements, deep links).
    open_first: Option<String>,
    /// Keyboard actions (⌘K, ⌘B) dispatch from the focused element up: the root holds focus when nothing else does.
    focus: FocusHandle,
}

/// A screen the app keeps once made and refreshes on every visit (see `Root::mount_screen`).
pub(crate) trait Screen: Render + EventEmitter<<Self as Screen>::Event> + Sized + 'static {
    type Event: 'static;
    fn build(store: Entity<Store>, window: &mut Window, cx: &mut Context<Self>) -> Self;
    /// Where an event of the screen navigates.
    fn route(event: &Self::Event) -> &Route;
    /// Reads the screen's data again (it is being shown).
    fn refresh(&mut self, window: &mut Window, cx: &mut Context<Self>);
}

impl Root {
    fn new(connection: Entity<EngineConnection>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        cx.observe_in(&connection, window, |this, connection, window, cx| {
            if matches!(
                connection.read(cx).state,
                ConnectionState::Reconnecting | ConnectionState::Down(_)
            ) {
                this.offline = true;
            }
            let ready = matches!(connection.read(cx).state, ConnectionState::Ready);
            if ready && this.offline {
                // Whatever changed while the engine was away (projects, agents, routines…) is read again (1.6).
                this.offline = false;
                if let Some(store) = this.store.clone() {
                    store.update(cx, |s, cx| s.load(cx));
                }
            }
            if this.store.is_none() && ready {
                this.start(window, cx);
            }
            cx.notify();
        })
        .detach();
        // A connection already up (the window opened again, or a place shown again) sends no change: start now.
        cx.defer_in(window, |this, window, cx| {
            if this.store.is_none() && matches!(this.connection.read(cx).state, ConnectionState::Ready) {
                this.start(window, cx);
            }
        });
        let focus = cx.focus_handle();
        focus.focus(window, cx);
        let open_first = flag("--open");
        let route = open_first
            .clone()
            .map(|id| Route::Chat { id, at: None })
            .unwrap_or_default();
        Self {
            connection,
            store: None,
            route,
            history: History::default(),
            offline: false,
            chat: None,
            chat_header: None,
            inbox: None,
            home: None,
            agents: None,
            usage: None,
            routines: None,
            memory: None,
            tasks: None,
            agenda: None,
            onboarding: None,
            flow: None,
            trace: None,
            agent_page: None,
            project: None,
            settings: None,
            builder: None,
            sidebar: None,
            splash_orbit: None,
            splash_mark: None,
            notifier: Notifier::default(),
            open_first,
            focus,
        }
    }

    // The engine is up: the shared Store, Needs you, notifications.
    fn start(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let connection = self.connection.read(cx);
        let (Some(http), Some(rpc)) = (connection.http.clone(), connection.rpc.clone()) else {
            return;
        };
        let mut notices = rpc.stream::<Notice>("notices", None);
        let store = cx.new(|cx| Store::new(http, rpc, cx));
        cx.observe_in(&store, window, |this, store, window, cx| {
            if store.read(cx).loaded
                && let Some(id) = this.open_first.take()
            {
                this.navigate(Route::Chat { id, at: None }, window, cx);
            }
            cx.notify();
        })
        .detach();
        // Window-independent (plain subscribe, not subscribe_in): statuses and notices still arrive while the window is
        // closed, as Zorel keeps running. The local store's running turns are what the update waits for (shell/updates.rs).
        cx.subscribe(&store, |this, _, StatusChanged(status), cx| {
            this.notify_status(status, cx)
        })
        .detach();
        if self.connection.read(cx).origin.is_none() {
            let place = self.place_name(cx);
            cx.observe(&store, move |_, store, cx| {
                let running: BTreeSet<String> = store
                    .read(cx)
                    .working_chats()
                    .into_iter()
                    .map(|(status, _)| status.chat_id.clone())
                    .collect();
                Turns::sync_place(cx, &place, running);
            })
            .detach();
        }
        let inbox = cx.new(|cx| Inbox::new(store.clone(), cx));
        cx.subscribe_in(&inbox, window, |this, _, event: &InboxEvent, window, cx| match event {
            InboxEvent::OpenChat(id) => this.navigate(
                Route::Chat {
                    id: id.clone(),
                    at: None,
                },
                window,
                cx,
            ),
            InboxEvent::OpenRun { routine, run } => this.navigate(
                Route::RoutineRun {
                    id: routine.clone(),
                    run: run.clone(),
                },
                window,
                cx,
            ),
        })
        .detach();
        let home = cx.new(|cx| Home::new(store.clone(), window, cx));
        self.wire(&home, false, |HomeEvent::Navigate(r)| r, window, cx);
        // The strip follows the box's project: it redraws when the scope changes, not on every store change.
        let scope = home.read(cx).scope().clone();
        cx.observe(&scope, |_, _, cx| cx.notify()).detach();
        let sidebar = cx.new(|cx| Sidebar::new(store.clone(), cx));
        cx.subscribe_in(
            &sidebar,
            window,
            |this, _, event: &SidebarEvent, window, cx| match event {
                SidebarEvent::Navigate(route) => this.navigate(route.clone(), window, cx),
                SidebarEvent::Palette => this.open_palette(window, cx),
            },
        )
        .detach();
        // Needs you's count shows in the sidebar.
        cx.observe(&inbox, |this, inbox, cx| {
            let pending = inbox.read(cx).count(cx);
            if let Some(sidebar) = &this.sidebar {
                sidebar.update(cx, |s, cx| {
                    s.pending = pending;
                    cx.notify();
                });
            }
            cx.notify(); // the strip holds its filter
        })
        .detach();
        // A click on a notice opens its chat in this place (the place's own loop, `Shell::connection`).
        let place = self.place_name(cx);
        let clicked = cx.global::<Shell>().places.get(&place).map(|p| p.clicked.clone());
        cx.spawn(async move |this, cx| {
            while let Some(notice) = notices.recv().await {
                // The screen this loop served is gone when the window reopened (a new Root takes over): the loop ends.
                let Ok(()) = this.update(cx, |this, cx| {
                    if let Some(clicked) = clicked.as_ref().filter(|_| !this.looking_at(&notice.chat_id, cx)) {
                        notify::chime();
                        notify::show(
                            this.notice_title(notice.title.clone(), cx),
                            notify::notice_body(&notice),
                            notice.chat_id.clone(),
                            clicked.clone(),
                        );
                    }
                }) else {
                    return;
                };
            }
        })
        .detach();
        self.store = Some(store.clone());
        self.inbox = Some(inbox);
        self.home = Some(home);
        let agents = cx.new(|cx| Agents::new(store.clone(), cx));
        cx.subscribe_in(
            &agents,
            window,
            |this, _, event: &AgentsEvent, window, cx| match event {
                AgentsEvent::Navigate(route) => this.navigate(route.clone(), window, cx),
                AgentsEvent::ChatWith(id) => this.chat_with(id.clone(), window, cx),
            },
        )
        .detach();
        self.agents = Some(agents);
        let usage = cx.new(|cx| crate::screens::usage::Usage::new(store.clone(), cx));
        self.wire(
            &usage,
            true,
            |crate::screens::usage::UsageEvent::Navigate(r)| r,
            window,
            cx,
        );
        self.usage = Some(usage);
        let routines = cx.new(|cx| crate::screens::routines::Routines::new(store.clone(), cx));
        self.wire(
            &routines,
            true,
            |crate::screens::routines::RoutinesEvent::Navigate(r)| r,
            window,
            cx,
        );
        self.routines = Some(routines);
        self.sidebar = Some(sidebar);
        if let Some(id) = self.route.chat_id().map(str::to_string) {
            self.navigate(Route::Chat { id, at: None }, window, cx);
        }
    }

    // ⌘K: the palette; what it picks comes back here.
    fn open_palette(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(store) = self.store.clone() else { return };
        let root = cx.entity().downgrade();
        let on_pick: palette::OnPick = std::rc::Rc::new(move |target, window, cx| {
            let _ = root.update(cx, |this, cx| match target {
                palette::Target::Go(route) => this.navigate(route, window, cx),
                palette::Target::ToggleSidebar => this.toggle_sidebar(cx),
                // A setting: its section, then the row scrolled to and washed (as Settings' own search opens it).
                palette::Target::Setting(found) => {
                    let section = found.section;
                    this.navigate(
                        Route::Settings {
                            section,
                            provider: None,
                            skill: None,
                        },
                        window,
                        cx,
                    );
                    if let Some(settings) = this.settings.clone() {
                        settings.update(cx, |s, cx| s.reveal(section, found.provider, found.anchor, window, cx));
                    }
                }
            });
        });
        palette::open(&store, on_pick, window, cx);
    }

    fn toggle_sidebar(&mut self, cx: &mut Context<Self>) {
        if let Some(sidebar) = &self.sidebar {
            sidebar.update(cx, |s, cx| s.toggle_folded(cx));
        }
    }

    /// Shows `route` as a new screen: the one before it goes on the Back stack (title-bar Back, `step_history`). A chat
    /// with unsaved files is left only once its prompt is answered (`ask_leave`).
    pub(crate) fn navigate(&mut self, route: Route, window: &mut Window, cx: &mut Context<Self>) {
        if self.leaves_unsaved(&route, cx) {
            return self.ask_leave(window, cx, move |this, window, cx| this.go(route, window, cx));
        }
        self.go(route, window, cx);
    }

    /// `navigate` once any prompt is answered: the screen goes on the Back stack and is shown.
    fn go(&mut self, route: Route, window: &mut Window, cx: &mut Context<Self>) {
        self.history.visit(&self.route, &route);
        self.show(route, window, cx);
    }

    /// Title-bar Back or Forward: the screen the history names. It is not a new entry.
    fn step_history(&mut self, forward: bool, window: &mut Window, cx: &mut Context<Self>) {
        let next = if forward {
            self.history.next_forward()
        } else {
            self.history.next_back()
        };
        let leaves = next.is_some_and(|route| self.leaves_unsaved(route, cx));
        if leaves {
            return self.ask_leave(window, cx, move |this, window, cx| {
                this.step_history_now(forward, window, cx)
            });
        }
        self.step_history_now(forward, window, cx);
    }

    /// `step_history` once any prompt is answered.
    fn step_history_now(&mut self, forward: bool, window: &mut Window, cx: &mut Context<Self>) {
        let route = if forward {
            self.history.forward(&self.route)
        } else {
            self.history.back(&self.route)
        };
        if let Some(route) = route {
            self.show(route, window, cx);
        }
    }

    /// Whether showing `route` would replace the open chat's screen while that chat has unsaved files (the screen goes).
    fn leaves_unsaved(&self, route: &Route, cx: &App) -> bool {
        let Some((open, screen)) = &self.chat else {
            return false;
        };
        route.chat_id().is_some_and(|id| id != open.as_str()) && screen.read(cx).has_unsaved_files()
    }

    /// The open chat has unsaved files and the screen is about to leave it. Save writes every file first and leaves
    /// once they landed (a conflict or a failure keeps the chat, with its prompt); Don't save leaves at once; Cancel
    /// keeps the chat. `then` runs when the person chose to leave.
    fn ask_leave(
        &mut self,
        window: &mut Window,
        cx: &mut Context<Self>,
        then: impl FnOnce(&mut Self, &mut Window, &mut Context<Self>) + 'static,
    ) {
        let Some((_, screen)) = self.chat.clone() else {
            return;
        };
        let answers = [
            t!("explorer.save").into_owned(),
            t!("explorer.dontSave").into_owned(),
            t!("common.cancel").into_owned(),
        ];
        let answers: Vec<&str> = answers.iter().map(String::as_str).collect();
        let answer = window.prompt(
            PromptLevel::Warning,
            &t!("explorer.leaveTitle"),
            Some(&t!("explorer.unsavedBody")),
            &answers,
            cx,
        );
        cx.spawn_in(window, async move |this, cx| {
            let Ok(choice) = answer.await else { return };
            let _ = this.update_in(cx, |this, window, cx| match choice {
                0 => {
                    let saved = screen.update(cx, |s, cx| s.save_all(window, cx));
                    cx.spawn_in(window, async move |this, cx| {
                        if saved.await {
                            let _ = this.update_in(cx, |this, window, cx| then(this, window, cx));
                        }
                    })
                    .detach();
                }
                1 => then(this, window, cx),
                _ => {}
            });
        })
        .detach();
    }

    /// Follows a screen that navigates (`route`) and whose strip redraws when it notifies (`strip`).
    fn wire<V, E>(
        &self,
        entity: &Entity<V>,
        strip: bool,
        route: fn(&E) -> &Route,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) where
        V: EventEmitter<E> + 'static,
        E: 'static,
    {
        cx.subscribe_in(entity, window, move |this, _, event: &E, window, cx| {
            this.navigate(route(event).clone(), window, cx);
        })
        .detach();
        if strip {
            cx.observe(entity, |_, _, cx| cx.notify()).detach();
        }
    }

    fn wire_chat<V: EventEmitter<ChatEvent> + 'static>(
        &self,
        entity: &Entity<V>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        cx.subscribe_in(entity, window, |this, _, event: &ChatEvent, window, cx| match event {
            ChatEvent::Navigate(route) => this.navigate(route.clone(), window, cx),
            ChatEvent::ChatWith(agent) => this.chat_with(agent.clone(), window, cx),
        })
        .detach();
    }

    /// Returns the screen in `slot`, making and wiring it on first visit; `true` when it was already there.
    fn mount<V, E>(
        &mut self,
        slot: fn(&mut Self) -> &mut Option<Entity<V>>,
        route: fn(&E) -> &Route,
        window: &mut Window,
        cx: &mut Context<Self>,
        build: impl FnOnce(Entity<Store>, &mut Window, &mut Context<V>) -> V,
    ) -> Option<(Entity<V>, bool)>
    where
        V: EventEmitter<E> + Render + 'static,
        E: 'static,
    {
        if let Some(existing) = slot(self).clone() {
            return Some((existing, true));
        }
        let store = self.store.clone()?;
        let entity = cx.new(|cx| build(store, window, cx));
        self.wire(&entity, true, route, window, cx);
        *slot(self) = Some(entity.clone());
        Some((entity, false))
    }

    /// Mounts a kept screen (made on first visit) and refreshes it: the one policy for these screens is that every
    /// visit, the first included, reads its data again.
    fn mount_screen<T: Screen>(
        &mut self,
        slot: fn(&mut Self) -> &mut Option<Entity<T>>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if let Some((screen, _)) = self.mount(slot, T::route, window, cx, T::build) {
            screen.update(cx, |s, cx| s.refresh(window, cx));
        }
    }

    /// Makes `route` the open screen (its screen is made or reused), and tells the sidebar which one it is.
    fn show(&mut self, route: Route, window: &mut Window, cx: &mut Context<Self>) {
        match &route {
            Route::Chat { id, at } => {
                self.open_chat(id.clone(), window, cx);
                if let (Some(at), Some((_, screen))) = (at, &self.chat) {
                    screen.update(cx, |s, cx| s.reveal(at, cx));
                }
            }
            Route::Inbox => {
                if let Some(inbox) = &self.inbox {
                    inbox.update(cx, |inbox, cx| inbox.refresh(cx));
                }
            }
            Route::Home { project_id } => {
                if let Some(home) = &self.home {
                    let project_id = project_id.clone();
                    home.update(cx, |home, cx| {
                        home.set_project(project_id, cx);
                        home.refresh(cx);
                    });
                }
            }
            Route::Agents => {}
            Route::Tasks => self.mount_screen(|this| &mut this.tasks, window, cx),
            Route::Agenda => self.mount_screen(|this| &mut this.agenda, window, cx),
            Route::Memory { owner, pages } => {
                use crate::screens::memory::{MemoryEvent, MemoryScreen};
                let (owner, pages) = (owner.clone(), *pages);
                if let Some((m, reused)) = self.mount(
                    |this| &mut this.memory,
                    |MemoryEvent::Navigate(r)| r,
                    window,
                    cx,
                    MemoryScreen::new,
                ) && (reused || owner.is_some() || pages)
                {
                    m.update(cx, |m, cx| m.open(owner, pages, cx));
                }
            }
            Route::Routines => {
                if let Some(r) = &self.routines {
                    r.update(cx, |r, cx| r.reload(cx));
                }
            }
            Route::RoutineRun { id, run } => {
                use crate::screens::routines::flow::{FlowEvent, RunTrace};
                let (id, run) = (id.clone(), run.clone());
                if let Some((t, true)) = self.mount(
                    |this| &mut this.trace,
                    |FlowEvent::Navigate(r)| r,
                    window,
                    cx,
                    |store, _, cx| RunTrace::new(store, id.clone(), run.clone(), cx),
                ) {
                    t.update(cx, |t, cx| t.open(id, run, cx));
                }
            }
            Route::RoutineFlow { .. } | Route::RoutineNew { .. } => {
                use crate::screens::routines::flow::{FlowEditor, FlowEvent};
                if let Some((f, _)) = self.mount(
                    |this| &mut this.flow,
                    |FlowEvent::Navigate(r)| r,
                    window,
                    cx,
                    |store, _, cx| FlowEditor::new(store, String::new(), cx),
                ) {
                    match &route {
                        Route::RoutineFlow { id } => f.update(cx, |f, cx| f.open_routine(id.clone(), cx)),
                        Route::RoutineNew { slot, agent } => {
                            let (slot, agent) = (*slot, agent.clone());
                            f.update(cx, |f, cx| f.open_new(slot, agent, window, cx));
                        }
                        _ => {}
                    }
                }
            }
            Route::Usage { agent } => {
                if let Some(u) = &self.usage {
                    let agent = agent.clone();
                    u.update(cx, |u, cx| {
                        u.show_agent(agent, cx);
                        u.reload(cx)
                    });
                }
            }
            Route::Settings {
                section,
                provider,
                skill,
            } => {
                use crate::screens::settings::{Settings, SettingsEvent};
                let (section, provider, skill) = (*section, provider.clone(), skill.clone());
                if let Some((settings, _)) = self.mount(
                    |this| &mut this.settings,
                    |SettingsEvent::Navigate(r)| r,
                    window,
                    cx,
                    |store, _, cx| Settings::new(store, section, cx),
                ) {
                    settings.update(cx, |s, cx| s.open(section, provider, skill, cx));
                }
            }
            Route::Agent { .. } | Route::AgentTab { .. } | Route::NewAgent { .. } => {
                if let Some(store) = self.store.clone() {
                    use crate::screens::agent_page::{AgentPage, AgentPageEvent, Tab};
                    let page = match &route {
                        Route::AgentTab { id, tab } => {
                            cx.new(|cx| AgentPage::open(store, id.clone(), *tab, window, cx))
                        }
                        Route::NewAgent { project_id, team_id } => {
                            cx.new(|cx| AgentPage::blank(store, project_id.clone(), team_id.clone(), window, cx))
                        }
                        Route::Agent { id } => cx.new(|cx| AgentPage::open(store, id.clone(), Tab::Work, window, cx)),
                        _ => unreachable!("matched above"),
                    };
                    cx.subscribe_in(
                        &page,
                        window,
                        |this, _, event: &AgentPageEvent, window, cx| match event {
                            AgentPageEvent::Navigate(route) => this.navigate(route.clone(), window, cx),
                            AgentPageEvent::ChatWith(agent) => this.chat_with(agent.clone(), window, cx),
                        },
                    )
                    .detach();
                    cx.observe(&page, |_, _, cx| cx.notify()).detach(); // the strip holds its tabs
                    self.agent_page = Some(page);
                }
            }
            Route::Project { id } => {
                use crate::screens::project::{ProjectEvent, ProjectPage};
                let id = id.clone();
                if let Some((page, true)) = self.mount(
                    |this| &mut this.project,
                    |ProjectEvent::Navigate(r)| r,
                    window,
                    cx,
                    |store, window, cx| ProjectPage::new(store, id.clone(), window, cx),
                ) {
                    page.update(cx, |p, cx| p.open(id, window, cx));
                }
            }
            // Each visit starts a fresh conversation with the Builder.
            Route::Builder { project_id } => {
                if let Some(store) = self.store.clone() {
                    let project_id = project_id.clone();
                    let builder = cx.new(|cx| Builder::new(store, project_id, window, cx));
                    self.wire_chat(&builder, window, cx);
                    self.builder = Some(builder);
                }
            }
        }
        if let Some(sidebar) = &self.sidebar {
            let route = route.clone();
            sidebar.update(cx, |s, cx| {
                s.route = route;
                cx.notify();
            });
        }
        self.route = route;
        cx.notify();
    }

    /// A new chat with an agent: Home, in its project, with it answering.
    fn chat_with(&mut self, agent: String, window: &mut Window, cx: &mut Context<Self>) {
        let project_id = self
            .store
            .as_ref()
            .and_then(|s| s.read(cx).agent(&agent).and_then(|a| a.project_id.clone()));
        self.navigate(Route::Home { project_id }, window, cx);
        if let Some(home) = &self.home {
            home.update(cx, |home, cx| home.choose(agent, cx));
        }
    }

    fn open_chat(&mut self, id: String, window: &mut Window, cx: &mut Context<Self>) {
        if self.chat.as_ref().is_some_and(|(open, _)| *open == id) {
            return;
        }
        let Some(store) = self.store.clone() else { return };
        let screen = cx.new(|cx| ChatScreen::new(id.clone(), store, window, cx));
        self.wire_chat(&screen, window, cx);
        let (side_open, delta) = screen.read(cx).header_signals();
        let (open, amount) = (side_open.clone(), delta.clone());
        let _watch = bind::watch(cx, move || {
            open.get();
            amount.get();
        });
        self.chat_header = Some(ChatHeader {
            side_open,
            delta,
            _watch,
        });
        self.chat = Some((id, screen));
    }

    /// The place this screen shows: a workspace's id or a team server's origin.
    fn place_name(&self, cx: &App) -> String {
        self.connection.read(cx).place.clone()
    }

    /// A notification's title, with the place it comes from when there is more than one ("Trabalho · <title>").
    fn notice_title(&self, title: String, cx: &App) -> String {
        if crate::shell::workspaces::places(cx).len() < 2 {
            return title;
        }
        format!("{} · {title}", place_name(&self.place_name(cx), cx))
    }

    // Whether the person is looking at this chat right now (no notification then): the window is the active one, shows
    // this place, and this screen has the chat open. Without a window (closed, hidden) nobody is looking.
    fn looking_at(&self, chat_id: &str, cx: &App) -> bool {
        let shown = cx.global::<Shell>().window;
        shown.is_some()
            && cx.active_window() == shown
            && current_place(cx) == self.place_name(cx)
            && self.route.chat_id() == Some(chat_id)
    }

    // A chat that starts waiting, fails or finishes while you look elsewhere (not a routine's chat: its notices tell).
    // Window-independent: it runs while the window is closed too.
    fn notify_status(&mut self, status: &ChatStatus, cx: &mut Context<Self>) {
        let Some(store) = self.store.clone() else { return };
        let store = store.read(cx);
        self.notifier.routine_chats = store.routines.iter().map(|r| r.chat_id.clone()).collect();
        let Some(moment) = self.notifier.moment(&status.chat_id, status.state) else {
            return;
        };
        if self.looking_at(&status.chat_id, cx) {
            return;
        }
        // The chime (Settings › Notifications) at the same moment, with or without the notices.
        notify::chime();
        let title = store
            .chat(&status.chat_id)
            .map(|c| c.title.clone())
            .filter(|t| !t.is_empty());
        let agent = store.agent_name(status.agent_id.as_deref());
        let body = match moment {
            Moment::Done => t!("notify.done").into_owned(),
            Moment::Failed => t!("status.failed").into_owned(),
            Moment::Waiting if status.label == "question" => t!("status.asking", agent = agent).into_owned(),
            Moment::Waiting => t!("status.waiting", agent = agent).into_owned(),
        };
        let Some(clicked) = cx
            .global::<Shell>()
            .places
            .get(&self.place_name(cx))
            .map(|p| p.clicked.clone())
        else {
            return;
        };
        let title = self.notice_title(title.unwrap_or_else(|| t!("app.name").into_owned()), cx);
        notify::show(title, body, status.chat_id.clone(), clicked);
    }
}

impl Render for Root {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl Root {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let status = match &self.connection.read(cx).state {
            ConnectionState::Starting => Some(t!("app.starting").into_owned()),
            ConnectionState::Ready => None,
            ConnectionState::Reconnecting => Some(t!("app.offline").into_owned()),
            ConnectionState::Down(reason) => Some(t!("app.stopped", reason = reason).into_owned()),
            ConnectionState::SignedOut => None,
        };
        let loaded = self.store.as_ref().is_some_and(|s| s.read(cx).loaded);
        let place = self.connection.read(cx).origin.clone();
        if let Some(screen) = self.sign_in(place.as_deref(), window, cx) {
            return screen;
        }
        if let Some((text, failed)) = boot_status(&self.connection.read(cx).state, loaded) {
            let text = match &place {
                Some(origin) => place_status(origin, &self.connection.read(cx).state).unwrap_or(text),
                None => text,
            };
            let actions = if failed { self.failed_actions() } else { Vec::new() };
            return self.splash(text, failed, !failed, actions, window, cx);
        }
        self.splash_orbit = None;
        self.splash_mark = None;
        if let Some(first) = self.first_run(window, cx) {
            return first;
        }
        let main: Option<AnyElement> = if self.missing(cx) {
            Some(self.not_found(window, cx))
        } else {
            self.screen()
        };
        // Folded, the rail is narrower than the traffic lights: the title starts after them.
        let folded = self.sidebar.as_ref().is_some_and(|s| s.read(cx).folded(cx));
        let strip =
            self.strip(window, cx)
                .nav(self.history_nav(cx))
                .inset(if folded { TRAFFIC_LIGHTS_W - RAIL_W } else { 0. });
        div()
            .size_full()
            .flex()
            .bg(theme::frame(p))
            .text_color(p.text)
            .type_size(Step::Body)
            .track_focus(&self.focus)
            // Faces look toward the pointer when it comes near (ui/face).
            .on_mouse_move(|event: &MouseMoveEvent, window, cx| crate::ui::face::follow(event.position, window, cx))
            .on_action(cx.listener(|this, _: &OpenPalette, window, cx| this.open_palette(window, cx)))
            .on_action(cx.listener(|this, _: &ToggleSidebar, _, cx| this.toggle_sidebar(cx)))
            // ⌘F: Settings' search while Settings is open.
            .on_action(cx.listener(|this, _: &crate::shell::menus::Find, window, cx| {
                if let (Route::Settings { .. }, Some(settings)) = (&this.route, this.settings.clone()) {
                    settings.update(cx, |s, cx| s.focus_find(window, cx));
                }
            }))
            // ⌘⇧F: find in the open chat's files.
            .on_action(cx.listener(|this, _: &crate::shell::menus::FindInFiles, window, cx| {
                if let (Route::Chat { id, .. }, Some((open, chat))) = (&this.route, this.chat.clone())
                    && *id == open
                {
                    chat.update(cx, |c, cx| c.find_in_files(window, cx));
                }
            }))
            .on_action(cx.listener(|this, _: &crate::shell::menus::NewChat, window, cx| {
                this.navigate(Route::Home { project_id: None }, window, cx)
            }))
            .on_action(cx.listener(|this, _: &crate::shell::menus::OpenSettings, window, cx| {
                this.navigate(
                    Route::Settings {
                        section: crate::screens::settings::Section::General,
                        provider: None,
                        skill: None,
                    },
                    window,
                    cx,
                )
            }))
            .on_action(|_: &gpui_kit::base::input::Copy, _, cx| {
                if let Some(text) = crate::ui::text_select::selected_text() {
                    cx.write_to_clipboard(ClipboardItem::new_string(text));
                }
            })
            // A press anywhere drops the selection first; a press on text starts a new one after (ui/selectable).
            .capture_any_mouse_down(|_, window, _| {
                if crate::ui::text_select::clear() {
                    window.refresh();
                }
            })
            // Each frame's selectable texts register in paint order after this (ui/text_select).
            .child(crate::ui::text_select::reset())
            .when_some(self.sidebar.clone(), |c, sidebar| c.child(sidebar))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .flex()
                    .flex_col()
                    .pr(px(space::X2))
                    .pb(px(space::X2))
                    .child(strip)
                    .child(self.card(main, status, self.paused_notice(p, cx), p)),
            )
            .into_any_element()
    }

    /// The open screen's element (the card's), for the route; None while its entity is not made yet.
    fn screen(&self) -> Option<AnyElement> {
        match &self.route {
            Route::Inbox => self.inbox.clone().map(|i| i.into_any_element()),
            Route::Tasks => self.tasks.clone().map(|t| t.into_any_element()),
            Route::Agenda => self.agenda.clone().map(|a| a.into_any_element()),
            Route::Chat { id, .. } => self
                .chat
                .as_ref()
                .filter(|(open, _)| open == id)
                .map(|(_, s)| s.clone().into_any_element()),
            Route::Home { .. } => self.home.clone().map(|h| h.into_any_element()),
            Route::Agents => self.agents.clone().map(|a| a.into_any_element()),
            Route::Usage { .. } => self.usage.clone().map(|u| u.into_any_element()),
            Route::Routines => self.routines.clone().map(|r| r.into_any_element()),
            Route::Memory { .. } => self.memory.clone().map(|m| m.into_any_element()),
            Route::RoutineFlow { .. } | Route::RoutineNew { .. } => self.flow.clone().map(|f| f.into_any_element()),
            Route::RoutineRun { .. } => self.trace.clone().map(|t| t.into_any_element()),
            Route::Agent { .. } | Route::AgentTab { .. } | Route::NewAgent { .. } => {
                self.agent_page.clone().map(|a| a.into_any_element())
            }
            Route::Project { .. } => self.project.clone().map(|p| p.into_any_element()),
            Route::Settings { .. } => self.settings.clone().map(|s| s.into_any_element()),
            Route::Builder { .. } => self.builder.clone().map(|b| b.into_any_element()),
        }
    }

    /// A failed start's way out (1.5): Try again reconnects this place, This computer goes to this computer's engine.
    fn failed_actions(&self) -> Vec<AnyElement> {
        let connection = self.connection.clone();
        vec![
            Button::new("splash-retry", t!("common.retry").into_owned())
                .icon(IconName::RefreshCw)
                .variant(Variant::Primary)
                .on_click(move |_, _, cx| connection.update(cx, |c, cx| c.reconnect(cx)))
                .into_any_element(),
            Button::new("splash-this-computer", t!("servers.thisComputer").into_owned())
                .icon(IconName::Monitor)
                .variant(Variant::Ghost)
                .on_click(|_, _, cx| switch_place(crate::shell::workspaces::first(cx), cx))
                .into_any_element(),
        ]
    }

    /// Whether the route names a chat, agent or project the store no longer has (once the store is loaded). The web
    /// shows Not found for the same case (the web app's src/App.tsx).
    fn missing(&self, cx: &App) -> bool {
        let Some(store) = self.store.as_ref().map(|s| s.read(cx)) else {
            return false;
        };
        if !store.loaded {
            return false;
        }
        match &self.route {
            Route::Chat { id, .. } => store.chat(id).is_none(),
            Route::Agent { id } | Route::AgentTab { id, .. } => store.agent(id).is_none(),
            Route::Project { id } => !store.projects.iter().any(|p| &p.id == id),
            _ => false,
        }
    }

    /// Not found (1.4): what the route names is gone. Go home leaves for Home.
    fn not_found(&self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let root = cx.entity().downgrade();
        div()
            .size_full()
            .flex()
            .flex_col()
            .items_center()
            .justify_center()
            .gap(px(space::X3))
            .text_center()
            .child(
                div()
                    .type_step(Step::Title)
                    .text_color(p.text)
                    .child(t!("notFound.title").into_owned()),
            )
            .child(
                div()
                    .type_step(Step::Body)
                    .text_color(p.text_muted)
                    .child(t!("notFound.body").into_owned()),
            )
            .child(
                Button::new("not-found-home", t!("notFound.home").into_owned())
                    .variant(Variant::Primary)
                    .on_click(move |_, window, cx| {
                        let _ = root.update(cx, |this, cx| {
                            this.navigate(Route::Home { project_id: None }, window, cx)
                        });
                    }),
            )
            .into_any_element()
    }

    /// Title-bar Back and Forward (1.1): ghost icon buttons, dimmed where there is nowhere to go.
    fn history_nav(&self, cx: &mut Context<Self>) -> AnyElement {
        let root = cx.entity().downgrade();
        let step = |forward: bool, id: &'static str, icon: IconName, name: String, enabled: bool| {
            let root = root.clone();
            Button::icon_only(id, icon, name)
                .without_tooltip()
                .variant(Variant::Ghost)
                .size(btn::Size::Sm)
                .disabled(!enabled)
                .on_click(move |_, window, cx| {
                    let _ = root.update(cx, |this, cx| this.step_history(forward, window, cx));
                })
        };
        div()
            .flex()
            .flex_none()
            .items_center()
            .gap(px(space::X0_5))
            .child(step(
                false,
                "nav-back",
                IconName::ChevronLeft,
                t!("nav.back").into_owned(),
                self.history.can_back(),
            ))
            .child(step(
                true,
                "nav-forward",
                IconName::ChevronRight,
                t!("nav.forward").into_owned(),
                self.history.can_forward(),
            ))
            .into_any_element()
    }

    /// The splash: the first thing on screen until the data is in. The orbits open out of the centre while the mark
    /// draws itself, then the name and what is happening rise in; the mark turns while `busy` (it is the loader), a
    /// failed start says why in the danger tone, and `actions` sit under it (a team server's sign-in).
    fn splash(
        &mut self,
        text: String,
        failed: bool,
        busy: bool,
        actions: Vec<AnyElement>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        // A team server's or another workspace's splash names it; the first workspace's, Zorel.
        let place = self.place_name(cx);
        let title = if place == crate::shell::workspaces::first(cx) {
            t!("app.name").into_owned()
        } else {
            place_name(&place, cx)
        };
        let orbit = self
            .splash_orbit
            .get_or_insert_with(|| cx.new(|cx| Orbit::opening(true, false, cx)))
            .clone();
        let mark = self
            .splash_mark
            .get_or_insert_with(|| cx.new(|cx| crate::ui::mark::Mark::new(true, cx)))
            .clone();
        mark.update(cx, |m, cx| m.busy(busy, cx));
        let line = div()
            .type_step(Step::Body)
            .text_color(if failed { p.danger } else { p.text_muted })
            .max_w(px(440.))
            .child(text);
        let after = |el: Div, key: &'static str, delay: u64| {
            crate::ui::motion::enter_after(el, key, delay, crate::ui::motion::RISE_MS, 10.)
        };
        let under = div()
            .flex()
            .flex_col()
            .items_center()
            .text_center()
            .child(after(
                div().mt(px(space::X8)).type_step(Step::Display).child(title),
                "splash-title",
                SPLASH_WORDS_MS,
            ))
            .child(after(
                div().mt(px(space::X2)).child(line),
                "splash-line",
                SPLASH_WORDS_MS + 120,
            ))
            .when(!actions.is_empty(), |c| {
                c.child(after(
                    div()
                        .mt(px(space::X6))
                        .flex()
                        .items_center()
                        .gap(px(space::X2))
                        .children(actions),
                    "splash-actions",
                    SPLASH_WORDS_MS + 240,
                ))
            });
        div()
            .size_full()
            .relative()
            .flex()
            .items_center()
            .justify_center()
            .bg(theme::frame(p))
            .text_color(p.text)
            .child(div().absolute().inset_0().child(orbit))
            .child(
                div()
                    .absolute()
                    .inset_0()
                    .child(crate::ui::mark::centred(mark, SPLASH_MARK, under)),
            )
            .into_any_element()
    }

    /// A team server this app isn't signed in to (no device here, or it was removed): the splash with the way in (a
    /// code, typed with the address), or back to this computer. None when signed in (or on this computer).
    fn sign_in(&mut self, place: Option<&str>, window: &mut Window, cx: &mut Context<Self>) -> Option<AnyElement> {
        let place = place?;
        if !matches!(self.connection.read(cx).state, ConnectionState::SignedOut) {
            return None;
        }
        let text = t!("servers.signInHint", name = place_name(place, cx)).into_owned();
        let origin = place.to_string();
        let mut actions = vec![
            Button::new("sign-in", t!("servers.signInCode").into_owned())
                .icon(IconName::LogIn)
                .variant(Variant::Primary)
                .on_click(move |_, window, cx| {
                    crate::screens::settings::places::add_dialog_at(Some(origin.clone()), window, cx)
                })
                .into_any_element(),
        ];
        actions.push(
            Button::new("sign-in-back", t!("servers.back").into_owned())
                .icon(IconName::Monitor)
                .variant(Variant::Ghost)
                .on_click(|_, _, cx| switch_place(crate::shell::workspaces::first(cx), cx))
                .into_any_element(),
        );
        Some(self.splash(text, false, false, actions, window, cx))
    }

    /// The first run (spec 015), before anything else while the person has no agent of their own: it fills the window
    /// (the Builder and Providers open from it as usual); once the first agent made from it exists, its ready screen.
    fn first_run(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Option<AnyElement> {
        // A team server was set up by its owner: the first run is this computer's only.
        if self.connection.read(cx).origin.is_some() {
            return None;
        }
        let store = self.store.clone()?;
        let s = store.read(cx);
        if !s.loaded {
            return None;
        }
        let own: Vec<crate::net::types::Agent> = s.agents.iter().filter(|a| a.builtin.is_none()).cloned().collect();
        let p = theme::palette(window);
        let frame = |child: AnyElement| {
            div()
                .size_full()
                .flex()
                .flex_col()
                // The first run fills the window on the prototype's black ground: its step pill sits where the title strip would.
                .bg(p.bg_frame)
                .text_color(p.text)
                .type_size(Step::Body)
                .child(div().flex_1().min_h_0().child(child))
                .into_any_element()
        };
        if let Some(agent) = own
            .first()
            .filter(|_| crate::state::prefs::Prefs::get(cx).first_agent_pending)
        {
            let root = cx.entity().downgrade();
            return Some(frame(crate::screens::onboarding::ready(
                &store, agent, root, window, cx,
            )));
        }
        // Skipped once (any step's "Skip"): not shown again, with or without agents of the person's own.
        if !own.is_empty() || crate::state::prefs::Prefs::get(cx).first_run_skipped {
            return None;
        }
        // Build with AI opens alone, with no sidebar, and Back returns to the first run (1.10).
        if matches!(self.route, Route::Builder { .. }) {
            let builder = self.builder.clone()?;
            let root = cx.entity().downgrade();
            let back = Button::new("first-run-back", t!("firstRun.back").into_owned())
                .icon(IconName::ChevronLeft)
                .variant(Variant::Ghost)
                .size(btn::Size::Sm)
                .on_click(move |_, window, cx| {
                    let _ = root.update(cx, |this, cx| {
                        this.navigate(Route::Home { project_id: None }, window, cx)
                    });
                });
            return Some(
                div()
                    .size_full()
                    .flex()
                    .flex_col()
                    .bg(p.bg_canvas)
                    .text_color(p.text)
                    .type_size(Step::Body)
                    .child(
                        Header::new(t!("builder.title").into_owned())
                            .context(t!("builder.subtitle").into_owned())
                            .trailing(back),
                    )
                    .child(div().flex_1().min_h_0().child(builder))
                    .into_any_element(),
            );
        }
        if matches!(self.route, Route::Settings { .. }) {
            return None;
        }
        let onboarding = self
            .onboarding
            .get_or_insert_with(|| {
                let o = cx.new(|cx| crate::screens::onboarding::Onboarding::new(store.clone(), cx));
                cx.subscribe_in(
                    &o,
                    window,
                    |this, _, e: &crate::screens::onboarding::OnboardingEvent, window, cx| match e {
                        crate::screens::onboarding::OnboardingEvent::Navigate(route) => {
                            this.navigate(route.clone(), window, cx)
                        }
                        // Skip: Home with no agent made; the first run is gone for good (its preference is saved).
                        crate::screens::onboarding::OnboardingEvent::Skipped => {
                            this.onboarding = None;
                            this.navigate(Route::Home { project_id: None }, window, cx);
                        }
                        // The first agent exists: its ready screen (the sixth step) comes before Home, which already has it
                        // answering; "Start talking" there lands on it.
                        crate::screens::onboarding::OnboardingEvent::Finished(agent) => {
                            this.onboarding = None;
                            crate::state::prefs::Prefs::update(cx, |p| p.first_agent_pending = true);
                            this.chat_with(agent.clone(), window, cx);
                            cx.notify();
                        }
                    },
                )
                .detach();
                o
            })
            .clone();
        Some(frame(onboarding.into_any_element()))
    }

    /// The title strip in the frame above the card: what the open screen is (and, for a chat, its project and lead).
    fn strip(&self, window: &mut Window, cx: &mut Context<Self>) -> Header {
        // Agents: its action (build one with AI) sits in the strip, beside the title.
        if self.route == Route::Agents {
            let root = cx.entity().downgrade();
            let go: crate::screens::agents::Go = std::rc::Rc::new(move |route, window, cx| {
                let _ = root.update(cx, |this, cx| this.navigate(route, window, cx));
            });
            let menu = crate::screens::agents::NewAgentMenu::new(
                "agents-new",
                None,
                crate::screens::agents::NewStyle::Split,
                go,
            );
            let menu = match self.store.clone() {
                Some(store) => menu.importing(store),
                None => menu,
            };
            return Header::new(t!("agents.title").into_owned()).trailing(menu);
        }
        let Some(store) = self.store.as_ref().map(|s| s.read(cx)) else {
            return Header::new("");
        };
        let routine_name = |id: &str| {
            store
                .routines
                .iter()
                .find(|r| r.id == id)
                .map(|r| r.name.clone())
                .unwrap_or_default()
        };
        match &self.route {
            // A project's new chat is titled by the project, the box's project (it can change there, so Home is read).
            Route::Home { .. } => {
                let project = self.home.as_ref().and_then(|h| h.read(cx).project_id(cx));
                let name = project.and_then(|id| store.projects.iter().find(|p| p.id == id).map(|p| p.name.clone()));
                let (title, context) = crate::screens::home::strip_words(name.as_deref());
                Header::new(title).when_some(context, |h, c| h.context(c))
            }
            // A page's tabs sit in the strip, beside its title.
            Route::Usage { .. } => Header::new(t!("usage.title").into_owned())
                .when_some(self.usage.as_ref(), |h, u| {
                    h.tabs(crate::screens::usage::Usage::tabs(u, cx))
                }),
            Route::Tasks => Header::new(t!("tasks.title").into_owned()).when_some(self.tasks.as_ref(), |h, t| {
                h.tabs(crate::screens::tasks::Tasks::tabs(t, cx))
            }),
            Route::Agenda => Header::new(t!("agenda.title").into_owned()).when_some(self.agenda.as_ref(), |h, a| {
                h.tabs(crate::screens::agenda::Agenda::tabs(a, cx))
                    .trailing(crate::screens::agenda::Agenda::actions(a))
            }),
            Route::Inbox => Header::new(t!("notifications.title").into_owned())
                .when_some(self.inbox.as_ref(), |h, i| h.tabs(Inbox::tabs(i, cx))),
            Route::Agents => unreachable!("drawn above"),
            Route::Agent { .. } | Route::AgentTab { .. } | Route::NewAgent { .. } => {
                let context = match &self.route {
                    Route::Agent { id } | Route::AgentTab { id, .. } => store.agent_name(Some(id)),
                    _ => t!("agent.newTitle").into_owned(),
                };
                // "Agents / Duda": one title, as the prototype's top bar has it.
                Header::new(format!("{} / {context}", t!("agents.title")))
                    .when_some(self.agent_page.as_ref(), |h, p| {
                        h.tabs(crate::screens::agent_page::AgentPage::tabs(p, cx))
                    })
            }
            Route::RoutineRun { id, .. } => Header::new(t!("routines.title").into_owned())
                .context(routine_name(id))
                .when_some(self.trace.as_ref(), |h, t| {
                    h.trailing(crate::screens::routines::flow::RunTrace::actions(t, cx))
                }),
            Route::RoutineFlow { .. } | Route::RoutineNew { .. } => {
                let context = match &self.route {
                    Route::RoutineFlow { id } => routine_name(id),
                    _ => t!("routines.new").into_owned(),
                };
                Header::new(t!("routines.title").into_owned())
                    .context(context)
                    .when_some(self.flow.as_ref(), |h, f| {
                        h.tabs(crate::screens::routines::flow::view_switch(f, cx))
                            .trailing(crate::screens::routines::flow::FlowEditor::actions(f, cx))
                    })
            }
            Route::Memory { .. } => {
                Header::new(t!("memory.title").into_owned()).when_some(self.memory.as_ref(), |h, m| {
                    // The search sits before the views, in the strip (the prototype).
                    let search = crate::screens::memory::MemoryScreen::top_search(m, window, cx);
                    let views = crate::screens::memory::MemoryScreen::tabs(m, cx);
                    h.tabs(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X2))
                            .child(search)
                            .child(views),
                    )
                })
            }
            Route::Routines => {
                let header = Header::new(t!("routines.title").into_owned());
                match &self.routines {
                    Some(routines) => {
                        let tabs = crate::screens::routines::view_switch(routines, cx);
                        let routines = routines.clone();
                        // With no agent yet a routine has nothing to run it: the button says so and opens Agents (5.4).
                        let button = if !store
                            .agents
                            .iter()
                            .any(|a| a.builtin.is_none() && a.archived_at.is_none())
                        {
                            let root = cx.entity().downgrade();
                            Button::new("routines-new", t!("routines.noAgents").into_owned())
                                .icon(IconName::Plus)
                                .variant(Variant::Primary)
                                .size(btn::Size::Sm)
                                .on_click(move |_, window, cx| {
                                    let _ = root.update(cx, |this, cx| this.navigate(Route::Agents, window, cx));
                                })
                        } else {
                            Button::new("routines-new", t!("routines.new").into_owned())
                                .icon(IconName::Plus)
                                .variant(Variant::Primary)
                                .size(btn::Size::Sm)
                                .on_click(move |_, window, cx| {
                                    crate::screens::routines::Routines::new_dialog(&routines, None, window, cx)
                                })
                        };
                        header.tabs(tabs).trailing(button)
                    }
                    None => header,
                }
            }
            Route::Project { id } => {
                let name = store
                    .projects
                    .iter()
                    .find(|p| &p.id == id)
                    .map(|p| p.name.clone())
                    .unwrap_or_default();
                let root = cx.entity().downgrade();
                let project_id = id.clone();
                Header::new(name)
                    .trailing(
                        Button::new("project-new-chat", t!("nav.newChat").into_owned())
                            .icon(IconName::Plus)
                            .variant(Variant::Primary)
                            .size(btn::Size::Sm)
                            .on_click(move |_, window, cx| {
                                let route = Route::Home {
                                    project_id: Some(project_id.clone()),
                                };
                                let _ = root.update(cx, |this, cx| this.navigate(route, window, cx));
                            }),
                    )
                    .when_some(self.project.as_ref(), |h, page| {
                        h.tabs(crate::screens::project::ProjectPage::tabs(page, cx))
                    })
            }
            Route::Settings { .. } => {
                let header = Header::new(t!("settings.title").into_owned());
                match &self.settings {
                    // Skills' action sits in the strip, beside the title's row.
                    Some(settings) => {
                        let search = crate::screens::settings::Settings::top_search(settings, window, cx);
                        header.trailing(search)
                    }
                    None => header,
                }
            }
            Route::Builder { .. } => {
                Header::new(t!("builder.title").into_owned()).context(t!("builder.subtitle").into_owned())
            }
            Route::Chat { id, .. } => {
                let Some(chat) = store.chat(id) else {
                    return Header::new("");
                };
                let project = chat
                    .project_id
                    .as_deref()
                    .and_then(|pid| store.projects.iter().find(|p| p.id == pid));
                let store_entity = self.store.clone().expect("read above");
                let root = cx.entity().downgrade();
                // The project: its page; General: Home.
                let project_id = chat.project_id.clone();
                let to_project = {
                    let root = root.clone();
                    let project_id = project_id.clone();
                    move |_: &ClickEvent, window: &mut Window, cx: &mut App| {
                        let route = match project_id.clone() {
                            Some(id) => Route::Project { id },
                            None => Route::Home { project_id: None },
                        };
                        let _ = root.update(cx, |this, cx| this.navigate(route, window, cx));
                    }
                };
                let project_button = Button::new(
                    "chat-project",
                    project.map_or_else(|| t!("common.general").into_owned(), |p| p.name.clone()),
                )
                .variant(Variant::Ghost)
                .size(btn::Size::Sm)
                .on_click(to_project);
                let (title, chat_id) = (crate::labels::chat_title(chat), chat.id.clone());
                // ponytail: Fallbacks… (failover) and the chat's processes come with the side panel's other tabs
                // (parity/chat.md › C).
                let side = self
                    .chat
                    .as_ref()
                    .zip(self.chat_header.as_ref())
                    .map(|((_, screen), header)| (screen.clone(), header.side_open.get(), header.delta.get()));
                // The pinned side tabs, the branch pill and Run (screens/chat/side/workspace.rs), beside the faces.
                let pins = self
                    .chat
                    .as_ref()
                    .map(|(_, screen)| crate::screens::chat::side::workspace::title_row(screen, window, cx));
                // The background processes this chat keeps, counted beside the pins (parity 6.30).
                let processes = self.chat.as_ref().map(|(_, screen)| screen.read(cx).processes.clone());
                Header::new(title)
                    .context_element(project_button)
                    .when_some(pins, |h, pins| h.trailing(pins))
                    .when_some(processes, |h, processes| h.trailing(processes))
                    .when_some(self.chat.as_ref().map(|(_, screen)| screen.clone()), |h, screen| {
                        // The faces open who answers (a list); a member's name opens its session in the drawer.
                        let on_session: crate::screens::members::OnSession =
                            std::rc::Rc::new(move |agent, _, cx| screen.update(cx, |s, cx| s.open_session(agent, cx)));
                        h.trailing(crate::screens::members::Picker::new(store_entity, chat_id, on_session))
                    })
                    // The side panel's toggle, with what the chat's turns changed (+/−).
                    .when_some(side, |h, (screen, open, (added, removed))| {
                        let label = (added + removed > 0.).then(|| format!("+{added:.0} −{removed:.0}"));
                        let button = match label {
                            Some(l) => Button::new("side-toggle", l).icon(IconName::PanelRight),
                            None => Button::icon_only(
                                "side-toggle",
                                IconName::PanelRight,
                                t!("workspace.openPanel").into_owned(),
                            ),
                        };
                        h.trailing(
                            button
                                .variant(if open { Variant::Secondary } else { Variant::Ghost })
                                .size(btn::Size::Sm)
                                .name(t!("workspace.openPanel").into_owned())
                                .on_click(move |_, _, cx| screen.update(cx, |s, cx| s.toggle_side(cx))),
                        )
                    })
            }
        }
    }

    /// The canvas card the screen lives on.
    /// While every agent is paused: a fixed notice on top of whatever screen is open, saying so, with Resume.
    fn paused_notice(&self, p: &theme::tokens::Palette, cx: &App) -> Option<AnyElement> {
        let store = self.store.clone().filter(|s| s.read(cx).paused)?;
        Some(
            div()
                .flex()
                .flex_none()
                .items_center()
                .gap(px(space::X3))
                .min_h(px(theme::tokens::ROW_H - space::X2))
                .px(px(space::X4))
                .py(px(space::X2))
                // GPUI clips children square: the strip rounds its top corners with the card's (inside its 1px line).
                .rounded_t(px(theme::tokens::RADIUS_PANEL - 1.))
                .bg(p.wait_soft)
                .border_b_1()
                .border_color(p.border)
                .child(crate::ui::icon::icon(IconName::Pause, crate::ui::icon::MD).text_color(p.warning))
                .child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .type_size(Step::Body)
                        .text_color(p.text)
                        .child(t!("pause.banner").into_owned()),
                )
                .child(
                    Button::new("paused-resume", t!("pause.resume").into_owned())
                        .icon(IconName::Play)
                        .variant(Variant::Secondary)
                        .size(crate::ui::button::Size::Sm)
                        .on_click(move |_, _, cx| store.update(cx, |s, cx| s.set_paused(false, cx))),
                )
                .into_any_element(),
        )
    }

    fn card(
        &self,
        main: Option<AnyElement>,
        status: Option<String>,
        paused: Option<AnyElement>,
        p: &theme::tokens::Palette,
    ) -> Div {
        div()
            .flex_1()
            .min_h_0()
            .rounded(px(theme::tokens::RADIUS_PANEL))
            .overflow_hidden()
            .bg(p.bg_canvas)
            .border_1()
            .border_color(p.border)
            .flex()
            .flex_col()
            .when_some(status, |c, s| {
                c.child(div().p(px(space::X2)).text_color(p.text_muted).child(s))
            })
            .children(paused)
            // A new screen fades in and rises a little (keyed by the route, so each navigation plays it once).
            .when_some(main, |c, screen| {
                c.child(crate::ui::motion::enter(
                    div().flex_1().min_h_0().flex().flex_col().child(screen),
                    SharedString::from(format!("page-{:?}", self.route)),
                    crate::ui::motion::PAGE_MS,
                    6.,
                ))
            })
    }
}

/// The splash's tile, the mark in it, and the small turning mark beside its line.
/// The splash's mark (the first run's opening shows it at the same size and place, so one flows into the other), and
/// when the words under it rise in: as the mark finishes drawing.
pub const SPLASH_MARK: f32 = 96.;
const SPLASH_WORDS_MS: u64 = 700;

/// What the window shows before the first screen: the splash's line, and whether the start failed. None once the
/// data is in; an engine that stops after that is the card's status line, not the splash.
fn boot_status(state: &ConnectionState, loaded: bool) -> Option<(String, bool)> {
    if loaded {
        return None;
    }
    Some(match state {
        ConnectionState::Down(reason) => (t!("app.stopped", reason = reason).into_owned(), true),
        ConnectionState::Reconnecting => (t!("app.offline").into_owned(), false),
        ConnectionState::Starting | ConnectionState::Ready | ConnectionState::SignedOut => {
            (t!("app.starting").into_owned(), false)
        }
    })
}

/// A team server's splash line while it starts or fails (this computer's says "Starting Zorel…").
fn place_status(origin: &str, state: &ConnectionState) -> Option<String> {
    let host = crate::shell::servers::host_of(origin);
    match state {
        ConnectionState::Starting | ConnectionState::Ready => Some(t!("servers.connecting", name = host).into_owned()),
        ConnectionState::Down(reason) => Some(t!("servers.unreachable", name = host, reason = reason).into_owned()),
        _ => None,
    }
}

/// A place's name: the workspace's, or the server's saved name.
pub(crate) fn place_name(place: &str, cx: &App) -> String {
    use crate::shell::servers::{Servers, host_of};
    if let Some(w) = crate::shell::workspaces::workspace(place, cx) {
        return w.name;
    }
    if crate::shell::workspaces::is_local(place) {
        return t!("servers.thisComputer").into_owned();
    }
    cx.global::<Servers>()
        .name_of(place)
        .unwrap_or(host_of(place))
        .to_string()
}

/// Where the macOS window buttons sit: the sidebar's icon column (its 12px side + the rows' 10px), level with the
/// screen title.
const TRAFFIC_LIGHTS_X: f32 = 22.;
/// Their middle on the title strip's middle (the buttons are ~14px tall).
const TRAFFIC_LIGHTS_Y: f32 = crate::ui::header::HEIGHT / 2. - 7.;
/// How far the macOS window buttons reach from the left, and the folded rail's width.
pub(crate) const TRAFFIC_LIGHTS_W: f32 = 90.;
/// The window's smallest size (width, height).
const MIN_WINDOW: (f32, f32) = (960., 600.);
const RAIL_W: f32 = 56.;

/// Tests that draw the sidebar need the window's `Shell` global (it names the place on show): this computer, with no
/// window and no engine of its own. Set after `gpui_kit::init` and `Prefs`, and with `Servers::default()` as the servers.
#[cfg(test)]
pub(crate) fn install_test_shell(cx: &mut App) {
    cx.set_global(Shell {
        places: Default::default(),
        current: crate::shell::workspaces::FIRST.into(),
        window: None,
        local: None,
        tray: None,
    });
}

fn flag(name: &str) -> Option<String> {
    let args: Vec<String> = std::env::args().collect();
    args.iter()
        .position(|a| a == name)
        .and_then(|i| args.get(i + 1))
        .cloned()
}

/// `--engine <url> --token <t>`: the first workspace attaches to that engine instead of starting its own.
fn attached() -> Option<Target> {
    match (flag("--engine"), flag("--token")) {
        (Some(url), Some(token)) => Some(Target::Attach { url, token }),
        _ => None,
    }
}

/// What outlives any window: each place's engine connection and the tray. Closing the window never quits (the engine
/// keeps running turns and routines); the Dock (macOS), the tray (Windows, Linux) or a second launch brings it back.
struct Shell {
    /// Every place opened in this run ("local" or a server's origin): its connection, and its screen while the window
    /// is open. Switching away keeps both (turns, notifications and the page go on), as each server's window stayed
    /// alive in Electron; switching back is instant.
    places: std::collections::HashMap<String, Place>,
    current: String,
    window: Option<AnyWindowHandle>, // the kit wraps our Root in its own root view, so this stays untyped
    /// `--engine`/`--token`: the engine the first workspace attaches to; taken when it first opens.
    local: Option<Target>,
    tray: Option<gpui_tray::Tray>,
}

struct Place {
    connection: Entity<EngineConnection>,
    root: Option<Entity<Root>>,
    /// A clicked notification of this place's chats sends its chat id here (shell/notify.rs; see `Shell::connection`).
    clicked: tokio::sync::mpsc::UnboundedSender<String>,
}

impl Global for Shell {}

impl Shell {
    /// The place's connection, made on first use.
    fn connection(&mut self, place: &str, cx: &mut App) -> Entity<EngineConnection> {
        if let Some(p) = self.places.get(place) {
            return p.connection.clone();
        }
        // A packaged build starts the engine beside it; from a checkout, this checkout's server (bun). Each workspace's
        // with its own data folder.
        let target = match crate::shell::workspaces::workspace(place, cx) {
            Some(w) if w.id == crate::shell::workspaces::FIRST && self.local.is_some() => {
                self.local.take().expect("checked")
            }
            Some(w) => crate::shell::workspaces::launch(w.home),
            None => Target::Remote { origin: place.into() },
        };
        let place_id = place.to_string();
        let connection = cx.new(|cx| {
            let mut c = EngineConnection::new(target, cx);
            c.place = place_id;
            c
        });
        // The click loop belongs to the place, not to a window: a notice clicked while the window is closed still opens
        // its chat (open_from_notice brings the window back).
        let (clicked, mut clicks) = tokio::sync::mpsc::unbounded_channel::<String>();
        let name = place.to_string();
        cx.spawn(async move |cx| {
            while let Some(chat_id) = clicks.recv().await {
                cx.update(|cx| open_from_notice(name.clone(), chat_id, cx));
            }
        })
        .detach();
        self.places.insert(
            place.into(),
            Place {
                connection: connection.clone(),
                root: None,
                clicked,
            },
        );
        connection
    }
}

/// A notification was clicked: its place is shown (the window comes forward, or opens again when it was closed), and
/// its chat opens in that place. The notice came from a screen that is not necessarily the one shown.
fn open_from_notice(place: String, chat_id: String, cx: &mut App) {
    show_in_window(place.clone(), cx);
    let root = cx.global::<Shell>().places.get(&place).and_then(|p| p.root.clone());
    let (Some(handle), Some(root)) = (cx.global::<Shell>().window, root) else {
        return;
    };
    let _ = handle.update(cx, |_, window, cx| {
        root.update(cx, |root, cx| {
            // A screen made just now has no store yet, and a chat opens only with one: it opens once the store has
            // loaded (`open_first`, the same way `--open` does).
            if root.store.is_some() {
                root.navigate(Route::Chat { id: chat_id, at: None }, window, cx);
            } else {
                root.open_first = Some(chat_id);
            }
        });
    });
}

/// Makes the screen of every running workspace that has none yet, so its notices and statuses are followed while
/// another one is shown (spec 023: every workspace keeps running). Focus stays where it was.
fn warm_workspaces(window: &mut Window, cx: &mut App) {
    let focused = window.focused(cx);
    for id in crate::shell::workspaces::Workspaces::get(cx).ids() {
        let Some(place) = cx.global::<Shell>().places.get(&id) else {
            continue;
        };
        if place.root.is_some() {
            continue;
        }
        let connection = place.connection.clone();
        let shown = id == current_place(cx);
        let root = cx.new(|cx| {
            let mut root = Root::new(connection, window, cx);
            if !shown {
                // `--open <chat>` names a chat of the workspace shown, not of these.
                root.open_first = None;
                root.route = Route::default();
            }
            root
        });
        if let Some(p) = cx.global_mut::<Shell>().places.get_mut(&id) {
            p.root = Some(root);
        }
    }
    if let Some(focused) = focused {
        focused.focus(window, cx);
    }
}

/// Makes the screens of running workspaces in the open window (after one started).
fn warm_in_window(cx: &mut App) {
    if let Some(handle) = cx.global::<Shell>().window {
        let _ = handle.update(cx, |_, window, cx| warm_workspaces(window, cx));
    }
}

/// A workspace's engine connection, when it was started in this run.
pub(crate) fn workspace_connection(id: &str, cx: &App) -> Option<Entity<EngineConnection>> {
    cx.try_global::<Shell>()?.places.get(id).map(|p| p.connection.clone())
}

/// Starts a workspace's engine (a new one, or one stopped by hand) and makes its screen.
pub(crate) fn start_workspace(id: &str, cx: &mut App) -> Entity<EngineConnection> {
    let connection = match workspace_connection(id, cx) {
        Some(c) => {
            if matches!(c.read(cx).state, ConnectionState::Down(_)) {
                c.update(cx, |c, cx| c.reconnect(cx));
            }
            c
        }
        None => cx.update_global(|shell: &mut Shell, cx| shell.connection(id, cx)),
    };
    warm_in_window(cx);
    refresh_menus(cx);
    connection
}

/// Stops a workspace's engine by hand (Settings › Processes), never the open one. Its screen goes with it (its store
/// holds the old engine's address); starting it again makes a new one.
pub(crate) fn stop_workspace(id: &str, cx: &mut App) {
    if current_place(cx) == id {
        return;
    }
    if let Some(p) = cx.global_mut::<Shell>().places.get_mut(id) {
        p.root = None;
        let connection = p.connection.clone();
        connection.update(cx, |c, cx| c.halt(t!("workspaces.stopped").into_owned(), cx));
    }
}

/// Removes a workspace the person confirmed: the window leaves it, its engine stops, it leaves the list, and its folder
/// is deleted when this app made it (never the folder that was there before workspaces). Never the last one.
pub(crate) fn remove_workspace(id: String, cx: &mut App) {
    let others: Vec<String> = crate::shell::workspaces::Workspaces::get(cx)
        .ids()
        .into_iter()
        .filter(|w| *w != id)
        .collect();
    let Some(next) = others.first().cloned() else {
        return; // the last workspace stays
    };
    if current_place(cx) == id {
        show_in_window(next, cx);
    }
    if let Some(p) = cx.global_mut::<Shell>().places.remove(&id) {
        p.connection.update(cx, |c, _| c.stop_engine());
    }
    let Ok(removed) = crate::shell::workspaces::Workspaces::update(cx, |w| w.remove(&id)) else {
        return;
    };
    if let Some(data) = crate::shell::workspaces::data_dir()
        && crate::shell::workspaces::owns_folder(&removed, &data)
    {
        // The agents of its engine get a moment to end before their folder goes.
        let home = removed.home.clone();
        crate::runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
            if let Err(e) = std::fs::remove_dir_all(&home) {
                eprintln!("workspace: couldn't delete {}: {e}", home.display());
            }
        });
    }
    refresh_menus(cx);
}

/// The main window's handle while it is open (quit's question is a sheet of it).
pub(crate) fn main_window(cx: &App) -> Option<AnyWindowHandle> {
    cx.try_global::<Shell>().and_then(|shell| shell.window)
}

/// Every place's engine connection (quit stops each engine: shell/quit.rs). None before the app has a shell.
pub(crate) fn place_connections(cx: &App) -> Vec<Entity<EngineConnection>> {
    cx.try_global::<Shell>()
        .map(|shell| shell.places.values().map(|p| p.connection.clone()).collect())
        .unwrap_or_default()
}

/// The place this window shows ("local" or a server's origin).
pub(crate) fn current_place(cx: &App) -> String {
    cx.try_global::<Shell>()
        .map(|s| s.current.clone())
        .unwrap_or_else(|| crate::shell::workspaces::FIRST.into())
}

/// Shows `place` in the window, where the current one was; remembered for the next start. Deferred: it is called from
/// inside the window's own events (a menu row, a button), where the window can't be updated yet.
pub(crate) fn switch_place(place: String, cx: &mut App) {
    cx.defer(move |cx| show_in_window(place, cx));
}

fn show_in_window(place: String, cx: &mut App) {
    if !crate::shell::workspaces::places(cx).contains(&place) {
        return;
    }
    crate::shell::servers::Servers::update(cx, |s| s.last = Some(place.clone()));
    let same = cx.global::<Shell>().current == place;
    cx.global_mut::<Shell>().current = place.clone();
    refresh_menus(cx);
    let Some(handle) = cx.global::<Shell>().window else {
        return show_window(cx);
    };
    if same {
        return show_window(cx);
    }
    let shown = handle.update(cx, |_, window, cx| show_place(&place, window, cx));
    if shown.is_err() {
        show_window(cx); // the window was closed: open it on the new place
    }
}

/// A code just paired this computer with `origin`: its connection (when the window has one, signed out) starts again.
pub(crate) fn reconnect_place(origin: &str, cx: &mut App) {
    if let Some(p) = cx.global::<Shell>().places.get(origin) {
        p.connection.clone().update(cx, |c, cx| c.reconnect(cx));
    }
}

/// Forgets a team server: this computer signs out of it (its device key leaves the keychain), its connection and
/// screen close, and the window goes back to this computer when it was showing it.
pub(crate) fn forget_place(origin: String, cx: &mut App) {
    if current_place(cx) == origin {
        show_in_window(crate::shell::workspaces::first(cx), cx);
    }
    // The server stops knowing this device too (best effort: an unreachable one keeps it until someone removes it).
    let http = cx
        .global_mut::<Shell>()
        .places
        .remove(&origin)
        .and_then(|p| p.connection.read(cx).http.clone());
    if let Some(http) = http
        && let Some(device) = http.credential.device.clone()
    {
        crate::runtime::spawn(async move {
            if let Err(e) = http.delete(&format!("/api/devices/{}", device.id)).await {
                eprintln!("forget: couldn't remove this device from the server: {e}");
            }
        });
    }
    crate::shell::servers::Servers::update(cx, |s| s.forget(&origin));
    crate::net::link::Device::forget(&origin);
    refresh_menus(cx);
}

/// The app menu and the tray follow the places (their list and which one is open).
pub(crate) fn refresh_menus(cx: &mut App) {
    crate::shell::menus::set(cx);
    cx.update_global(|shell: &mut Shell, cx| {
        if let Some(tray) = &shell.tray
            && let Err(e) = tray.refresh_menu(cx)
        {
            eprintln!("tray: {e}");
        }
    });
}

/// Puts `place`'s screen in `window` (made on first visit, kept after).
fn show_place(place: &str, window: &mut Window, cx: &mut App) {
    let connection = cx.update_global(|shell: &mut Shell, cx| shell.connection(place, cx));
    let root = match cx.global::<Shell>().places.get(place).and_then(|p| p.root.clone()) {
        Some(root) => root,
        None => {
            let root = cx.new(|cx| Root::new(connection, window, cx));
            if let Some(p) = cx.global_mut::<Shell>().places.get_mut(place) {
                p.root = Some(root.clone());
            }
            root
        }
    };
    window.replace_root(cx, |window, cx| gpui_kit::base::Root::new(root.clone(), window, cx));
    root.read(cx).focus.clone().focus(window, cx);
    let title = if place == crate::shell::workspaces::first(cx) {
        "Zorel".to_string()
    } else if crate::shell::workspaces::is_local(place) {
        format!("Zorel · {}", place_name(place, cx))
    } else {
        format!("Zorel · {}", crate::shell::servers::host_of(place))
    };
    window.set_window_title(&title);
}

/// Brings the main window forward, opening it again if it was closed.
pub(crate) fn show_window(cx: &mut App) {
    open_main_window(cx, true);
}

/// A zorel:// link the system handed this app (shell/url_scheme.rs): an invite opens "Add a server…" filled in, in the
/// window brought forward. It never connects by itself.
pub(crate) fn open_link(link: String, cx: &mut App) {
    show_window(cx);
    if let Some(handle) = cx.global::<Shell>().window {
        let _ = handle.update(cx, |_, window, cx| {
            crate::screens::settings::places::open_invite(link, window, cx)
        });
    }
}

/// Opens the main window without showing it (a start at login): its screen runs, so notices and turns are followed
/// from the start, and the Dock, the tray or a second launch shows it (`show_window`).
fn open_hidden(cx: &mut App) {
    open_main_window(cx, false);
}

fn open_main_window(cx: &mut App, show: bool) {
    let existing = cx.global::<Shell>().window;
    if let Some(handle) = existing
        && handle
            .update(cx, |_, window, _| {
                if show {
                    window.activate_window();
                }
            })
            .is_ok()
    {
        if show {
            cx.activate(true);
        }
        return;
    }
    // A closed window took its screens with it: each place makes its own again (the connections stay).
    for p in cx.global_mut::<Shell>().places.values_mut() {
        p.root = None;
    }
    let options = WindowOptions {
        window_bounds: Some(WindowBounds::Windowed(Bounds::centered(
            None,
            size(px(1200.), px(800.)),
            cx,
        ))),
        titlebar: Some(TitlebarOptions {
            title: Some("Zorel".into()),
            appears_transparent: true,
            // The window buttons on the sidebar's icon column, centred in the space above the logo.
            traffic_light_position: Some(point(px(TRAFFIC_LIGHTS_X), px(TRAFFIC_LIGHTS_Y))),
        }),
        window_background: theme::window_background(),
        // The smallest the window goes: the sidebar's rail, the conversation's room and the side panel's minimum.
        window_min_size: Some(size(px(MIN_WINDOW.0), px(MIN_WINDOW.1))),
        // A start at login opens the window hidden: it is made (its screen runs) but not shown or focused.
        show,
        focus: show,
        ..Default::default()
    };
    let place = current_place(cx);
    let opened = cx.open_window(options, |window, cx| {
        // A placeholder root, replaced at once by the place's screen (which needs the window to be made).
        cx.new(|cx| gpui_kit::base::Root::new(cx.new(|_| gpui_kit::Empty), window, cx))
    });
    match opened {
        Ok(handle) => {
            let handle: AnyWindowHandle = handle.into();
            cx.global_mut::<Shell>().window = Some(handle);
            let _ = handle.update(cx, |_, window, cx| {
                warm_workspaces(window, cx);
                show_place(&place, window, cx);
            });
        }
        Err(e) => eprintln!("couldn't open the window: {e}"),
    }
    if show {
        cx.activate(true);
    }
}

pub fn run() {
    // One Zorel at a time: a second launch brings the first one's window forward (with the zorel:// link it was started
    // with, Windows and Linux), and leaves.
    let link = crate::shell::url_scheme::link_arg();
    if !crate::shell::single_instance::claim() {
        crate::shell::single_instance::wake_first(link.as_deref());
        return;
    }
    crate::shell::url_scheme::register();
    let (wake, woken) = crate::shell::single_instance::channel();
    i18n::init();
    let attached = attached();
    let app = gpui_kit::application()
        .with_assets(crate::assets::Assets)
        .with_quit_mode(QuitMode::Explicit);
    app.on_reopen(show_window);
    // macOS hands zorel:// links to the running app (or the one it starts) here, before or after it's ready: they wait
    // in the channel `listen` reads.
    app.on_open_urls({
        let wake = wake.clone();
        move |urls| {
            for url in urls {
                let _ = wake.send(crate::shell::single_instance::Wake::Open(url));
            }
        }
    });
    app.run(move |cx| {
        // The kit's own component strings (it ships pt-BR) follow the same language as ours.
        rust_i18n::extend!(gpui_component);
        gpui_kit::init(cx);
        crate::ui::text_menu::init(cx);
        cx.set_global(crate::state::prefs::Prefs::load());
        theme::install(cx);
        #[cfg(feature = "hotreload")]
        crate::hot::install(cx);
        let servers = crate::shell::servers::Servers::load();
        cx.set_global(crate::shell::workspaces::Workspaces::load());
        cx.set_global(servers);
        // `--engine` attaches this run to that engine: it opens on the first workspace.
        let current = if attached.is_some() {
            crate::shell::workspaces::first(cx)
        } else {
            let places = crate::shell::workspaces::places(cx);
            cx.global::<crate::shell::servers::Servers>().start(&places)
        };
        let starts_all = attached.is_none();
        cx.set_global(Shell {
            places: Default::default(),
            current,
            window: None,
            local: attached,
            tray: None,
        });
        // Every workspace's engine runs while the app runs (spec 023): routines and notifications go on in the ones
        // not open. Attached to an engine (`--engine`), the others start only when opened.
        if starts_all {
            for id in crate::shell::workspaces::Workspaces::get(cx).ids() {
                cx.update_global(|shell: &mut Shell, cx| shell.connection(&id, cx));
            }
        }
        crate::shell::menus::install(cx);
        let tray = crate::shell::tray::install(cx);
        cx.global_mut::<Shell>().tray = tray;
        cx.on_action(|_: &crate::shell::tray::OpenZorel, cx| show_window(cx));
        cx.on_action(|a: &crate::shell::servers::SwitchPlace, cx| {
            let place = crate::shell::workspaces::places(cx).get(a.0).cloned();
            if let Some(place) = place {
                switch_place(place, cx);
            }
        });
        crate::shell::system::install(cx);
        crate::shell::updates::install(cx);
        if let Some(link) = link {
            let _ = wake.send(crate::shell::single_instance::Wake::Open(link));
        }
        crate::shell::single_instance::listen(wake, woken, cx);
        // Quitting by any road (⌘Q, the menus, the tray, the system's own quit) stops the engines first.
        cx.on_app_quit(|cx| {
            crate::shell::quit::stop_engines(cx);
            async {}
        })
        .detach();
        // Opened at login, the window waits hidden: its screen (and so the notices and the turns) runs; the Dock or the
        // tray shows it.
        if std::env::args().any(|a| a == crate::shell::system::HIDDEN) {
            open_hidden(cx);
        } else {
            show_window(cx);
        }
    });
}

/// What the open chat's header shows, as signals the chat keeps current (`ChatScreen::header_signals`). The App redraws
/// when they change, and does not read the chat for them, so a notify of the chat does not redraw the whole app.
struct ChatHeader {
    side_open: Signal<bool>,
    delta: Signal<(f64, f64)>,
    /// Redraws the App when either signal changes (bind.rs).
    _watch: Binding,
}

#[cfg(test)]
mod tests {
    use std::{
        io::Read,
        sync::{Arc, Mutex},
        time::Duration,
    };

    use gpui_kit::{
        AppContext as _, Entity, TestAppContext, WindowHandle, base::Root as KitRoot, test::TestWindowExt as _,
    };
    use serde_json::{Value, json};

    use super::{Root, boot_status, install_test_shell};
    use crate::{
        net::types::{Agent, Chat},
        route::{Route, SkillLanding},
        screens::{home::harness, settings::Section},
        state::{
            connection::{ConnectionState, EngineConnection, Target},
            prefs::Prefs,
        },
    };

    #[test]
    fn the_splash_stays_until_the_data_is_in_and_says_when_the_engine_failed() {
        assert!(matches!(
            boot_status(&ConnectionState::Starting, false),
            Some((_, false))
        ));
        assert!(matches!(boot_status(&ConnectionState::Ready, false), Some((_, false))));
        assert!(matches!(
            boot_status(&ConnectionState::Reconnecting, false),
            Some((_, false))
        ));
        assert!(matches!(
            boot_status(&ConnectionState::Down("gone".into()), false),
            Some((_, true))
        ));
        assert!(boot_status(&ConnectionState::Starting, true).is_none());
        assert!(boot_status(&ConnectionState::Down("gone".into()), true).is_none());
    }

    // The window tests below draw the app's Root in a headless window and press its controls by their ids (the kit's
    // buttons register their ids). No engine answers: the store's requests fail at once, except in the test that
    // uses `silent_engine`, whose requests never end.

    /// The globals the Root reads, with the opening already seen (the first run then starts at connecting an AI). The
    /// preferences are changed in memory; a change that saves goes to the temp folder (`isolate_config`).
    fn globals(cx: &mut TestAppContext) {
        harness::globals(cx);
        crate::screens::settings::harness::isolate_config();
        cx.update(|cx| {
            let mut prefs = Prefs::default();
            prefs.opening_seen = true;
            cx.set_global(prefs);
            install_test_shell(cx);
        });
    }

    /// Lets background work finish: the test's tasks run and the network threads answer, until `done` holds.
    fn settle(cx: &mut TestAppContext, mut done: impl FnMut(&mut TestAppContext) -> bool) {
        for _ in 0..400 {
            cx.run_until_parked();
            if done(cx) {
                return;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        panic!("the background work did not finish in 2 s");
    }

    /// The engine connection at `url`, once its first socket check has run. The socket never comes up in these tests,
    /// so the state stays as the test sets it.
    fn engine(cx: &mut TestAppContext, url: &str) -> Entity<EngineConnection> {
        let url = url.to_string();
        let connection = cx.update(|cx| {
            cx.new(|cx| {
                EngineConnection::new(
                    Target::Attach {
                        url,
                        token: "test".to_string(),
                    },
                    cx,
                )
            })
        });
        settle(cx, |cx| connection.read_with(cx, |c, _| c.http.is_some()));
        connection
    }

    /// The engine comes up: the connection is Ready, and the Root starts its store and screens.
    fn make_ready(cx: &mut TestAppContext, connection: &Entity<EngineConnection>) {
        connection.update(cx, |c, cx| {
            c.state = ConnectionState::Ready;
            cx.notify();
        });
    }

    /// A window with the app's Root over `connection`.
    fn open(cx: &mut TestAppContext, connection: &Entity<EngineConnection>) -> (WindowHandle<KitRoot>, Entity<Root>) {
        let connection = connection.clone();
        let (window, root) = cx.update(|cx| {
            gpui_kit::open_window(harness::options(), cx, move |window, cx| {
                cx.new(|cx| Root::new(connection.clone(), window, cx))
            })
            .expect("the app's window opens")
        });
        (window.downcast::<KitRoot>().expect("the window's root"), root)
    }

    /// A window with the app's Root, started (see `shell`).
    struct Shell {
        window: WindowHandle<KitRoot>,
        root: Entity<Root>,
    }

    /// The app started over an engine that is up, with no engine behind it: its store holds `agents` (the person's own,
    /// so the first run is over) and counts as loaded.
    fn shell(cx: &mut TestAppContext, agents: Vec<Value>) -> Shell {
        globals(cx);
        let connection = engine(cx, harness::NO_ENGINE);
        let (window, root) = open(cx, &connection);
        make_ready(cx, &connection);
        let shell = Shell { window, root };
        let store = store_of(cx, &shell);
        store.update(cx, |s, cx| {
            s.agents = agents.into_iter().map(harness::wire::<Agent>).collect();
            s.loaded = true;
            cx.notify();
        });
        shell
    }

    fn store_of(cx: &mut TestAppContext, shell: &Shell) -> Entity<crate::state::store::Store> {
        shell
            .root
            .read_with(cx, |r, _| r.store.clone())
            .expect("the engine is up, so the store is made")
    }

    /// Shows `route` as a new screen, as the app's own navigation does.
    fn go(cx: &mut TestAppContext, shell: &Shell, route: Route) {
        let root = shell.root.clone();
        cx.update_window(shell.window.into(), move |_, window, cx| {
            root.update(cx, |this, cx| this.navigate(route, window, cx))
        })
        .expect("the window is open");
    }

    /// A press on the element with this id, as a pointer does.
    fn click(cx: &mut TestAppContext, window: WindowHandle<KitRoot>, id: &str) {
        let id = id.to_string();
        cx.update_window(window.into(), move |_, window, cx| window.click(id, cx))
            .expect("the window is open");
    }

    /// Draws a frame and says whether the element with this id is on it.
    fn shows(cx: &mut TestAppContext, window: WindowHandle<KitRoot>, id: &str) -> bool {
        let id = id.to_string();
        harness::frame(cx, window, move |window| window.try_find(id).is_some())
    }

    /// Draws a frame and says whether the element with this id is disabled (None: it isn't on the frame). The kit
    /// reports disabled only for a control that is, so an enabled button reads as Some(false).
    fn disabled(cx: &mut TestAppContext, window: WindowHandle<KitRoot>, id: &str) -> Option<bool> {
        let id = id.to_string();
        harness::frame(cx, window, move |window| {
            window.try_find(id).map(|e| e.disabled() == Some(true))
        })
    }

    fn current_route(cx: &mut TestAppContext, root: &Entity<Root>) -> Route {
        root.read_with(cx, |r, _| r.route.clone())
    }

    /// An agent as the engine sends it (one of the person's own: no built-in tag).
    fn agent(id: &str, name: &str) -> Value {
        json!({
            "id": id, "projectId": null, "name": name, "title": "", "description": "", "instructions": "",
            "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "workspace",
            "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
            "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
        })
    }

    /// A chat as the engine sends it (no project, so it sits in the loose chats).
    fn chat(id: &str, title: &str) -> Value {
        json!({
            "id": id, "title": title, "createdAt": 1, "position": null, "lastAt": null, "parentId": null,
            "projectId": null, "agentIds": [], "model": "claude-cli/sonnet", "accountId": null, "effort": null,
            "access": null, "agentWorktrees": {}, "learnedUntil": 0, "preview": null,
            "resumeAt": null, "summary": "", "modelPinned": false, "visibility": "private", "people": [], "summaryUntil": 0, "worktree": null
        })
    }

    /// The lists the store reads on each load (Store::load).
    const LISTS: [&str; 9] = [
        "/api/agents",
        "/api/projects",
        "/api/chats",
        "/api/routines",
        "/api/accounts",
        "/api/preferences",
        "/api/teams",
        "/api/models",
        "/api/memories",
    ];

    /// An engine address that accepts connections and never answers. Each request it reads is recorded (its path), and
    /// the socket stays open, so no answer ever reaches the test from the network thread. Lives for the test process.
    fn silent_engine() -> (String, Arc<Mutex<Vec<String>>>) {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("a local port");
        let url = format!("http://{}", listener.local_addr().expect("the port's address"));
        let sent: Arc<Mutex<Vec<String>>> = Default::default();
        let log = sent.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let log = log.clone();
                std::thread::spawn(move || {
                    let mut stream = stream;
                    let mut head = Vec::new();
                    let mut chunk = [0u8; 1024];
                    while !head.windows(4).any(|w| w == b"\r\n\r\n") {
                        match stream.read(&mut chunk) {
                            Ok(0) | Err(_) => break,
                            Ok(n) => head.extend_from_slice(&chunk[..n]),
                        }
                    }
                    let request = String::from_utf8_lossy(&head);
                    if let Some(path) = request.split_whitespace().nth(1) {
                        log.lock().expect("the request log").push(path.to_string());
                    }
                    // Open and unanswered, for the life of the process.
                    std::mem::forget(stream);
                });
            }
        });
        (url, sent)
    }

    /// The paths requested from `from` on.
    fn requests_since(sent: &Mutex<Vec<String>>, from: usize) -> Vec<String> {
        sent.lock().expect("the request log")[from..].to_vec()
    }

    #[gpui_kit::test]
    async fn back_and_forward_in_the_title_bar_walk_the_screens_shown(cx: &mut TestAppContext) {
        let shell = shell(cx, vec![agent("a1", "Ana")]);
        let (window, root) = (shell.window, shell.root.clone());
        // Home is the first screen: nothing lies before it, so Back is dimmed and Forward has nowhere to go.
        assert_eq!(
            disabled(cx, window, "nav-back"),
            Some(true),
            "no Back on the first screen"
        );
        assert_eq!(disabled(cx, window, "nav-forward"), Some(true), "no Forward yet");
        go(cx, &shell, Route::Inbox);
        go(cx, &shell, Route::Usage { agent: None });
        assert_eq!(current_route(cx, &root), Route::Usage { agent: None });
        assert_eq!(
            disabled(cx, window, "nav-back"),
            Some(false),
            "Back has the screens before"
        );

        click(cx, window, "nav-back");
        assert_eq!(current_route(cx, &root), Route::Inbox, "Back shows the screen before");
        assert_eq!(
            disabled(cx, window, "nav-forward"),
            Some(false),
            "Forward has the screen Back left"
        );

        click(cx, window, "nav-forward");
        assert_eq!(
            current_route(cx, &root),
            Route::Usage { agent: None },
            "Forward shows it again"
        );
        assert_eq!(
            disabled(cx, window, "nav-forward"),
            Some(true),
            "nothing ahead once it is shown"
        );

        click(cx, window, "nav-back");
        click(cx, window, "nav-back");
        assert_eq!(current_route(cx, &root), Route::default(), "Back twice reaches Home");
        assert_eq!(
            disabled(cx, window, "nav-back"),
            Some(true),
            "and then nothing lies before it"
        );
    }

    /// Section 0's routes reach their screens with their parameters: each route sent is the one the window shows, and a
    /// new routine from an agent's page has no Agent field while one started elsewhere has it (parity 0.5, 0.6, 0.7, 0.9,
    /// 0.12, 0.13, 0.14, 0.16, 0.18).
    #[gpui_kit::test]
    async fn the_routes_with_parameters_are_the_ones_shown(cx: &mut TestAppContext) {
        let shell = shell(cx, vec![agent("a1", "Ana")]);
        let (window, root) = (shell.window, shell.root.clone());
        let routes = [
            Route::RoutineNew {
                slot: None,
                agent: Some("a1".into()),
            },
            Route::RoutineFlow { id: "rt1".into() },
            Route::RoutineRun {
                id: "rt1".into(),
                run: "r1".into(),
            },
            Route::Memory {
                owner: Some("agent:a1".into()),
                pages: false,
            },
            Route::Usage {
                agent: Some("a1".into()),
            },
            Route::Settings {
                section: Section::Providers,
                provider: Some("claude".into()),
                skill: None,
            },
            Route::Settings {
                section: Section::Skills,
                provider: None,
                skill: Some(SkillLanding::Zorel("note".into())),
            },
            Route::Builder {
                project_id: Some("p1".into()),
            },
            Route::Project { id: "p1".into() },
            Route::Chat {
                id: "c1".into(),
                at: Some("m1".into()),
            },
        ];
        for route in routes {
            go(cx, &shell, route.clone());
            assert_eq!(
                current_route(cx, &root),
                route,
                "the window shows the route it was sent"
            );
        }
        go(
            cx,
            &shell,
            Route::RoutineNew {
                slot: None,
                agent: Some("a1".into()),
            },
        );
        assert!(
            !shows(cx, window, "routine-agent-field"),
            "the agent is fixed: no Agent field"
        );
        go(
            cx,
            &shell,
            Route::RoutineNew {
                slot: None,
                agent: None,
            },
        );
        assert!(
            shows(cx, window, "routine-agent-field"),
            "started elsewhere: the Agent field"
        );
    }

    #[gpui_kit::test]
    async fn a_chat_agent_or_project_the_store_lacks_is_not_found_and_go_home_leaves(cx: &mut TestAppContext) {
        let shell = shell(cx, vec![agent("a1", "Ana")]);
        let window = shell.window;
        store_of(cx, &shell).update(cx, |s, cx| {
            s.chats.chats = vec![serde_json::from_value::<Chat>(chat("c1", "Alpha")).expect("a chat")];
            cx.notify();
        });
        go(
            cx,
            &shell,
            Route::Chat {
                id: "c1".into(),
                at: None,
            },
        );
        assert!(
            !shows(cx, window, "not-found-home"),
            "a chat the store holds is not Not found"
        );

        for missing in [
            Route::Chat {
                id: "gone".into(),
                at: None,
            },
            Route::Agent { id: "gone".into() },
            Route::Project { id: "gone".into() },
        ] {
            go(cx, &shell, missing.clone());
            assert!(
                shows(cx, window, "not-found-home"),
                "{missing:?} names what the store lacks"
            );
        }

        click(cx, window, "not-found-home");
        assert_eq!(
            current_route(cx, &shell.root),
            Route::Home { project_id: None },
            "Go home leaves for Home"
        );
        assert!(!shows(cx, window, "not-found-home"), "Home is not Not found");
    }

    #[gpui_kit::test]
    async fn a_failed_start_offers_try_again_and_this_computer_and_a_starting_one_does_not(cx: &mut TestAppContext) {
        globals(cx);
        let connection = engine(cx, harness::NO_ENGINE);
        connection.update(cx, |c, cx| {
            c.state = ConnectionState::Down("the engine stopped".to_string());
            cx.notify();
        });
        let (window, _root) = open(cx, &connection);
        assert!(shows(cx, window, "splash-retry"), "a failed start offers Try again");
        assert!(shows(cx, window, "splash-this-computer"), "and This computer");

        for state in [ConnectionState::Starting, ConnectionState::Reconnecting] {
            connection.update(cx, |c, cx| {
                c.state = state;
                cx.notify();
            });
            assert!(
                !shows(cx, window, "splash-retry"),
                "no Try again while the engine starts or returns"
            );
            assert!(
                !shows(cx, window, "splash-this-computer"),
                "no This computer while it starts"
            );
        }
    }

    #[gpui_kit::test]
    async fn when_the_engine_comes_back_every_list_is_read_again(cx: &mut TestAppContext) {
        let (url, sent) = silent_engine();
        globals(cx);
        let connection = engine(cx, &url);
        let (_window, root) = open(cx, &connection);
        // The engine is up: the store reads its lists.
        make_ready(cx, &connection);
        settle(cx, |_| {
            LISTS
                .iter()
                .all(|list| requests_since(&sent, 0).iter().any(|p| p == list))
        });
        assert!(
            !root.read_with(cx, |r, _| r.offline),
            "no offline mark while the engine is up"
        );

        // The engine goes away: the app marks itself offline.
        connection.update(cx, |c, cx| {
            c.state = ConnectionState::Reconnecting;
            cx.notify();
        });
        assert!(root.read_with(cx, |r, _| r.offline), "the app knows the engine is away");

        // It comes back: every list is read again.
        let before = sent.lock().expect("the request log").len();
        make_ready(cx, &connection);
        settle(cx, |_| {
            let again = requests_since(&sent, before);
            LISTS.iter().all(|list| again.iter().any(|p| p == list))
        });
        assert!(
            !root.read_with(cx, |r, _| r.offline),
            "back online once the lists are read"
        );
    }

    #[gpui_kit::test]
    async fn another_ai_on_the_first_run_opens_the_providers_settings(cx: &mut TestAppContext) {
        // No agent of the person's own yet: the first run is on screen, and its other AI is a way out to Settings.
        let shell = shell(cx, Vec::new());
        let window = shell.window;
        assert!(shows(cx, window, "onboarding-continue"), "the first run is on screen");
        // On the AIs step, "Use an API key" is the way out to Settings.
        let onboarding = shell
            .root
            .read_with(cx, |r, _| r.onboarding.clone())
            .expect("the first run");
        onboarding.update(cx, |o, cx| o.show_other_ways_for_test(cx));
        assert!(shows(cx, window, "scan-api-key"), "the first run offers an API key");
        click(cx, window, "scan-api-key");
        assert_eq!(
            current_route(cx, &shell.root),
            Route::Settings {
                section: Section::Providers,
                provider: None,
                skill: None,
            },
            "Another AI opens Settings on the providers"
        );
        let shown = shell
            .root
            .read_with(cx, |r, cx| r.settings.as_ref().map(|s| s.read(cx).section()));
        assert_eq!(
            shown,
            Some(Section::Providers),
            "and the providers section is the one shown"
        );
    }

    #[gpui_kit::test]
    async fn the_builder_from_the_first_run_opens_alone_with_back_to_the_first_run(cx: &mut TestAppContext) {
        let shell = shell(cx, Vec::new());
        let window = shell.window;
        go(cx, &shell, Route::Builder { project_id: None });
        assert!(shows(cx, window, "builder-manual"), "the Builder is on the frame");
        assert!(shows(cx, window, "first-run-back"), "with Back");
        assert!(
            !shows(cx, window, "nav-home"),
            "and no sidebar: the first run's Builder stands alone"
        );
        click(cx, window, "first-run-back");
        assert_eq!(current_route(cx, &shell.root), Route::default(), "Back goes to Home");
        assert!(shows(cx, window, "onboarding-continue"), "which is the first run again");
    }

    #[gpui_kit::test]
    async fn the_builder_once_there_is_an_agent_is_a_screen_of_the_shell(cx: &mut TestAppContext) {
        let shell = shell(cx, vec![agent("a1", "Ana")]);
        let window = shell.window;
        go(cx, &shell, Route::Builder { project_id: None });
        assert!(shows(cx, window, "builder-manual"), "the Builder is on the frame");
        assert!(shows(cx, window, "nav-home"), "with the sidebar beside it");
        assert!(
            !shows(cx, window, "first-run-back"),
            "and not as the first run's screen"
        );
    }

    /// "Skip" on the first run opens Home with no agent made, and the preference keeps the first run from coming back.
    #[gpui_kit::test]
    async fn skipping_the_first_run_opens_home_and_keeps_it_away(cx: &mut TestAppContext) {
        let shell = shell(cx, Vec::new());
        let window = shell.window;
        assert!(shows(cx, window, "onboarding-skip"), "the first run offers Skip");
        click(cx, window, "onboarding-skip");
        assert_eq!(
            current_route(cx, &shell.root),
            Route::Home { project_id: None },
            "Skip goes to Home"
        );
        assert!(!shows(cx, window, "hello-next"), "the first run is gone");
        assert!(shows(cx, window, "nav-home"), "Home is a screen of the shell");
        assert!(
            cx.update(|cx| Prefs::get(cx).first_run_skipped),
            "the preference is saved"
        );
    }

    /// With the preference kept and no agent of the person's own, the first run is not shown.
    #[gpui_kit::test]
    async fn a_skipped_first_run_is_not_shown_with_no_agents(cx: &mut TestAppContext) {
        let shell = shell(cx, Vec::new());
        let window = shell.window;
        cx.update(|cx| Prefs::update(cx, |p| p.first_run_skipped = true));
        shell.root.update(cx, |_, cx| cx.notify());
        assert!(!shows(cx, window, "hello-next"), "the first run is not on screen");
        assert!(shows(cx, window, "nav-home"), "the shell is");
    }

    /// Opening another chat while this one has unsaved text asks Save, Don't save or Cancel first (parity 4.20): Cancel
    /// stays, Don't save goes on. (Leaving for Home keeps the chat open, so nothing is lost and nothing is asked.)
    fn opening_another_chat_asks_about_an_unsaved_file_checks(cx: &mut TestAppContext) {
        let shell = shell(cx, vec![agent("a1", "Ana")]);
        let store = store_of(cx, &shell);
        store.update(cx, |s, cx| {
            s.chats.chats = serde_json::from_value(json!([chat("c1", "Ideas"), chat("c2", "Other")])).expect("chats");
            cx.notify();
        });
        go(
            cx,
            &shell,
            Route::Chat {
                id: "c1".to_string(),
                at: None,
            },
        );
        let screen = shell
            .root
            .read_with(cx, |r, _| r.chat.as_ref().map(|(_, screen)| screen.clone()))
            .expect("the chat is open");
        cx.update_window(shell.window.into(), |_, window, cx| {
            screen.update(cx, |c, cx| {
                c.open_unsaved_for_test("notes.md", "saved", "edited", window, cx)
            })
        })
        .expect("the window is open");

        let other = Route::Chat {
            id: "c2".to_string(),
            at: None,
        };
        go(cx, &shell, other.clone());
        assert!(
            cx.has_pending_prompt(),
            "the chat with an unsaved file asks before another chat opens"
        );
        assert_eq!(
            current_route(cx, &shell.root),
            Route::Chat {
                id: "c1".to_string(),
                at: None
            },
            "and is not left yet"
        );
        cx.simulate_prompt_answer(&rust_i18n::t!("common.cancel"));
        cx.run_until_parked();
        assert_eq!(
            current_route(cx, &shell.root),
            Route::Chat {
                id: "c1".to_string(),
                at: None
            },
            "Cancel stays on the chat"
        );

        go(cx, &shell, other.clone());
        cx.simulate_prompt_answer(&rust_i18n::t!("explorer.dontSave"));
        cx.run_until_parked();
        assert_eq!(current_route(cx, &shell.root), other, "Don't save opens the other chat");
    }

    #[gpui_kit::test]
    async fn opening_another_chat_asks_about_an_unsaved_file(cx: &mut TestAppContext) {
        opening_another_chat_asks_about_an_unsaved_file_checks(cx);
    }
}
