// Routines (the web app's src/features/routines.tsx): every agent's work that runs by itself, as an agenda: what runs
// today, tomorrow and the days after (each row with its time and the agent), then what runs when something happens,
// only on demand, and what is off. Each row: Run now, ⋯ (its chat, history, its agent, delete) and on/off. New
// routines in a dialog: the agent, a name, what to do and when (weekly at a time, when the day starts, or by hand).
// ponytail: no week view nor flow editor yet (the web's spec 013 canvas); a routine made here runs its one prompt.
use std::rc::Rc;

use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::{Value, json};

pub mod flow;
mod runs;
mod sheet;
mod week;

pub(super) use sheet::when_of;
pub use week::view_switch;

use runs::delete_dialog;

use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    net::types::{McpServer, Routine, RoutineLastStatus},
    route::Route,
    runtime,
    state::store::{Method, Store},
    theme,
    ui::{
        Action,
        button::{Button, Size},
        face::AgentFace,
        long_list::{CardEnds, LongList, card_row, keyed},
        menu::{self, Menu},
        space,
        switch::OnToggle,
    },
};

pub enum RoutinesEvent {
    Navigate(Route),
}

impl EventEmitter<RoutinesEvent> for Routines {}

pub struct Routines {
    store: Entity<Store>,
    /// Why the last Run now didn't start, under the list.
    error: Option<String>,
    /// The week shown: weeks from this one.
    offset: i64,
    week: crate::state::remote::Remote<crate::net::types::RoutineWeek>,
    week_scroll: ScrollHandle,
    /// The week was opened on the working hours (once).
    placed: bool,
    /// Which way the last week move went (-1 back, 1 forward, 0 none): the new week slides in from that side.
    slide: f32,
    /// The connectors, by id: a watch's row says which connector and tool it reads.
    servers: Vec<McpServer>,
    /// The agenda's groups and routines as one long list (ui/long_list): only the rows in view are built.
    agenda: LongList,
    /// A coming run being dragged on the week (its routine's schedule moves when it is dropped).
    drag: Option<week::Drag>,
    /// One day column's width on the week, as it last drew (a drag's days are read from it).
    col_w: Rc<std::cell::Cell<f32>>,
}

const DAY_MS: f64 = 86_400_000.;
/// The list's lane for a routine's time of day.
const TIME_LANE: f32 = 56.;

/// The agenda's groups that aren't a day, in order, each with what puts a routine there.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Group {
    Day(f64),
    Events,
    OnDemand,
    Off,
}

/// When a routine runs next: its schedule's next time; for "when my day starts", the usual start today (when it
/// hasn't run today and the time hasn't passed) or tomorrow; none when off or not timed.
fn next_at(r: &Routine, now: f64, day_start: f64) -> Option<f64> {
    if !r.enabled {
        return None;
    }
    if !r.on_day_start {
        return r.next_run_at;
    }
    let today = format::today_at(now, day_start);
    let ran_today = r.day_ran_on.as_deref() == Some(format::day_key(now).as_str());
    Some(if ran_today || today < now {
        today + DAY_MS
    } else {
        today
    })
}

/// The routines as an agenda: timed ones by day (soonest first), then events, on demand, off.
/// A routine in the agenda, with when it runs next (none: not timed).
type Slot = (Routine, Option<f64>);

pub fn agenda(routines: &[Routine], now: f64, day_start: f64) -> Vec<(Group, Vec<Slot>)> {
    let mut timed: Vec<(Routine, f64)> = routines
        .iter()
        .filter_map(|r| next_at(r, now, day_start).map(|at| (r.clone(), at)))
        .collect();
    timed.sort_by(|a, b| a.1.total_cmp(&b.1));
    let mut out: Vec<(Group, Vec<Slot>)> = Vec::new();
    for (r, at) in timed {
        match out.last_mut() {
            Some((Group::Day(first), rows)) if format::day_key(*first) == format::day_key(at) => {
                rows.push((r, Some(at)))
            }
            _ => out.push((Group::Day(at), vec![(r, Some(at))])),
        }
    }
    let untimed: Vec<&Routine> = routines
        .iter()
        .filter(|r| next_at(r, now, day_start).is_none())
        .collect();
    type Has = fn(&Routine) -> bool;
    let rest: [(Group, Has); 3] = [
        (Group::Events, |r| r.enabled && (r.watch.is_some() || r.token.is_some())),
        (Group::OnDemand, |r| r.enabled && r.watch.is_none() && r.token.is_none()),
        (Group::Off, |r| !r.enabled),
    ];
    for (group, has) in rest {
        let rows: Vec<_> = untimed
            .iter()
            .filter(|r| has(r))
            .map(|r| ((*r).clone(), None))
            .collect();
        if !rows.is_empty() {
            out.push((group, rows));
        }
    }
    out
}

