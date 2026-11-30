// Tarefas (spec 030 T011, 027 design): every task by its live state. Tabs Hoje (open tasks), Todas (plus the ones
// closed in the last 7 days) and Agendados (routines with their next run); Lista or Quadro (remembered in Prefs);
// filters by channel and agent. The live state is derived from the store (zorel_model::tasks), so it moves with the
// statuses and approvals; closing is the only write (PATCH /api/tasks/:id), and the engine's "tasks" change brings it back.
use std::rc::Rc;

use crate::ui::scene::{self, Moment};
use gpui_kit::assets::IconName;
use gpui_kit::{prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::json;
use zorel_model::prefs::TasksView;
use zorel_model::{
    crew, format,
    tasks::{self, OPEN, TaskState},
    types::Task,
};

use crate::{
    net::types::{Suggestion, SuggestionState},
    route::Route,
    runtime,
    state::{
        prefs::Prefs,
        store::{StatusChanged, Store, StoreData, TasksChanged},
    },
    theme::{self, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        face::{self, AgentFace},
        icon::{self, icon},
        layout, motion,
        nav::NavRow,
        segmented::{self, Segmented},
        select::{self, Select, SelectOption},
        space,
        task_row::{self, OpenChat},
        type_scale::{Step, TypeStep},
    },
};

/// How far back Todas and the board's Concluídas reach.
const CLOSED_DAYS: f64 = 7.;
/// The most cards a board column draws; the rest are behind "Ver todas" (the list).
const COLUMN_CAP: usize = 20;
/// How long the "columns move by themselves" hint stays after a refused drop.
const REFUSED_HINT_SECS: u64 = 4;
/// How long the "task created" notice stays.
const CREATED_TOAST_SECS: u64 = 6;

pub enum TasksEvent {
    Navigate(Route),
}

/// The chat a row opens.
/// A board column (Quadro): always this wide, empty or not.
const BOARD_COL_W: f32 = 280.;

fn to_chat(id: String) -> TasksEvent {
    TasksEvent::Navigate(Route::Chat { id, at: None })
}

impl EventEmitter<TasksEvent> for Tasks {}

impl crate::app::Screen for Tasks {
    type Event = TasksEvent;
    fn build(store: Entity<Store>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        Self::new(store, window, cx)
    }
    fn route(TasksEvent::Navigate(route): &TasksEvent) -> &Route {
        route
    }
    fn refresh(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        // The screen takes the keys (N: Nova tarefa) when it opens.
        self.focus.focus(window, cx);
        self.refresh(cx);
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Tab {
    Today,
    All,
    Scheduled,
}

const TABS: [(Tab, &str); 3] = [
    (Tab::Today, "tasks.tabs.today"),
    (Tab::All, "tasks.tabs.all"),
    (Tab::Scheduled, "tasks.tabs.scheduled"),
];

pub struct Tasks {
    store: Entity<Store>,
    tab: Tab,
    /// The chat the list is narrowed to (the channel filter); None: every one.
    channel: Option<String>,
    agent: Option<String>,
    /// The open suggestions from the person's own connector accounts (GET /api/suggestions), shown on Hoje.
    suggestions: Vec<Suggestion>,
    /// Iniciar could not start one (shown under the section until the next try).
    suggest_failed: bool,
    /// A card is being dragged on the board: whether it comes from Concluídas (None: no drag).
    drag_from: Option<bool>,
    /// The last refused drop: the card that springs back, and a count that replays its spring and times the hint.
    refused: Option<(String, u32)>,
    /// The screen's own focus: N opens Nova tarefa only when it holds it (not in a field or a dialog).
    focus: FocusHandle,
    /// The last task made by hand, and a count that times its notice.
    created: Option<(Task, u32)>,
}

/// A card being dragged on the board: the task and whether it comes from Concluídas.
#[derive(Clone)]
struct Dragged {
    id: String,
    title: String,
    closed: bool,
}

impl Render for Dragged {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.paint(window, cx))
    }
}

impl Dragged {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn paint(&mut self, window: &mut Window, _: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        layout::card(p)
            .w(px(BOARD_COL_W))
            .p(px(space::X3))
            .type_size(Step::Body)
            .child(self.title.clone())
    }
}

impl Tasks {
    pub fn new(store: Entity<Store>, _: &mut Window, cx: &mut Context<Self>) -> Self {
        cx.observe(&store, |_, _, cx| cx.notify()).detach();
        cx.subscribe(&store, |_, _, _: &StatusChanged, cx| cx.notify()).detach();
        cx.subscribe(&store, |this, _, _: &TasksChanged, cx| this.load_suggestions(cx))
            .detach();
        Self {
            store,
            tab: Tab::Today,
            channel: None,
            agent: None,
            suggestions: Vec::new(),
            suggest_failed: false,
            drag_from: None,
            refused: None,
            focus: cx.focus_handle(),
            created: None,
        }
    }

    /// Nova tarefa: the dialog, from the Canal filter's channel; `start` is Começar agora.
    fn new_task(&mut self, start: bool, window: &mut Window, cx: &mut Context<Self>) {
        let view = cx.entity().downgrade();
        let created: crate::screens::task_new::Created = Rc::new(move |task, _, cx| {
            let _ = view.update(cx, |this, cx| this.created(task, cx));
        });
        crate::screens::task_new::open(self.store.clone(), self.channel.clone(), start, created, window, cx);
    }

    /// The notice after a task was made: "started" with Abrir (its chat), or "added to Na fila" with Iniciar. It goes
    /// by itself; nothing navigates unasked.
    fn created(&mut self, task: Task, cx: &mut Context<Self>) {
        let n = self.created.as_ref().map_or(0, |(_, n)| n + 1);
        self.created = Some((task, n));
        self.store.update(cx, |s, cx| s.reload_tasks(cx));
        cx.notify();
        cx.spawn(async move |this, cx| {
            cx.background_executor()
                .timer(std::time::Duration::from_secs(CREATED_TOAST_SECS))
                .await;
            let _ = this.update(cx, |this, cx| {
                if this.created.as_ref().is_some_and(|(_, at)| *at == n) {
                    this.created = None;
                    cx.notify();
                }
            });
        })
        .detach();
    }

    fn created_toast(&self, p: &Palette, cx: &mut Context<Self>) -> Option<Div> {
        let (task, _) = self.created.clone()?;
        let (text, action) = match task.task_chat_id {
            Some(chat) => (
                t!("tasks.new.started").into_owned(),
                Button::new("task-created-open", t!("tasks.new.open").into_owned()).on_click(cx.listener(
                    move |this, _, _, cx| {
                        this.created = None;
                        cx.emit(to_chat(chat.clone()));
                    },
                )),
            ),
            None => (
                t!("tasks.new.planned").into_owned(),
                Button::new("task-created-start", t!("tasks.begin").into_owned()).on_click(cx.listener(
                    move |this, _, _, cx| {
                        this.created = None;
                        crate::ui::task_row::start(&this.store, &task.id, cx);
                        cx.notify();
                    },
                )),
            ),
        };
        Some(layout::toast(p, text, action))
    }

    /// The primary "Nova tarefa" button (the top bar and the empty state).
    fn new_button(id: &'static str, cx: &mut Context<Self>) -> Button {
        Button::new(id, t!("tasks.new.button").into_owned())
            .icon(IconName::Plus)
            .variant(Variant::Primary)
            .size(Size::Sm)
            .on_click(cx.listener(|this, _, window, cx| this.new_task(true, window, cx)))
    }

    /// Reads the tasks and the suggestions again (the screen was opened).
    pub fn refresh(&mut self, cx: &mut Context<Self>) {
        self.store.update(cx, |s, cx| s.reload_tasks(cx));
        self.load_suggestions(cx);
    }

    fn load_suggestions(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Vec<Suggestion>>("/api/suggestions").await }).await;
            if let Ok(Ok(all)) = got {
                let _ = this.update(cx, |this, cx| {
                    this.suggestions = all.into_iter().filter(|s| s.state == SuggestionState::Open).collect();
                    cx.notify();
                });
            }
        })
        .detach();
    }

    /// Iniciar: the agent used last takes it in a new private channel, which opens. A refusal says so.
    fn start_suggestion(&mut self, id: String, cx: &mut Context<Self>) {
        let store = self.store.read(cx);
        let callable: Vec<&str> = crew::callable(&store.agents, None)
            .iter()
            .map(|a| a.id.as_str())
            .collect();
        let chats: Vec<&_> = store.chats.chats.iter().collect();
        let Some(agent) = crew::last_used(&chats, &callable) else {
            self.suggest_failed = true;
            cx.notify();
            return;
        };
        self.suggest_failed = false;
        let http = store.http.clone();
        let path = format!("/api/suggestions/{id}/start");
        cx.spawn(async move |this, cx| {
            let body = json!({ "agentId": agent });
            let got = runtime::spawn(async move { http.post::<_, serde_json::Value>(&path, &body).await }).await;
            let _ = this.update(cx, |this, cx| {
                match got
                    .ok()
                    .and_then(Result::ok)
                    .and_then(|v| v["chatId"].as_str().map(str::to_string))
                {
                    Some(chat) => {
                        this.suggestions.retain(|s| s.id != id);
                        this.store.update(cx, |s, cx| {
                            s.reload_chats(cx);
                            s.reload_tasks(cx);
                        });
                        cx.emit(to_chat(chat));
                    }
                    None => this.suggest_failed = true,
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// Ocultar: it never comes back. Gone from the list at once; read again if the engine refused.
    fn hide_suggestion(&mut self, id: String, cx: &mut Context<Self>) {
        self.suggestions.retain(|s| s.id != id);
        cx.notify();
        let http = self.store.read(cx).http.clone();
        let path = format!("/api/suggestions/{id}/hide");
        cx.spawn(async move |this, cx| {
            let done = runtime::spawn(async move { http.post::<_, serde_json::Value>(&path, &json!({})).await }).await;
            if !matches!(done, Ok(Ok(_))) {
                let _ = this.update(cx, |this, cx| this.load_suggestions(cx));
            }
        })
        .detach();
    }

    /// "Com base na sua atividade": one row per suggestion (its service's tile, the title, where it came from and why),
    /// Ocultar and Iniciar. Only on Hoje.
    fn suggestions_section(&self, p: &Palette, cx: &mut Context<Self>) -> Option<AnyElement> {
        if self.tab != Tab::Today || self.suggestions.is_empty() {
            return None;
        }
        // A suggestion past its expiry is hidden here, on render; the engine drops it on the next read. No timer.
        let now = format::now_ms();
        let live: Vec<&Suggestion> = self
            .suggestions
            .iter()
            .filter(|s| !suggestion_expired(s, now))
            .collect();
        if live.is_empty() {
            return None;
        }
        let rows: Vec<AnyElement> = live
            .into_iter()
            .map(|s| {
                let (start, hide) = (s.id.clone(), s.id.clone());
                let actions = div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .child(
                        Button::new(
                            SharedString::from(format!("suggest-hide-{}", s.id)),
                            t!("tasks.suggestHide").into_owned(),
                        )
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(cx.listener(move |this, _, _, cx| this.hide_suggestion(hide.clone(), cx))),
                    )
                    .child(
                        Button::new(
                            SharedString::from(format!("suggest-start-{}", s.id)),
                            t!("tasks.suggestStart").into_owned(),
                        )
                        .size(Size::Sm)
                        .on_click(cx.listener(move |this, _, _, cx| this.start_suggestion(start.clone(), cx))),
                    );
                NavRow::new(SharedString::from(format!("suggestion-{}", s.id)), s.title.clone())
                    .in_card()
                    .emphasis(true)
                    .leading(suggestion_mark(s, p))
                    .detail(suggestion_detail(s, now), None)
                    .trailing(actions)
                    .into_any_element()
            })
            .collect();
        let failed = self.suggest_failed.then(|| {
            div()
                .px(px(space::X1))
                .type_size(Step::Small)
                .text_color(p.danger)
                .child(t!("tasks.suggestFailed").into_owned())
        });
        Some(
            task_row::group(
                p,
                t!("tasks.suggestions").into_owned(),
                rows.len(),
                Some(t!("tasks.suggestionsNote").into_owned()),
                None,
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X2))
                    .child(layout::rows(p).children(rows))
                    .children(failed),
            )
            .into_any_element(),
        )
    }

    /// Hoje / Todas / Agendados, for the window's strip.
    pub fn tabs(tasks: &Entity<Self>, cx: &App) -> Segmented {
        let selected = TABS.iter().position(|(t, _)| *t == tasks.read(cx).tab).unwrap_or(0);
        let labels = TABS.iter().map(|(_, key)| t!(*key).into_owned().into()).collect();
        let view = tasks.downgrade();
        let pick: segmented::OnPick = Rc::new(move |ix, _, cx| {
            let _ = view.update(cx, |this, cx| {
                this.tab = TABS[ix].0;
                cx.notify();
            });
        });
        Segmented::new("tasks-tab", t!("tasks.title").into_owned(), labels, selected, pick).quiet()
    }

    fn keeps(&self, task: &Task) -> bool {
        self.channel.as_ref().is_none_or(|c| *c == task.chat_id)
            && self.agent.as_ref().is_none_or(|a| *a == task.agent_id)
    }

    /// The open tasks the filters keep, each with its live state.
    fn open(&self, store: &StoreData) -> Vec<(Task, TaskState)> {
        store
            .tasks
            .iter()
            .filter(|t| self.keeps(t))
            .map(|t| (t.clone(), tasks::state(t, &store.approvals, &store.chats.statuses)))
            .collect()
    }

    /// The tasks closed in the last 7 days that the filters keep, newest first (the engine's order).
    fn closed(&self, store: &StoreData) -> Vec<Task> {
        let since = format::now_ms() - CLOSED_DAYS * 86_400_000.;
        store
            .closed_tasks
            .iter()
            .filter(|t| self.keeps(t) && t.closed_at.unwrap_or(t.updated_at) >= since)
            .cloned()
            .collect()
    }

    fn opener(cx: &Context<Self>) -> OpenChat {
        task_row::opener(cx.entity().downgrade(), to_chat)
    }

    /// Revisar and ✓ (Sua vez), Ver pedido (Precisa de você): the row's actions for its state.
    fn actions(&self, task: &Task, state: TaskState, cx: &Context<Self>) -> Vec<AnyElement> {
        task_row::actions("task", task, state, &Self::opener(cx), Some(self.store.clone()))
    }
}

impl Render for Tasks {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl Tasks {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let board = Prefs::get(cx).tasks_view == TasksView::Board && self.tab != Tab::Scheduled;
        let body = match self.tab {
            Tab::Scheduled => self.scheduled(p, window, cx),
            _ if board => self.board(p, cx),
            _ => self.list(p, window, cx),
        };
        let filters = (self.tab != Tab::Scheduled).then(|| self.filters(p, cx));
        let suggestions = self.suggestions_section(p, cx);
        let column = div()
            .w_full()
            .when(!board, |d| d.max_w(px(layout::PAGE_W)).mx_auto())
            // The board fills the window: its columns scroll inside it, so the filters stay where they are.
            .when(board, |d| d.h_full())
            .px(px(space::X6))
            .py(px(space::X8))
            .flex()
            .flex_col()
            .gap(px(space::X5))
            .children(filters)
            .child(body)
            .children(suggestions);
        let toast = self.created_toast(p, cx);
        div()
            .id("tasks-screen")
            .relative()
            .size_full()
            .track_focus(&self.focus)
            .on_key_down(cx.listener(|this, e: &KeyDownEvent, window, cx| {
                let m = &e.keystroke.modifiers;
                let plain = !(m.control || m.alt || m.platform || m.function);
                if e.keystroke.key == "n" && plain && this.focus.is_focused(window) {
                    cx.stop_propagation();
                    this.new_task(true, window, cx);
                }
            }))
            .child(div().id("tasks").size_full().overflow_y_scroll().child(column))
            .children(toast)
    }

    /// Canal and Agente, then how many are open and Lista / Quadro.
    fn filters(&self, p: &Palette, cx: &mut Context<Self>) -> Div {
        let store = self.store.read(cx);
        let all = SelectOption {
            id: String::new(),
            label: t!("tasks.filter.everyone").into_owned().into(),
            ..Default::default()
        };
        let mut channels = vec![all.clone()];
        let mut agents = vec![all];
        for task in store.tasks.iter().chain(&store.closed_tasks) {
            if !channels.iter().any(|o| o.id == task.chat_id) {
                channels.push(SelectOption {
                    id: task.chat_id.clone(),
                    label: format!("# {}", task.chat_title).into(),
                    ..Default::default()
                });
            }
            if !agents.iter().any(|o| o.id == task.agent_id) {
                agents.push(SelectOption {
                    id: task.agent_id.clone(),
                    label: store.agent_name(Some(&task.agent_id)).into(),
                    mark: select::Mark::Face(store.tone(Some(&task.agent_id))),
                    ..Default::default()
                });
            }
        }
        let open = store.tasks.iter().filter(|t| self.keeps(t)).count();
        let view = cx.entity().downgrade();
        let pick = |agent: bool| -> select::OnPick {
            let view = view.clone();
            Rc::new(move |id, _, cx| {
                let id = (!id.is_empty()).then(|| id.to_string());
                let _ = view.update(cx, |this, cx| {
                    if agent {
                        this.agent = id;
                    } else {
                        this.channel = id;
                    }
                    cx.notify();
                });
            })
        };
        let board = Prefs::get(cx).tasks_view == TasksView::Board;
        let views: segmented::OnPick = Rc::new(|ix, _, cx| {
            Prefs::update(cx, |p| {
                p.tasks_view = if ix == 1 { TasksView::Board } else { TasksView::List }
            })
        });
        let switch = Segmented::new(
            "tasks-view",
            t!("tasks.view.name").into_owned(),
            vec![
                t!("tasks.view.list").into_owned().into(),
                t!("tasks.view.board").into_owned().into(),
            ],
            usize::from(board),
            views,
        )
        .icons(vec![IconName::List, IconName::LayoutGrid]);
        div()
            .flex()
            .items_center()
            .gap(px(space::X2))
            .child(
                Select::new(
                    "tasks-channel",
                    t!("tasks.filter.channel").into_owned(),
                    channels,
                    self.channel.clone().unwrap_or_default(),
                    pick(false),
                )
                .pill()
                .prefix(IconName::Hash)
                .lead(format!("{}:", t!("tasks.filter.channel"))),
            )
            .child(
                Select::new(
                    "tasks-agent",
                    t!("tasks.filter.agent").into_owned(),
                    agents,
                    self.agent.clone().unwrap_or_default(),
                    pick(true),
                )
                .pill()
                .lead(format!("{}:", t!("tasks.filter.agent"))),
            )
            .child(div().flex_1())
            .child(
                div()
                    .type_size(Step::Small)
                    .tabular_nums()
                    .text_color(p.text_muted)
                    .child(match self.suggestions.len() {
                        0 => zorel_model::i18n::tn("tasks.open", open as i64),
                        n if self.tab == Tab::Today => format!(
                            "{} · {}",
                            zorel_model::i18n::tn("tasks.open", open as i64),
                            zorel_model::i18n::tn("tasks.suggestionCount", n as i64)
                        ),
                        _ => zorel_model::i18n::tn("tasks.open", open as i64),
                    }),
            )
            .child(switch)
            .child(Self::new_button("tasks-new", cx))
    }

    /// The list: one card of rows per state that has any, in priority order; Todas adds the closed ones.
    fn list(&self, p: &Palette, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let store = self.store.read(cx);
        let open = self.open(store);
        let closed = if self.tab == Tab::All {
            self.closed(store)
        } else {
            Vec::new()
        };
        // Suggestions on Hoje are something to show: the empty state would say there is nothing.
        let suggested = self.tab == Tab::Today && !self.suggestions.is_empty();
        if open.is_empty() && closed.is_empty() && suggested {
            return div().into_any_element();
        }
        if open.is_empty() && closed.is_empty() {
            return if store.loaded {
                scene::empty(
                    "tasks-empty",
                    Moment::AllClear,
                    t!("tasks.empty").into_owned(),
                    Some(t!("tasks.emptyDesc").into_owned().into()),
                    window,
                    cx,
                )
                .child(Self::new_button("tasks-empty-new", cx))
                .into_any_element()
            } else {
                crate::ui::skeleton::rows("tasks-sk", 3, window, cx).into_any_element()
            };
        }
        let opener = Self::opener(cx);
        let mut groups: Vec<Div> = Vec::new();
        for state in OPEN {
            let rows: Vec<AnyElement> = open
                .iter()
                .filter(|(_, s)| *s == state)
                .map(|(task, s)| {
                    let store = self.store.read(cx);
                    task_row::row(p, task, *s, store, self.actions(task, *s, cx), opener.clone()).into_any_element()
                })
                .collect();
            if rows.is_empty() {
                continue;
            }
            let note = (state == TaskState::Yours).then(|| t!("tasks.yoursNote").into_owned());
            groups.push(task_row::group(
                p,
                t!(format!("tasks.group.{}", state.key())).into_owned(),
                rows.len(),
                note,
                None,
                layout::rows(p).children(rows),
            ));
        }
        if !closed.is_empty() {
            let store = self.store.read(cx);
            let rows: Vec<AnyElement> = closed
                .iter()
                .map(|task| {
                    task_row::row(p, task, TaskState::Done, store, Vec::new(), opener.clone()).into_any_element()
                })
                .collect();
            groups.push(task_row::group(
                p,
                t!("tasks.group.done").into_owned(),
                rows.len(),
                None,
                None,
                layout::rows(p).children(rows),
            ));
        }
        div()
            .flex()
            .flex_col()
            .gap(px(space::X5))
            .children(groups)
            .into_any_element()
    }

    /// The board: a column per open state and Concluídas; every one shows at full width, an empty one with a dashed
    /// "Nenhuma tarefa". Cards move only to and from Concluídas (the live columns follow what the agents do): while a card is dragged
    /// the column that takes it is outlined and the others dim with "Muda sozinha"; a drop on one of those springs the
    /// card back and shows why for a few seconds. A column draws at most 20 cards, then "Ver todas" (the list).
    fn board(&mut self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        if !cx.has_active_drag() {
            self.drag_from = None;
        }
        let drag_from = self.drag_from;
        let refused = self.refused.clone();
        let store = self.store.read(cx);
        let open = self.open(store);
        let closed = self.closed(store);
        let opener = Self::opener(cx);
        let view = cx.entity().downgrade();
        let mut columns: Vec<AnyElement> = Vec::new();
        for state in OPEN.into_iter().chain([TaskState::Done]) {
            let done = state == TaskState::Done;
            let tasks: Vec<(&Task, TaskState)> = if done {
                closed.iter().map(|t| (t, state)).collect()
            } else {
                open.iter().filter(|(_, s)| *s == state).map(|(t, s)| (t, *s)).collect()
            };
            let total = tasks.len();
            let cards: Vec<AnyElement> = tasks
                .into_iter()
                .take(COLUMN_CAP)
                .map(|(t, s)| {
                    let card = card(p, t, s, store, &opener, &view);
                    match &refused {
                        Some((id, n)) if *id == t.id => motion::enter(
                            card,
                            SharedString::from(format!("task-back-{id}-{n}")),
                            motion::SLIDE_MS,
                            8.,
                        ),
                        _ => card.into_any_element(),
                    }
                })
                .collect();
            let id = SharedString::from(format!("tasks-col-{}", state.key()));
            let title = t!(format!("tasks.group.{}", state.key())).into_owned();
            // While dragging: this column takes the card (outlined) or moves by itself (dimmed).
            let takes = drag_from.map(|from| from != done);
            let column = {
                div()
                    .id(id)
                    .flex_none()
                    .w(px(BOARD_COL_W))
                    .h_full()
                    .min_h_0()
                    .overflow_y_scroll()
                    .flex()
                    .flex_col()
                    .gap(px(space::X2))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X2))
                            .px(px(space::X1))
                            .child(task_row::state_dot(p, state))
                            .child(
                                div()
                                    .type_size(Step::Small)
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .text_color(p.text_muted)
                                    .child(title),
                            )
                            .child(layout::count_pill(p, total))
                            // Na fila alone takes a new task by hand: planned, Começar agora off.
                            .when(state == TaskState::Queued, |d| {
                                d.child(
                                    div().ml_auto().child(
                                        Button::icon_only(
                                            "tasks-col-queued-new",
                                            IconName::Plus,
                                            t!("tasks.new.addQueued").into_owned(),
                                        )
                                        .variant(Variant::Ghost)
                                        .size(Size::Sm)
                                        .on_click(cx.listener(|this, _, window, cx| this.new_task(false, window, cx))),
                                    ),
                                )
                            })
                            .when(takes == Some(false), |d| {
                                d.child(
                                    div()
                                        .ml_auto()
                                        .type_size(Step::Small)
                                        .text_color(p.text_muted)
                                        .child(t!("tasks.movesAlone").into_owned()),
                                )
                            }),
                    )
                    .children(cards)
                    .when(total == 0, |d| {
                        d.child(
                            div()
                                .py(px(space::X5))
                                .flex()
                                .justify_center()
                                .rounded(px(crate::theme::tokens::RADIUS_CARD))
                                .border_1()
                                .border_dashed()
                                .border_color(p.border)
                                .type_size(Step::Small)
                                .text_color(p.text_dim)
                                .child(t!("tasks.columnEmpty").into_owned()),
                        )
                    })
                    .when(total > COLUMN_CAP, |d| {
                        d.child(
                            Button::new(
                                SharedString::from(format!("tasks-see-all-{}", state.key())),
                                t!("tasks.seeAll").into_owned(),
                            )
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .on_click(cx.listener(move |this, _, _, cx| {
                                this.tab = if done { Tab::All } else { this.tab };
                                Prefs::update(cx, |p| p.tasks_view = TasksView::List);
                            })),
                        )
                    })
            };
            // Concluídas takes an open card (close it); the open columns take a closed one (reopen it).
            let accent = p.success;
            let view = view.clone();
            let column = column
                .rounded(px(crate::theme::tokens::RADIUS_CARD))
                .when(takes == Some(true), |d| {
                    d.border_1().border_dashed().border_color(accent)
                })
                .when(takes == Some(false), |d| d.opacity(0.5))
                .on_drop(move |d: &Dragged, _, cx| {
                    let _ = view.update(cx, |this, cx| {
                        this.drag_from = None;
                        if d.closed != done {
                            this.store
                                .update(cx, |s, cx| s.close_task(&d.id, done.then_some("done"), cx));
                        } else if !done {
                            this.refuse(d.id.clone(), cx);
                        }
                        cx.notify();
                    });
                });
            columns.push(column.into_any_element());
        }
        let hint = refused.is_some().then(|| {
            div()
                .type_size(Step::Small)
                .text_color(p.text_muted)
                .child(t!("tasks.dropRefused").into_owned())
        });
        // The board takes the height left under the filters: the row scrolls sideways, each column scrolls down.
        div()
            .flex()
            .flex_col()
            .flex_1()
            .min_h_0()
            .gap(px(space::X2))
            .children(hint)
            .child(
                // The row is the scroller itself (as the browser's tab strip is): its columns are wider than it.
                div()
                    .id("tasks-board")
                    .flex()
                    .items_stretch()
                    .flex_1()
                    .min_h_0()
                    .w_full()
                    .gap(px(space::X3))
                    .pb(px(space::X2))
                    .overflow_x_scroll()
                    .children(columns),
            )
            .into_any_element()
    }

    /// A drop on a column that moves by itself: the card springs back and the hint shows for a few seconds.
    fn refuse(&mut self, id: String, cx: &mut Context<Self>) {
        let n = self.refused.as_ref().map_or(0, |(_, n)| n + 1);
        self.refused = Some((id, n));
        cx.spawn(async move |this, cx| {
            cx.background_executor()
                .timer(std::time::Duration::from_secs(REFUSED_HINT_SECS))
                .await;
            let _ = this.update(cx, |this, cx| {
                if this.refused.as_ref().is_some_and(|(_, at)| *at == n) {
                    this.refused = None;
                    cx.notify();
                }
            });
        })
        .detach();
    }

    /// Agendados: the routines that will run, soonest first, with their next run.
    fn scheduled(&self, p: &Palette, window: &Window, cx: &mut Context<Self>) -> AnyElement {
        let store = self.store.read(cx);
        let mut routines: Vec<_> = store.routines.iter().filter(|r| r.enabled).collect();
        routines.sort_by(|a, b| {
            a.next_run_at
                .unwrap_or(f64::INFINITY)
                .total_cmp(&b.next_run_at.unwrap_or(f64::INFINITY))
        });
        if routines.is_empty() {
            return scene::empty(
                "tasks-scheduled-empty",
                Moment::Clock,
                t!("tasks.scheduledEmpty").into_owned(),
                None,
                window,
                cx,
            )
            .into_any_element();
        }
        let (now, l) = (format::now_ms(), format::lang());
        let rows: Vec<AnyElement> = routines
            .into_iter()
            .map(|r| {
                let when = match r.next_run_at {
                    Some(at) => t!("tasks.nextRun", when = format::time(at, now, l)).into_owned(),
                    None => t!("tasks.noNext").into_owned(),
                };
                let chat = r.chat_id.clone();
                let view = cx.entity().downgrade();
                NavRow::new(SharedString::from(format!("task-routine-{}", r.id)), r.name.clone())
                    .in_card()
                    .emphasis(true)
                    .leading(
                        AgentFace::new(
                            SharedString::from(format!("routine-face-{}", r.id)),
                            store.tone(Some(&r.agent_id)),
                        )
                        .size(face::FACE_M),
                    )
                    .detail(format!("{} · {when}", store.agent_name(Some(&r.agent_id))), None)
                    .trailing(icon(IconName::AlarmClock, icon::MD).text_color(p.text_muted))
                    .on_click(move |_, _, cx| {
                        let _ = view.update(cx, |_, cx| cx.emit(to_chat(chat.clone())));
                    })
                    .into_any_element()
            })
            .collect();
        layout::rows(p).children(rows).into_any_element()
    }
}

