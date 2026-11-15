// Routines (apps/web/src/features/routines.tsx): every agent's work that runs by itself, as an agenda: what runs
// today, tomorrow and the days after (each row with its time and the agent), then what runs when something happens,
// only on demand, and what is off. Each row: Run now, ⋯ (its chat, history, its agent, delete) and on/off. New
// routines in a dialog: the agent, a name, what to do and when (weekly at a time, when the day starts, or by hand).
// ponytail: no week view nor flow editor yet (the web's spec 013 canvas); a routine made here runs its one prompt.
use std::rc::Rc;

use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::{Value, json};

mod create;
pub mod flow;
mod runs;
mod sheet;
mod week;

pub use week::view_switch;

use runs::delete_dialog;

use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    net::types::{Routine, RoutineLastStatus},
    route::Route,
    screens::settings::list,
    state::store::{Method, Store},
    theme,
    ui::{
        button::{Button, Size},
        face::AgentFace,
        menu::{self, Menu},
        space,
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
fn last_of(r: &Routine, now: f64) -> Option<String> {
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
        };
        this.load_week(cx);
        this
    }

    /// Read again on every visit: the week's runs (the routines come with the store).
    pub fn reload(&mut self, cx: &mut Context<Self>) {
        self.load_week(cx);
    }

    fn patch(&self, id: &str, body: Value, cx: &mut App) {
        let path = format!("/api/routines/{id}");
        self.store
            .update(cx, |s, cx| s.write(Method::Patch, path, body, cx).detach());
    }

    fn run_now(&mut self, id: String, cx: &mut Context<Self>) {
        self.error = None;
        let ran = self.store.update(cx, |s, cx| {
            s.write(Method::Post, format!("/api/routines/{id}/run"), json!({}), cx)
        });
        cx.spawn(async move |this, cx| {
            let ok = ran.await.is_some();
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
            // The week is a panel: the same 920 as the conversation and Usage, centred.
            return div()
                .id("routines")
                .size_full()
                .flex()
                .justify_center()
                .child(
                    div()
                        .h_full()
                        .w_full()
                        .max_w(px(crate::ui::layout::PANEL_W))
                        .child(self.week_view(window, cx)),
                )
                .into_any_element();
        }
        let p = theme::palette(window);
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
        let blocks: Vec<AnyElement> = groups
            .into_iter()
            .map(|(g, rows)| {
                let rows: Vec<AnyElement> = rows
                    .iter()
                    .map(|(r, at)| self.row(r, *at, lane, now, window, cx))
                    .collect();
                let inset = space::X3 + if lane { TIME_LANE + space::X3 } else { 0. } + 28. + space::X3;
                list(group_title(g, now), rows, inset, p).into_any_element()
            })
            .collect();
        let page = page.children(blocks).when_some(self.error.clone(), |d, e| {
            d.child(div().type_size(Step::Body).text_color(p.danger).child(e))
        });
        let page = crate::ui::motion::enter(page, "routines-view-list", crate::ui::motion::PAGE_MS, 6.);
        div()
            .id("routines")
            .size_full()
            .overflow_y_scroll()
            .child(page)
            .into_any_element()
    }

    /// One routine: (its time), the agent's face, its name and what it says about itself, Run now, ⋯ and on/off.
    fn row(
        &self,
        r: &Routine,
        at: Option<f64>,
        lane: bool,
        now: f64,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let (agent, tone) = {
            let store = self.store.read(cx);
            (store.agent_name(Some(&r.agent_id)), store.tone(Some(&r.agent_id)))
        };
        let hint = [Some(agent.clone()), last_of(r, now)]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join(" · ");
        let (id, run_id, on_id) = (r.id.clone(), r.id.clone(), r.id.clone());
        let view = cx.entity().downgrade();
        let toggle: crate::ui::switch::OnToggle = Rc::new(move |on, _, cx| {
            let _ = view.update(cx, |this, cx| this.patch(&on_id, json!({ "enabled": on }), cx));
        });
        let items = self.menu(r, agent, cx);
        let key = ElementId::from(SharedString::from(format!("routine-{id}")));
        let row = div()
            .id(key.clone())
            .flex()
            .items_center()
            .gap(px(space::X3))
            .px(px(space::X3))
            .py(px(space::X2_5))
            .when(lane, |d| {
                d.child(
                    div()
                        .flex_none()
                        .w(px(TIME_LANE))
                        .type_size(Step::Body)
                        .text_color(p.text_muted)
                        .children(at.map(|at| format::clock(at, format::lang()))),
                )
            })
            .child(AgentFace::new(SharedString::from(format!("routine-face-{id}")), tone).size(crate::ui::face::FACE_M))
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
                            .type_size(Step::Body)
                            .text_color(p.text_muted)
                            .child(hint),
                    ),
            )
            .child({
                let flow = id.clone();
                Button::icon_only(
                    SharedString::from(format!("routine-flow-{id}")),
                    IconName::Workflow,
                    t!("flows.edit").into_owned(),
                )
                .tooltip(t!("flows.edit").into_owned())
                .size(Size::Sm)
                .on_click(cx.listener(move |_, _, _, cx| {
                    cx.emit(RoutinesEvent::Navigate(Route::RoutineFlow { id: flow.clone() }))
                }))
            })
            .child(
                Button::icon_only(
                    SharedString::from(format!("routine-run-{id}")),
                    IconName::Play,
                    t!("routines.runNow").into_owned(),
                )
                .tooltip(t!("routines.runNow").into_owned())
                .size(Size::Sm)
                .on_click(cx.listener(move |this, _, _, cx| this.run_now(run_id.clone(), cx))),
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
        menu::on_right_click(&key, row, items, window, cx)
    }

    /// A routine's actions, for its ⋯ and its right-click (in the list and on the week).
    pub(super) fn menu(&self, r: &Routine, agent: String, cx: &mut Context<Self>) -> menu::Items {
        let (store, r, view) = (self.store.clone(), r.clone(), cx.entity().downgrade());
        Rc::new(move || {
            let go = |route: Route| {
                let view = view.clone();
                move |_: &mut Window, cx: &mut App| {
                    let _ = view.update(cx, |_, cx| cx.emit(RoutinesEvent::Navigate(route.clone())));
                }
            };
            let (store_d, rh, rd) = (store.clone(), r.clone(), r.clone());
            let (run, run_id) = (view.clone(), r.id.clone());
            Menu::default()
                .act("routines.runNow", move |_, cx| {
                    let _ = run.update(cx, |this, cx| this.run_now(run_id.clone(), cx));
                })
                .act("flows.edit", go(Route::RoutineFlow { id: r.id.clone() }))
                .act("routines.openChat", go(Route::Chat { id: r.chat_id.clone() }))
                .act("routines.history", {
                    let (view, id) = (view.clone(), rh.id.clone());
                    move |window, cx| {
                        if let Some(page) = view.upgrade() {
                            Routines::sheet_dialog(&page, id.clone(), None, window, cx)
                        }
                    }
                })
                .item(
                    t!("routines.openAgent", name = agent).into_owned(),
                    go(Route::Agent { id: r.agent_id.clone() }),
                )
                .icon(IconName::Orbit)
                .separator()
                .act_danger("common.delete", move |window, cx| {
                    delete_dialog(&store_d, &rd, window, cx)
                })
                .build()
        })
    }
}

impl Render for Routines {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

#[cfg(test)]
mod tests {
    use super::{DAY_MS, Group, Routine, agenda};
    use crate::format;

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