fn group_title(g: Group, now: f64) -> String {
    match g {
        Group::Day(at) if format::day_key(at) == format::day_key(now) => t!("routines.agenda.today").into_owned(),
        Group::Day(at) if format::day_key(at) == format::day_key(now + DAY_MS) => {
            t!("routines.agenda.tomorrow").into_owned()
        }
        Group::Day(at) => format::weekday_date(at, format::lang()),
        Group::Events => t!("routines.agenda.events").into_owned(),
        Group::OnDemand => t!("routines.agenda.onDemand").into_owned(),
        Group::Off => t!("routines.agenda.off").into_owned(),
    }
}

/// The last run, as the row's hint says it.
pub(super) fn last_of(r: &Routine, now: f64) -> Option<String> {
    let at = r.last_run_at?;
    let key = match r.last_status {
        Some(RoutineLastStatus::Skipped) => "skipped",
        Some(RoutineLastStatus::Failed) => "failed",
        _ => "started",
    };
    Some(
        t!(
            format!("routines.last.{key}"),
            age = format::age(at, now, format::lang())
        )
        .into_owned(),
    )
}

impl Routines {
    pub fn new(store: Entity<Store>, cx: &mut Context<Self>) -> Self {
        cx.observe(&store, |_, _, cx| cx.notify()).detach();
        let mut this = Self {
            store,
            error: None,
            offset: 0,
            week: crate::state::remote::Remote::Loading,
            week_scroll: ScrollHandle::new(),
            placed: false,
            slide: 0.,
            servers: Vec::new(),
            agenda: LongList::default(),
            drag: None,
            col_w: Rc::new(std::cell::Cell::new(0.)),
        };
        this.load_week(cx);
        this.load_servers(cx);
        this
    }

    /// Read again on every visit: the week's runs and the connectors' names (the routines come with the store).
    pub fn reload(&mut self, cx: &mut Context<Self>) {
        self.load_week(cx);
        self.load_servers(cx);
    }