/// A board card: the face and the agent, the title, the meta line; a click opens its chat, a drag closes or reopens it.
fn card(
    p: &Palette,
    task: &Task,
    state: TaskState,
    store: &StoreData,
    open: &OpenChat,
    view: &WeakEntity<Tasks>,
) -> Stateful<Div> {
    let chat = tasks::work_chat(task).to_string();
    let open = open.clone();
    let dragged = Dragged {
        id: task.id.clone(),
        title: task.title.to_string(),
        closed: state == TaskState::Done,
    };
    layout::card(p)
        .id(SharedString::from(format!("task-card-{}", task.id)))
        .p(px(space::X3))
        .flex()
        .flex_col()
        .gap(px(space::X1_5))
        .cursor_pointer()
        .hover(|s| s.bg(p.bg_control_hover))
        .child(
            div()
                .flex()
                .items_center()
                .gap(px(space::X2))
                .child(task_row::face(task, store).size(face::FACE_S))
                .child(
                    div()
                        .type_size(Step::Small)
                        .text_color(p.text_secondary)
                        .child(store.agent_name(Some(&task.agent_id))),
                ),
        )
        .child(div().type_size(Step::Body).line_clamp(2).child(task.title.to_string()))
        .child(
            div()
                .type_size(Step::Small)
                .text_color(p.text_muted)
                .truncate()
                .child(task_row::meta(task, state, store)),
        )
        .on_click(move |_, window, cx| open(chat.clone(), window, cx))
        .on_drag(dragged, {
            let view = view.clone();
            move |d, _, _, cx| {
                // The board learns a drag began: it outlines the column that takes the card and dims the rest.
                let from = d.closed;
                let _ = view.update(cx, |this, cx| {
                    this.drag_from = Some(from);
                    cx.notify();
                });
                cx.new(|_| d.clone())
            }
        })
}

