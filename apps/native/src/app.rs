// The app (spec 019): one window on gpui-kit. Starts this computer's engine (development: the server in this
// checkout, run by bun), or attaches to a running one with `--engine <url> --token <secret>`. Once the engine is up,
// the Store loads what every screen reads; the sidebar and the main area follow a Route, as the web's.
use std::path::PathBuf;

use crate::ui::button::{self as btn, Button, Variant};
use gpui_kit::assets::IconName;

use gpui_kit::{component as gpui_component, prelude::FluentBuilder, *};
use rust_i18n::t;

use crate::ui::{header::Header, space};
use crate::{
    engine::Launch,
    i18n,
    net::types::{ChatStatus, Notice},
    route::Route,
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
    /// The open chat's screen (kept while its chat is open; a new chat builds a new one).
    chat: Option<(String, Entity<ChatScreen>)>,
    inbox: Option<Entity<Inbox>>,
    home: Option<Entity<Home>>,
    agents: Option<Entity<Agents>>,
    usage: Option<Entity<crate::screens::usage::Usage>>,
    routines: Option<Entity<crate::screens::routines::Routines>>,
    memory: Option<Entity<crate::screens::memory::MemoryScreen>>,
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
    notifier: Notifier,
    /// A clicked notification sends its chat id here.
    clicked: tokio::sync::mpsc::UnboundedSender<String>,
    /// `--open <chat id>`: the chat to open once loaded (measurements, deep links).
    open_first: Option<String>,
    /// Keyboard actions (⌘K, ⌘B) dispatch from the focused element up: the root holds focus when nothing else does.
    focus: FocusHandle,
}