    /// The connectors' names, for a watch's "Watches <server> › <tool>".
    fn load_servers(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Vec<McpServer>>("/api/mcp").await }).await;
            let _ = this.update(cx, |this, cx| {
                if let Ok(Ok(servers)) = got {
                    this.servers = servers;
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// New routine; `slot` (a weekday as cron counts it and minutes after midnight) from an empty slot on the week.
    pub fn new_dialog(page: &Entity<Self>, slot: Option<(u32, u32)>, _: &mut Window, cx: &mut App) {
        page.update(cx, |_, cx| {
            cx.emit(RoutinesEvent::Navigate(Route::RoutineNew { slot, agent: None }))
        });
    }

    fn patch(&self, id: &str, body: Value, cx: &mut App) {
        patch_routine(&self.store, id, body, cx);
    }

    fn run_now(&mut self, id: String, cx: &mut Context<Self>) {
        self.error = None;
        let ran = start_run(&self.store, &id, cx);
        cx.spawn(async move |this, cx| {
            let ok = ran.await;
            let _ = this.update(cx, |this, cx| {
                this.error = (!ok).then(|| t!("routines.runFailed").into_owned());
                this.load_week(cx);
                cx.notify();
            });
        })
        .detach();
    }

    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        // The week first (always there: an empty slot starts a routine); the agenda when picked.
        if !crate::state::prefs::Prefs::get(cx).routines_list {
            // The week takes the whole page (a calendar reads better the wider its days; owner, 2026-11-17).
            return div()
                .id("routines")
                .size_full()
                .child(div().size_full().child(self.week_view(window, cx)))
                .into_any_element();
        }
        let store = self.store.read(cx);
        let page = div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .w_full()
            .max_w(px(crate::ui::layout::PAGE_W))
            .mx_auto()
            .px(px(space::X6))
            .py(px(space::X6));
        if !store.loaded {
            return div()
                .id("routines")
                .size_full()
                .child(page.child(crate::ui::skeleton::rows("routines-sk", 4, window, cx)))
                .into_any_element();
        }
        if store.routines.is_empty() {
            return div()
                .id("routines")
                .size_full()
                .flex()
                .items_center()
                .justify_center()
                .child(crate::ui::scene::empty(
                    "routines-empty",
                    crate::ui::scene::Moment::Clock,
                    t!("routines.emptyTitle").into_owned(),
                    Some(t!("routines.emptyHint").into_owned().into()),
                    window,
                    cx,
                ))
                .into_any_element();
        }
        let now = format::now_ms();
        let groups = agenda(&store.routines, now, store.day_start);
        // One lane for the time in every row when any group has times: a row without one keeps the lane empty, so
        // the faces and names of every group sit on the same line.
        let lane = groups.iter().any(|(g, _)| matches!(g, Group::Day(_)));
        // The groups and their routines are one long list (ui/long_list): a group's title, then its routines in a card.
        let mut rows: Vec<(String, AgendaRow)> = Vec::new();
        for (g, slots) in groups {
            let title = group_title(g, now);
            let before = (!rows.is_empty()).then(|| px(space::X6));
            rows.push((keyed("agenda-title", &title), AgendaRow::Title { title, before }));
            let count = slots.len();
            for (i, (r, at)) in slots.into_iter().enumerate() {
                let agent = store.agent_name(Some(&r.agent_id));
                let tone = store.tone(Some(&r.agent_id));
                // The time (or Off) already says when in the agenda; the line says it for the rest (a watch, on demand).
                let when = (at.is_none() && r.enabled).then(|| sheet::when_of(&r, now, &self.servers));
                let hint = [Some(agent.clone()), when, last_of(&r, now)]
                    .into_iter()
                    .flatten()
                    .collect::<Vec<_>>()
                    .join(" · ");
                let ends = CardEnds {
                    first: i == 0,
                    last: i + 1 == count,
                };
                let before = (i == 0).then(|| px(space::X2));
                let shape = (
                    &r.name,
                    r.enabled,
                    at.map(f64::to_bits),
                    &hint,
                    &agent,
                    tone,
                    lane,
                    ends,
                    before.is_some(),
                );
                let key = keyed(&format!("routine-{}", r.id), shape);
                let row = AgendaRow::Routine {
                    routine: Box::new(r),
                    at,
                    hint,
                    agent,
                    tone,
                    lane,
                    ends,
                    before,
                };
                rows.push((key, row));
            }
        }
        if let Some(error) = self.error.clone() {
            let before = px(space::X6);
            rows.push((keyed("agenda-error", &error), AgendaRow::Note { text: error, before }));
        }
        let (store_rows, view) = (self.store.clone(), cx.entity().downgrade());
        let list = self.agenda.list(rows, move |row, window, cx| {
            agenda_row(row, &store_rows, &view, window, cx)
        });
        let page = list
            .size_full()
            .max_w(px(crate::ui::layout::PAGE_W))
            .mx_auto()
            .px(px(space::X6))
            .pt(px(space::X6))
            .pb(px(space::X6));
        let page = crate::ui::motion::enter(page, "routines-view-list", crate::ui::motion::PAGE_MS, 6.);
        div().id("routines").size_full().child(page).into_any_element()
    }

    /// What a routine's controls and menu do on the agenda, and on the week (which shares its menu).
    fn acts(r: &Routine, agent: String, cx: &mut Context<Self>) -> RowActs {
        Self::acts_for(&cx.entity().downgrade(), r, agent)
    }

    /// The same through a weak handle to the page: the agenda's rows are drawn from data, and hold no entity.
    fn acts_for(view: &WeakEntity<Self>, r: &Routine, agent: String) -> RowActs {
        // The screen's own navigation: its event, which the app shows.
        let go = |route: Route| -> Action {
            let view = view.clone();
            Rc::new(move |_: &mut Window, cx: &mut App| {
                let _ = view.update(cx, |_, cx| cx.emit(RoutinesEvent::Navigate(route.clone())));
            })
        };
        let id = r.id.clone();
        let run: Action = {
            let (view, id) = (view.clone(), id.clone());
            Rc::new(move |_: &mut Window, cx: &mut App| {
                let _ = view.update(cx, |this, cx| this.run_now(id.clone(), cx));
            })
        };
        let history: Action = {
            let (view, id) = (view.clone(), id.clone());
            Rc::new(move |window: &mut Window, cx: &mut App| {
                if let Some(page) = view.upgrade() {
                    Routines::sheet_dialog(&page, id.clone(), None, window, cx);
                }
            })
        };
        let toggle: OnToggle = {
            let (view, id) = (view.clone(), id.clone());
            Rc::new(move |on: bool, _: &mut Window, cx: &mut App| {
                let _ = view.update(cx, |this, cx| this.patch(&id, json!({ "enabled": on }), cx));
            })
        };
        RowActs {
            run,
            edit: go(Route::RoutineFlow { id: id.clone() }),
            chat: go(Route::Chat {
                id: r.chat_id.clone(),
                at: None,
            }),
            history,
            toggle,
            agent: Some((agent, go(Route::Agent { id: r.agent_id.clone() }))),
        }
    }

    /// A routine's ⋯ and right-click menu on the agenda, and on the week (which shares it).
    pub(super) fn menu(&self, r: &Routine, agent: String, cx: &mut Context<Self>) -> menu::Items {
        let acts = Self::acts(r, agent, cx);
        routine_menu(&self.store, r, acts, cx)
    }
}

/// A routine's call address: the engine's base and the routine's webhook token (the engine mints the token on Save).
pub(super) fn hook_of(base: impl std::fmt::Display, token: &str) -> String {
    format!("{base}/api/hooks/{token}")
}

/// What a routine's controls and menu do on the screen that shows them (the agenda, or an agent's page). Each one is an
/// action that screen wires to its own state, so the row is drawn the same wherever it is.
#[derive(Clone)]
pub(super) struct RowActs {
    /// Run now.
    pub run: Action,
    /// Edit its steps.
    pub edit: Action,
    /// Open its chat.
    pub chat: Action,
    /// Its history: the sheet of its runs.
    pub history: Action,
    /// On or off.
    pub toggle: OnToggle,
    /// Open its agent (the agenda's menu only: an agent's own page is that agent).
    pub agent: Option<(String, Action)>,
}

/// One routine's row, drawn the same on the agenda and on an agent's page: `lead` (the agenda's time and face, when it
/// has them), its name and `hint`, then Edit steps, Run now, ⋯ and on or off. A right click opens the same menu.
/// A row of the agenda: a group's title, a routine with what the page worked out for it (its hint, its agent and the
/// tone of its face), or the error the page shows at its foot. `before` is the space above a row.
#[derive(Clone)]
enum AgendaRow {
    Title {
        title: String,
        before: Option<Pixels>,
    },
    Routine {
        /// Boxed: the record is large, and the other rows are not (clippy's large_enum_variant).
        routine: Box<Routine>,
        at: Option<f64>,
        hint: String,
        agent: String,
        tone: usize,
        lane: bool,
        ends: CardEnds,
        before: Option<Pixels>,
    },
    Note {
        text: String,
        before: Pixels,
    },
}

/// One row of the agenda, drawn: a group's title; a routine in its group's card, with its time in the lane (when the
/// agenda has times), its agent's face, then the row; or the error. A press reaches the page through the weak handle.
fn agenda_row(
    row: &AgendaRow,
    store: &Entity<Store>,
    view: &WeakEntity<Routines>,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let p = theme::palette(window);
    let (before, element): (Option<Pixels>, AnyElement) = match row {
        AgendaRow::Title { title, before } => {
            (*before, crate::ui::layout::heading(p, title.clone()).into_any_element())
        }
        AgendaRow::Note { text, before } => (
            Some(*before),
            div()
                .type_size(Step::Body)
                .text_color(p.danger)
                .child(text.clone())
                .into_any_element(),
        ),
        AgendaRow::Routine {
            routine,
            at,
            hint,
            agent,
            tone,
            lane,
            ends,
            before,
        } => {
            let lane_w = px(TIME_LANE);
            let mut lead = Vec::new();
            if *lane {
                lead.push(
                    div()
                        .flex_none()
                        .w(lane_w)
                        .type_size(Step::Body)
                        .text_color(p.text_muted)
                        .children(at.map(|at| format::clock(at, format::lang())))
                        .into_any_element(),
                );
            }
            lead.push(
                AgentFace::new(SharedString::from(format!("routine-face-{}", routine.id)), *tone)
                    .size(crate::ui::face::FACE_M)
                    .into_any_element(),
            );
            // The hairline starts past the lane (when there is one) and the 28px face, as the card's rows do.
            let lane_inset = if *lane {
                lane_w + px(space::X3)
            } else {
                Pixels::default()
            };
            let inset = px(space::X3) + lane_inset + px(space::X7) + px(space::X3);
            let acts = Routines::acts_for(view, routine, agent.clone());
            let line = routine_row(routine, hint.clone(), lead, acts, store, window, cx);
            (*before, card_row(line, *ends, inset, p))
        }
    };
    div()
        .when_some(before, |d, b| d.pt(b))
        .child(element)
        .into_any_element()
}

pub(super) fn routine_row(
    r: &Routine,
    hint: String,
    lead: Vec<AnyElement>,
    acts: RowActs,
    store: &Entity<Store>,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let p = theme::palette(window);
    let id = r.id.clone();
    let key = ElementId::from(SharedString::from(format!("routine-{id}")));
    let (run, edit, toggle) = (acts.run.clone(), acts.edit.clone(), acts.toggle.clone());
    let items = routine_menu(store, r, acts, cx);
    let row = div()
        .id(key.clone())
        .test_support()
        .flex()
        .items_center()
        .gap(px(space::X3))
        .px(px(space::X3))
        .py(px(space::X2_5))
        .children(lead)
        .child(
            div()
                .flex()
                .flex_col()
                .flex_1()
                .min_w_0()
                .child(
                    div()
                        .truncate()
                        .font_weight(FontWeight::MEDIUM)
                        .when(!r.enabled, |d| d.text_color(p.text_muted))
                        .child(r.name.clone()),
                )
                .child(
                    div()
                        .truncate()
                        .type_size(Step::Small)
                        .text_color(p.text_muted)
                        .child(hint),
                ),
        )
        .child(
            Button::icon_only(
                SharedString::from(format!("routine-flow-{id}")),
                IconName::Workflow,
                t!("flows.edit").into_owned(),
            )
            .tooltip(t!("flows.edit").into_owned())
            .size(Size::Sm)
            .on_click(move |_, window, cx| edit(window, cx)),
        )
        .child(
            Button::icon_only(
                SharedString::from(format!("routine-run-{id}")),
                IconName::Play,
                t!("routines.runNow").into_owned(),
            )
            .tooltip(t!("routines.runNow").into_owned())
            .size(Size::Sm)
            .on_click(move |_, window, cx| run(window, cx)),
        )
        .child(menu::dropdown(
            SharedString::from(format!("routine-more-{id}")),
            Button::icon_only(
                SharedString::from(format!("routine-more-btn-{id}")),
                IconName::Ellipsis,
                t!("routines.actions", name = r.name).into_owned(),
            )
            .size(Size::Sm),
            items.clone(),
        ))
        .child(crate::ui::switch::bare(
            SharedString::from(format!("routine-on-{id}")),
            t!("routines.enabled", name = r.name).into_owned(),
            r.enabled,
            toggle,
            window,
            cx,
        ));
    menu::on_right_click(&key, row, items, None, window, cx)
}

/// A routine's ⋯ and right-click menu: Run now, its steps, its chat, its history, its agent (when given), its call
/// address (when it has a webhook), then Delete with its confirm.
fn routine_menu(store: &Entity<Store>, r: &Routine, acts: RowActs, cx: &App) -> menu::Items {
    let address = r.token.as_ref().map(|token| hook_of(store.read(cx).http.base(), token));
    let (store, r) = (store.clone(), r.clone());
    Rc::new(move || {
        let (store, r, address) = (store.clone(), r.clone(), address.clone());
        let (run, edit, chat, history) = (
            acts.run.clone(),
            acts.edit.clone(),
            acts.chat.clone(),
            acts.history.clone(),
        );
        let mut items = Menu::default()
            .act("routines.runNow", move |window, cx| run(window, cx))
            .act("flows.edit", move |window, cx| edit(window, cx))
            .act("routines.openChat", move |window, cx| chat(window, cx))
            .act("routines.history", move |window, cx| history(window, cx));
        if let Some((name, open)) = acts.agent.clone() {
            items = items
                .item(t!("routines.openAgent", name = name).into_owned(), move |window, cx| {
                    open(window, cx)
                })
                .icon(IconName::Orbit);
        }
        if let Some(address) = address {
            items = items
                .act("routines.copyHook", move |_, cx| {
                    cx.write_to_clipboard(ClipboardItem::new_string(address.clone()))
                })
                .icon(IconName::Copy);
        }
        items
            .separator()
            .act_danger("common.delete", move |window, cx| delete_dialog(&store, &r, window, cx))
            .build()
    })
}

/// Starts a routine's run now. The task says whether the engine took it (false: the run did not start).
pub(super) fn start_run(store: &Entity<Store>, id: &str, cx: &mut App) -> Task<bool> {
    let path = format!("/api/routines/{id}/run");
    let ran = store.update(cx, |s, cx| s.write(Method::Post, path, json!({}), cx));
    cx.spawn(async move |_| ran.await.is_some())
}

/// Updates a routine; the engine's answer reloads the list.
pub(super) fn patch_routine(store: &Entity<Store>, id: &str, body: Value, cx: &mut App) {
    let path = format!("/api/routines/{id}");
    store.update(cx, |s, cx| s.write(Method::Patch, path, body, cx).detach());
}

impl Render for Routines {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

#[cfg(test)]
mod tests {
    use super::{DAY_MS, Group, Routine, Routines, agenda};
    use crate::format;
    use crate::{screens::home::harness, state::prefs::Prefs};
    use gpui_kit::{AppContext as _, TestAppContext, base::Root, test::TestWindowExt as _};

    fn routine(id: &str, enabled: bool, next: Option<f64>, token: bool) -> Routine {
        let (next, token) = (
            next.map_or("null".into(), |n| n.to_string()),
            if token { "\"t\"" } else { "null" },
        );
        serde_json::from_str(&format!(
            r#"{{"id":"{id}","agentId":"a","chatId":"c","name":"{id}","prompt":"p","cron":null,"token":{token},
            "watch":null,"enabled":{enabled},"nextRunAt":{next},"lastRunAt":null,"lastStatus":null,"createdAt":0,
            "onDayStart":false,"dayRanOn":null,"lookFirst":false,"delivery":{{"channels":[]}},"tell":"something",
            "urgent":false}}"#
        ))
        .expect("a routine")
    }

    #[gpui_kit::test]
    async fn a_long_agenda_mounts_the_routines_in_view_and_follows_the_scroll(cx: &mut TestAppContext) {
        harness::globals(cx);
        cx.update(|cx| Prefs::update(cx, |p| p.routines_list = true));
        let store = harness::store(cx);
        store.update(cx, |s, cx| {
            s.routines = (0..500).map(|i| routine(&format!("r{i}"), true, None, false)).collect();
            s.loaded = true;
            cx.notify();
        });
        let (window, page) = cx.update(|cx| {
            let store = store.clone();
            let (window, page) = gpui_kit::open_window(harness::options(), cx, move |_, cx| {
                cx.new(|cx| Routines::new(store, cx))
            })
            .expect("the window opens");
            (window.downcast::<Root>().expect("the window's root"), page)
        });
        // The routines whose rows the frame drew: the ones a person can see, with the overscan.
        let mounted = |cx: &mut TestAppContext| {
            harness::frame(cx, window, |w| {
                (0..500)
                    .filter(|i| w.try_find(format!("routine-r{i}")).is_some())
                    .collect::<Vec<usize>>()
            })
        };
        let top = mounted(cx);
        assert!(top.contains(&0), "the first routine is in view");
        assert!(
            !top.is_empty() && top.len() < 20,
            "{} of 500 routines mounted at the top",
            top.len()
        );
        page.update(cx, |p, cx| {
            p.agenda.state().scroll_to_end();
            cx.notify();
        });
        let end = mounted(cx);
        assert!(
            end.contains(&499) && !end.contains(&0),
            "the last routine is in view after scrolling"
        );
        assert!(
            !end.is_empty() && end.len() < 20,
            "{} of 500 routines mounted at the end",
            end.len()
        );
    }

    #[test]
    fn the_agenda_puts_timed_ones_by_day_then_events_on_demand_and_off() {
        let now = format::today_at(format::now_ms(), 0.) + 6. * 3_600_000.; // 06:00 today
        let rs = [
            routine("tomorrow", true, Some(now + DAY_MS), false),
            routine("off", false, Some(now + 60_000.), false),
            routine("hook", true, None, true),
            routine("soon", true, Some(now + 60_000.), false),
            routine("hand", true, None, false),
        ];
        let groups = agenda(&rs, now, 9. * 60.);
        let names: Vec<Vec<&str>> = groups
            .iter()
            .map(|(_, rows)| rows.iter().map(|(r, _)| r.name.as_str()).collect())
            .collect();
        assert_eq!(
            names,
            vec![vec!["soon"], vec!["tomorrow"], vec!["hook"], vec!["hand"], vec!["off"]]
        );
        assert_eq!(groups[2].0, Group::Events);
        assert_eq!(groups[4].0, Group::Off);
    }
}