/// What a suggestion's `kind` looks like: its own icon in place of its service's tile. A kind not listed keeps the tile.
const KIND_ICONS: &[(&str, IconName)] = &[
    ("meeting_soon", IconName::Calendar),
    ("meeting_ended", IconName::Calendar),
];

fn suggestion_mark(s: &Suggestion, p: &Palette) -> AnyElement {
    let kind = s.kind.as_deref().unwrap_or_default();
    match KIND_ICONS.iter().find(|(k, _)| *k == kind) {
        Some((_, name)) => div()
            .flex()
            .flex_none()
            .items_center()
            .justify_center()
            .size(px(crate::theme::tokens::SUGGEST_MARK))
            .rounded(px(crate::theme::tokens::SUGGEST_MARK_RADIUS))
            .bg(p.bg_control)
            .child(icon(*name, icon::MD).text_color(p.text_muted))
            .into_any_element(),
        None => crate::screens::settings::connectors::mark_named(&s.connector, crate::theme::tokens::SUGGEST_MARK),
    }
}

fn suggestion_expired(s: &Suggestion, now: f64) -> bool {
    s.expires_at.is_some_and(|at| at <= now)
}

/// "Google Calendar · detail", then how long it stays: "some em 12 min" under an hour, "até 14:00" otherwise.
fn suggestion_detail(s: &Suggestion, now: f64) -> String {
    let mut parts = vec![s.connector.clone()];
    if !s.detail.is_empty() {
        parts.push(s.detail.clone());
    }
    if let Some(at) = s.expires_at {
        let minutes = ((at - now) / 60_000.).ceil() as i64;
        parts.push(if minutes < 60 {
            t!("tasks.suggestSoon", minutes = minutes).into_owned()
        } else {
            t!("tasks.suggestUntil", time = format::clock(at, format::lang())).into_owned()
        });
    }
    parts.join(" · ")
}