impl Root {
    fn new(connection: Entity<EngineConnection>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        cx.observe_in(&connection, window, |this, connection, window, cx| {
            if this.store.is_none() && matches!(connection.read(cx).state, ConnectionState::Ready) {
                this.start(window, cx);
            }
            cx.notify();
        })
        .detach();
        let (clicked, mut clicks) = tokio::sync::mpsc::unbounded_channel::<String>();
        cx.spawn_in(window, async move |this, cx| {
            while let Some(chat_id) = clicks.recv().await {
                let _ = this.update_in(cx, |this, window, cx| {
                    cx.activate(true);
                    window.activate_window();
                    this.navigate(Route::Chat { id: chat_id }, window, cx);
                });
            }
        })
        .detach();
        let focus = cx.focus_handle();
        focus.focus(window, cx);
        let open_first = flag("--open");
        let route = open_first.clone().map(|id| Route::Chat { id }).unwrap_or_default();
        Self {
            connection,
            store: None,
            route,
            chat: None,
            inbox: None,
            home: None,
            agents: None,
            usage: None,
            routines: None,
            memory: None,
            onboarding: None,
            flow: None,
            trace: None,
            agent_page: None,
            project: None,
            settings: None,
            builder: None,
            sidebar: None,
            notifier: Notifier::default(),
            clicked,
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
                this.navigate(Route::Chat { id }, window, cx);
            }
            cx.notify();
        })
        .detach();
        cx.subscribe_in(&store, window, |this, _, StatusChanged(status), window, cx| {
            this.notify_status(status, window, cx)
        })
        .detach();
        let inbox = cx.new(|cx| Inbox::new(store.clone(), cx));
        cx.subscribe_in(&inbox, window, |this, _, event: &InboxEvent, window, cx| match event {
            InboxEvent::OpenChat(id) => this.navigate(Route::Chat { id: id.clone() }, window, cx),
        })
        .detach();
        let home = cx.new(|cx| Home::new(store.clone(), window, cx));
        cx.subscribe_in(&home, window, |this, _, event: &HomeEvent, window, cx| match event {
            HomeEvent::Navigate(route) => this.navigate(route.clone(), window, cx),
        })
        .detach();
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
        cx.spawn_in(window, async move |this, cx| {
            while let Some(notice) = notices.recv().await {
                let _ = this.update_in(cx, |this, window, _| {
                    if !this.looking_at(&notice.chat_id, window) {
                        notify::show(
                            notice.title.clone(),
                            notify::notice_body(&notice),
                            notice.chat_id.clone(),
                            this.clicked.clone(),
                        );
                    }
                });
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
        cx.subscribe_in(
            &usage,
            window,
            |this, _, event: &crate::screens::usage::UsageEvent, window, cx| match event {
                crate::screens::usage::UsageEvent::Navigate(route) => this.navigate(route.clone(), window, cx),
            },
        )
        .detach();
        cx.observe(&usage, |_, _, cx| cx.notify()).detach(); // the strip holds its metric and range
        self.usage = Some(usage);
        let routines = cx.new(|cx| crate::screens::routines::Routines::new(store.clone(), cx));
        cx.subscribe_in(
            &routines,
            window,
            |this, _, event: &crate::screens::routines::RoutinesEvent, window, cx| match event {
                crate::screens::routines::RoutinesEvent::Navigate(route) => this.navigate(route.clone(), window, cx),
            },
        )
        .detach();
        cx.observe(&routines, |_, _, cx| cx.notify()).detach(); // the strip holds its view switch
        self.routines = Some(routines);
        self.sidebar = Some(sidebar);
        if let Route::Chat { id } = self.route.clone() {
            self.navigate(Route::Chat { id }, window, cx);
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
            });
        });
        palette::open(&store, on_pick, window, cx);
    }

    fn toggle_sidebar(&mut self, cx: &mut Context<Self>) {
        if let Some(sidebar) = &self.sidebar {
            sidebar.update(cx, |s, cx| s.toggle_folded(cx));
        }
    }

    pub(crate) fn navigate(&mut self, route: Route, window: &mut Window, cx: &mut Context<Self>) {
        match &route {
            Route::Chat { id } => self.open_chat(id.clone(), window, cx),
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
            Route::Memory => {
                if let Some(store) = self.store.clone() {
                    use crate::screens::memory::{MemoryEvent, MemoryScreen};
                    match &self.memory {
                        Some(m) => m.update(cx, |m, cx| m.reload(cx)),
                        None => {
                            let m = cx.new(|cx| MemoryScreen::new(store, window, cx));
                            cx.subscribe_in(&m, window, |this, _, event: &MemoryEvent, window, cx| match event {
                                MemoryEvent::Navigate(route) => this.navigate(route.clone(), window, cx),
                            })
                            .detach();
                            cx.observe(&m, |_, _, cx| cx.notify()).detach(); // the strip holds its views
                            self.memory = Some(m);
                        }
                    }
                }
            }
            Route::Routines => {
                if let Some(r) = &self.routines {
                    r.update(cx, |r, cx| r.reload(cx));
                }
            }
            Route::RoutineRun { id, run } => {
                if let Some(store) = self.store.clone() {
                    use crate::screens::routines::flow::{FlowEvent, RunTrace};
                    match &self.trace {
                        Some(t) => t.update(cx, |t, cx| t.open(id.clone(), run.clone(), cx)),
                        None => {
                            let t = cx.new(|cx| RunTrace::new(store, id.clone(), run.clone(), cx));
                            cx.subscribe_in(&t, window, |this, _, event: &FlowEvent, window, cx| match event {
                                FlowEvent::Navigate(route) => this.navigate(route.clone(), window, cx),
                            })
                            .detach();
                            cx.observe(&t, |_, _, cx| cx.notify()).detach(); // the strip holds its outcome
                            self.trace = Some(t);
                        }
                    }
                }
            }
            Route::RoutineFlow { id } => {
                if let Some(store) = self.store.clone() {
                    use crate::screens::routines::flow::{FlowEditor, FlowEvent};
                    match &self.flow {
                        Some(f) => f.update(cx, |f, cx| f.open_routine(id.clone(), cx)),
                        None => {
                            let f = cx.new(|cx| FlowEditor::new(store, id.clone(), cx));
                            cx.subscribe_in(&f, window, |this, _, event: &FlowEvent, window, cx| match event {
                                FlowEvent::Navigate(route) => this.navigate(route.clone(), window, cx),
                            })
                            .detach();
                            cx.observe(&f, |_, _, cx| cx.notify()).detach(); // the strip holds Save
                            self.flow = Some(f);
                        }
                    }
                }
            }
            Route::Usage => {
                if let Some(u) = &self.usage {
                    u.update(cx, |u, cx| u.reload(cx));
                }
            }
            Route::Settings { section } => {
                if let Some(store) = self.store.clone() {
                    let section = *section;
                    match &self.settings {
                        Some(s) => s.update(cx, |s, cx| s.open(section, cx)),
                        None => {
                            let settings = cx.new(|cx| crate::screens::settings::Settings::new(store, section, cx));
                            cx.observe(&settings, |_, _, cx| cx.notify()).detach(); // the strip follows its section
                            cx.subscribe_in(
                                &settings,
                                window,
                                |this, _, e: &crate::screens::settings::SettingsEvent, window, cx| match e {
                                    crate::screens::settings::SettingsEvent::Navigate(route) => {
                                        this.navigate(route.clone(), window, cx)
                                    }
                                },
                            )
                            .detach();
                            self.settings = Some(settings)
                        }
                    }
                }
            }
            Route::Agent { id } => {
                if let Some(store) = self.store.clone() {
                    use crate::screens::agent_page::{AgentPage, AgentPageEvent, Tab};
                    let page = cx.new(|cx| AgentPage::new(store, id.clone(), Tab::Work, window, cx));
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
                if let Some(store) = self.store.clone() {
                    use crate::screens::project::{ProjectEvent, ProjectPage};
                    match &self.project {
                        Some(page) => page.update(cx, |p, cx| p.open(id.clone(), window, cx)),
                        None => {
                            let page = cx.new(|cx| ProjectPage::new(store, id.clone(), window, cx));
                            cx.subscribe_in(&page, window, |this, _, event: &ProjectEvent, window, cx| match event {
                                ProjectEvent::Navigate(route) => this.navigate(route.clone(), window, cx),
                            })
                            .detach();
                            cx.observe(&page, |_, _, cx| cx.notify()).detach(); // the strip holds its tabs
                            self.project = Some(page);
                        }
                    }
                }
            }
            // Each visit starts a fresh conversation with the Builder.
            Route::Builder { project_id } => {
                if let Some(store) = self.store.clone() {
                    let project_id = project_id.clone();
                    let builder = cx.new(|cx| Builder::new(store, project_id, window, cx));
                    cx.subscribe_in(&builder, window, |this, _, event: &ChatEvent, window, cx| match event {
                        ChatEvent::Navigate(route) => this.navigate(route.clone(), window, cx),
                        ChatEvent::ChatWith(agent) => this.chat_with(agent.clone(), window, cx),
                    })
                    .detach();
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
        cx.subscribe_in(&screen, window, |this, _, event: &ChatEvent, window, cx| match event {
            ChatEvent::Navigate(route) => this.navigate(route.clone(), window, cx),
            ChatEvent::ChatWith(agent) => this.chat_with(agent.clone(), window, cx),
        })
        .detach();
        self.chat = Some((id, screen));
    }

    // Whether the person is looking at this chat right now (no notification then).
    fn looking_at(&self, chat_id: &str, window: &Window) -> bool {
        window.is_window_active()
            && self.route
                == (Route::Chat {
                    id: chat_id.to_string(),
                })
    }

    // A chat that starts waiting, fails or finishes while you look elsewhere (not a routine's chat: its notices tell).
    fn notify_status(&mut self, status: &ChatStatus, window: &Window, cx: &mut Context<Self>) {
        let Some(store) = self.store.clone() else { return };
        let store = store.read(cx);
        self.notifier.routine_chats = store.routines.iter().map(|r| r.chat_id.clone()).collect();
        let Some(moment) = self.notifier.moment(&status.chat_id, status.state) else {
            return;
        };
        if self.looking_at(&status.chat_id, window) {
            return;
        }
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
        notify::show(
            title.unwrap_or_else(|| t!("app.name").into_owned()),
            body,
            status.chat_id.clone(),
            self.clicked.clone(),
        );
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
        };
        if let Some(first) = self.first_run(window, cx) {
            return first;
        }
        let main: Option<AnyElement> = match &self.route {
            Route::Inbox => self.inbox.clone().map(|i| i.into_any_element()),
            Route::Chat { id } => self
                .chat
                .as_ref()
                .filter(|(open, _)| open == id)
                .map(|(_, s)| s.clone().into_any_element()),
            Route::Home { .. } => self.home.clone().map(|h| h.into_any_element()),
            Route::Agents => self.agents.clone().map(|a| a.into_any_element()),
            Route::Usage => self.usage.clone().map(|u| u.into_any_element()),
            Route::Routines => self.routines.clone().map(|r| r.into_any_element()),
            Route::Memory => self.memory.clone().map(|m| m.into_any_element()),
            Route::RoutineFlow { .. } => self.flow.clone().map(|f| f.into_any_element()),
            Route::RoutineRun { .. } => self.trace.clone().map(|t| t.into_any_element()),
            Route::Agent { .. } => self.agent_page.clone().map(|a| a.into_any_element()),
            Route::Project { .. } => self.project.clone().map(|p| p.into_any_element()),
            Route::Settings { .. } => self.settings.clone().map(|s| s.into_any_element()),
            Route::Builder { .. } => self.builder.clone().map(|b| b.into_any_element()),
        };
        // Folded, the rail is narrower than the traffic lights: the title starts after them.
        let folded = self.sidebar.as_ref().is_some_and(|s| s.read(cx).folded(cx));
        let strip = self
            .strip(cx)
            .inset(if folded { TRAFFIC_LIGHTS_W - RAIL_W } else { 0. });
        div()
            .size_full()
            .flex()
            .bg(p.bg_frame)
            .text_color(p.text)
            .text_size(px(13.5))
            .track_focus(&self.focus)
            // Faces look toward the pointer when it comes near (ui/face).
            .on_mouse_move(|event: &MouseMoveEvent, window, cx| crate::ui::face::follow(event.position, window, cx))
            .on_action(cx.listener(|this, _: &OpenPalette, window, cx| this.open_palette(window, cx)))
            .on_action(cx.listener(|this, _: &ToggleSidebar, _, cx| this.toggle_sidebar(cx)))
            .on_action(cx.listener(|this, _: &crate::shell::menus::NewChat, window, cx| {
                this.navigate(Route::Home { project_id: None }, window, cx)
            }))
            .on_action(cx.listener(|this, _: &crate::shell::menus::OpenSettings, window, cx| {
                this.navigate(
                    Route::Settings {
                        section: crate::screens::settings::Section::General,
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
                    .child(self.card(main, status, p)),
            )
            .into_any_element()
    }

    /// The first run (spec 015), before anything else while the person has no agent of their own: it fills the window
    /// (the Builder and Providers open from it as usual); once the first agent made from it exists, its ready screen.
    fn first_run(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Option<AnyElement> {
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
                .bg(p.bg_canvas)
                .text_color(p.text)
                .text_size(px(13.5))
                .child(div().h(px(crate::ui::header::HEIGHT)).flex_none())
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
        if !own.is_empty() || matches!(self.route, Route::Builder { .. } | Route::Settings { .. }) {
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
                    },
                )
                .detach();
                o
            })
            .clone();
        Some(frame(onboarding.into_any_element()))
    }

    /// The title strip in the frame above the card: what the open screen is (and, for a chat, its project and lead).
    fn strip(&self, cx: &mut Context<Self>) -> Header {
        // Agents: its action (build one with AI) sits in the strip, beside the title.
        if self.route == Route::Agents {
            return Header::new(t!("agents.title").into_owned()).trailing(
                Button::new("agents-new", t!("agents.withAi").into_owned())
                    .icon(IconName::Sparkles)
                    .variant(Variant::Primary)
                    .size(btn::Size::Sm)
                    .on_click(cx.listener(|this, _, window, cx| {
                        this.navigate(Route::Builder { project_id: None }, window, cx)
                    })),
            );
        }
        let Some(store) = self.store.as_ref().map(|s| s.read(cx)) else {
            return Header::new("");
        };
        match &self.route {
            Route::Home { .. } => Header::new(t!("nav.homeScreen").into_owned()),
            // A page's tabs sit in the strip, beside its title.
            Route::Usage => {
                let header = Header::new(t!("usage.title").into_owned());
                match &self.usage {
                    Some(usage) => header.tabs(crate::screens::usage::Usage::tabs(usage, cx)),
                    None => header,
                }
            }
            Route::Inbox => {
                let header = Header::new(t!("inbox.title").into_owned());
                match &self.inbox {
                    Some(inbox) => header.tabs(Inbox::tabs(inbox, cx)),
                    None => header,
                }
            }
            Route::Agents => unreachable!("drawn above"),
            Route::Agent { id } => {
                let header = Header::new(t!("agents.title").into_owned()).context(store.agent_name(Some(id)));
                match &self.agent_page {
                    Some(page) => header.tabs(crate::screens::agent_page::AgentPage::tabs(page, cx)),
                    None => header,
                }
            }
            Route::RoutineRun { id, .. } => {
                let name = store
                    .routines
                    .iter()
                    .find(|r| &r.id == id)
                    .map(|r| r.name.clone())
                    .unwrap_or_default();
                let header = Header::new(t!("routines.title").into_owned()).context(name);
                match &self.trace {
                    Some(t) => header.trailing(crate::screens::routines::flow::RunTrace::actions(t, cx)),
                    None => header,
                }
            }
            Route::RoutineFlow { id } => {
                let name = store
                    .routines
                    .iter()
                    .find(|r| &r.id == id)
                    .map(|r| r.name.clone())
                    .unwrap_or_default();
                let header = Header::new(t!("routines.title").into_owned()).context(name);
                match &self.flow {
                    Some(f) => header.trailing(crate::screens::routines::flow::FlowEditor::actions(f, cx)),
                    None => header,
                }
            }
            Route::Memory => {
                let header = Header::new(t!("memory.title").into_owned());
                match &self.memory {
                    Some(m) => header.tabs(crate::screens::memory::MemoryScreen::tabs(m, cx)),
                    None => header,
                }
            }
            Route::Routines => {
                let header = Header::new(t!("routines.title").into_owned());
                match &self.routines {
                    Some(routines) => {
                        let tabs = crate::screens::routines::view_switch(routines, cx);
                        let routines = routines.clone();
                        header.tabs(tabs).trailing(
                            Button::new("routines-new", t!("routines.new").into_owned())
                                .icon(IconName::Plus)
                                .variant(Variant::Primary)
                                .size(btn::Size::Sm)
                                .on_click(move |_, window, cx| {
                                    crate::screens::routines::Routines::new_dialog(&routines, None, window, cx)
                                }),
                        )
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
                let header = Header::new(name).trailing(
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
                );
                match &self.project {
                    Some(page) => header.tabs(crate::screens::project::ProjectPage::tabs(page, cx)),
                    None => header,
                }
            }
            Route::Settings { .. } => {
                let header = Header::new(t!("settings.title").into_owned());
                match &self.settings {
                    // Skills' action sits in the strip, beside the title's row.
                    Some(settings) if settings.read(cx).section() == crate::screens::settings::Section::Skills => {
                        let settings = settings.clone();
                        header.trailing(
                            Button::new("skills-new", t!("skills.new").into_owned())
                                .icon(IconName::Plus)
                                .variant(Variant::Primary)
                                .size(btn::Size::Sm)
                                .on_click(move |_, window, cx| {
                                    crate::screens::settings::Settings::new_skill_dialog(&settings, window, cx)
                                }),
                        )
                    }
                    _ => header,
                }
            }
            Route::Builder { .. } => {
                Header::new(t!("builder.title").into_owned()).context(t!("builder.subtitle").into_owned())
            }
            Route::Chat { id } => {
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
                let more: crate::ui::menu::Items = {
                    let (store, root, title, chat_id) =
                        (store_entity.clone(), root.clone(), title.clone(), chat_id.clone());
                    std::rc::Rc::new(move || {
                        let (rename_store, delete_store) = (store.clone(), store.clone());
                        let (rename_id, delete_id, title) = (chat_id.clone(), chat_id.clone(), title.clone());
                        let (root, project_id) = (root.clone(), project_id.clone());
                        crate::ui::menu::Menu::default()
                            .item(t!("common.rename").into_owned(), move |window, cx| {
                                crate::screens::chat_actions::rename(
                                    rename_store.clone(),
                                    rename_id.clone(),
                                    title.clone(),
                                    window,
                                    cx,
                                )
                            })
                            .icon(IconName::Pencil)
                            .separator()
                            .danger(t!("common.delete").into_owned(), move |window, cx| {
                                // Gone: back to Home, in the chat's project (the project stays).
                                let (root, project_id) = (root.clone(), project_id.clone());
                                let after: crate::screens::chat_actions::AfterDelete =
                                    std::rc::Rc::new(move |window, cx| {
                                        let route = Route::Home {
                                            project_id: project_id.clone(),
                                        };
                                        let _ = root.update(cx, |this, cx| this.navigate(route, window, cx));
                                    });
                                crate::screens::chat_actions::delete(
                                    delete_store.clone(),
                                    delete_id.clone(),
                                    after,
                                    window,
                                    cx,
                                )
                            })
                            .icon(IconName::Trash)
                            .build()
                    })
                };
                // ponytail: Fallbacks… (failover), pinned tabs, Run and the chat's processes come with the side
                // panel's other tabs (parity/chat.md › C).
                let side = self.chat.as_ref().map(|(_, screen)| {
                    let s = screen.read(cx);
                    (screen.clone(), s.side_open(), s.delta())
                });
                Header::new(title)
                    .context_element(project_button)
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
                    .trailing(crate::ui::menu::dropdown(
                        "chat-more",
                        Button::icon_only("chat-more-trigger", IconName::Ellipsis, t!("common.more").into_owned())
                            .variant(Variant::Ghost)
                            .size(btn::Size::Sm),
                        more,
                    ))
            }
        }
    }

    /// The canvas card the screen lives on.
    fn card(&self, main: Option<AnyElement>, status: Option<String>, p: &theme::tokens::Palette) -> Div {
        div()
            .flex_1()
            .min_h_0()
            .rounded(px(theme::tokens::RADIUS_CARD))
            .overflow_hidden()
            .bg(p.bg_canvas)
            .border_1()
            .border_color(p.border)
            .flex()
            .flex_col()
            .when_some(status, |c, s| {
                c.child(div().p(px(space::X2)).text_color(p.text_muted).child(s))
            })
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

/// Where the macOS window buttons sit: the sidebar's icon column (its 12px side + the rows' 10px), level with the
/// screen title.
const TRAFFIC_LIGHTS_X: f32 = 22.;
/// Their middle on the title strip's middle (the buttons are ~14px tall).
const TRAFFIC_LIGHTS_Y: f32 = crate::ui::header::HEIGHT / 2. - 7.;
/// How far the macOS window buttons reach from the left, and the folded rail's width.
const TRAFFIC_LIGHTS_W: f32 = 90.;
const RAIL_W: f32 = 56.;

fn flag(name: &str) -> Option<String> {
    let args: Vec<String> = std::env::args().collect();
    args.iter()
        .position(|a| a == name)
        .and_then(|i| args.get(i + 1))
        .cloned()
}

fn target() -> Target {
    match (flag("--engine"), flag("--token")) {
        (Some(url), Some(token)) => Target::Attach { url, token },
        // ponytail: development only (this checkout's server); the packaged sidecar comes with T048.
        _ => Target::Start(Launch::dev(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.."))),
    }
}

/// What outlives any window: the engine connection and the tray. Closing the window never quits (the engine keeps
/// running turns and routines); the Dock (macOS), the tray (Windows, Linux) or a second launch brings it back.
struct Shell {
    connection: Entity<EngineConnection>,
    window: Option<AnyWindowHandle>, // the kit wraps our Root in its own root view, so this stays untyped
    _tray: Option<gpui_tray::Tray>,
}

impl Global for Shell {}

/// Brings the main window forward, opening it again if it was closed.
pub fn show_window(cx: &mut App) {
    let (existing, connection) = {
        let shell = cx.global::<Shell>();
        (shell.window, shell.connection.clone())
    };
    if let Some(handle) = existing
        && handle.update(cx, |_, window, _| window.activate_window()).is_ok()
    {
        cx.activate(true);
        return;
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
        ..Default::default()
    };
    let opened = gpui_kit::open_window(options, cx, |window, cx| cx.new(|cx| Root::new(connection, window, cx)));
    match opened {
        Ok((handle, _)) => cx.global_mut::<Shell>().window = Some(handle),
        Err(e) => eprintln!("couldn't open the window: {e}"),
    }
    cx.activate(true);
}

pub fn run() {
    // One Zorel at a time: a second launch leaves (the first one is in the tray or the Dock).
    if !crate::shell::system::single() {
        return;
    }
    i18n::init();
    let target = target();
    let app = gpui_kit::application()
        .with_assets(crate::assets::Assets)
        .with_quit_mode(QuitMode::Explicit);
    app.on_reopen(show_window);
    app.run(move |cx| {
        // The kit's own component strings (it ships pt-BR) follow the same language as ours.
        rust_i18n::extend!(gpui_component);
        gpui_kit::init(cx);
        cx.set_global(crate::state::prefs::Prefs::load());
        theme::install(cx);
        #[cfg(feature = "hotreload")]
        crate::hot::install(cx);
        crate::shell::menus::install(cx);
        let connection = cx.new(|cx| EngineConnection::new(target, cx));
        let tray = crate::shell::tray::install(cx);
        cx.set_global(Shell {
            connection,
            window: None,
            _tray: tray,
        });
        cx.on_action(|_: &crate::shell::tray::OpenZorel, cx| show_window(cx));
        crate::shell::system::install(cx);
        // Opened at login on Windows: it waits in the tray.
        if !std::env::args().any(|a| a == crate::shell::system::HIDDEN) {
            show_window(cx);
        }
    });
}