#[cfg(test)]
mod tests {
    use core::prelude::v1::test;

    use gpui_kit::{AppContext as _, TestAppContext, base::Root, test::TestWindowExt as _};
    use serde_json::json;

    use super::{Tasks, suggestion_detail, suggestion_expired};
    use crate::{net::types::Task, screens::home::harness};

    fn task(id: &str, outcome: Option<&str>) -> Task {
        harness::wire(json!({
            "id": id, "chatId": "c1", "taskChatId": format!("tc-{id}"), "agentId": "a1", "byAgentId": null,
            "title": format!("Task {id}"), "closed": null, "outcome": outcome, "projectId": null, "chatTitle": "launch",
            "createdAt": 1.0, "updatedAt": 1.0, "closedAt": null
        }))
    }

    #[gpui_kit::test]
    async fn a_task_in_your_turn_offers_review_and_mark_done(cx: &mut TestAppContext) {
        harness::globals(cx);
        let store = harness::store(cx);
        store.update(cx, |s, cx| {
            s.tasks = vec![task("t1", Some("done")), task("t2", None)];
            s.loaded = true;
            cx.notify();
        });
        let window = cx.update(|cx| {
            let store = store.clone();
            let (window, _) = gpui_kit::open_window(harness::options(), cx, move |window, cx| {
                cx.new(|cx| Tasks::new(store, window, cx))
            })
            .expect("the window opens");
            window.downcast::<Root>().expect("the window's root")
        });
        let drawn = harness::frame(cx, window, |w| {
            (
                w.try_find("task-review-t1").is_some(),
                w.try_find("task-done-t1").is_some(),
                w.try_find("task-row-t2").is_some(),
                w.try_find("task-review-t2").is_some(),
            )
        });
        assert_eq!(
            drawn,
            (true, true, true, false),
            "only the Sua vez row carries Revisar and ✓"
        );
    }

    #[test]
    fn a_suggestion_expires_by_its_expiry_time() {
        let s: crate::net::types::Suggestion = harness::wire(json!({
            "id": "s1", "connector": "Google Calendar", "kind": "meeting_soon", "expiresAt": 1000.0,
            "title": "Standup at 10:00", "detail": "", "state": "open", "taskId": null, "createdAt": 1.0
        }));
        assert!(!suggestion_expired(&s, 999.));
        assert!(suggestion_expired(&s, 1000.));
        assert!(suggestion_detail(&s, 1000. - 5. * 60_000.).starts_with("Google Calendar · "));
    }
}
