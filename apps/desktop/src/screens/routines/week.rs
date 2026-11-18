// Routines › Week (the web app's src/features/routine-week.tsx): seven days, each run at its time, filled by how it ended
// (needs you, something new, nothing new), the coming ones dashed; quiet hours shaded, a dashed line where the day
// usually starts, the now line across today. A run opens its chat; an empty half hour starts a new routine there. A
// coming run of a simple schedule can be dragged to another day or time: the routine's schedule moves with it.
// The days stay on top while the hours scroll under them, opened an hour before the day starts.
use std::rc::Rc;

use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::json;
use zorel_model::routines::week::{WeekCounts, landing, move_cron, week_counts};

use super::{DAY_MS, Routines, RoutinesEvent};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    net::types::{RoutineRunOutcome, RoutineWeek},
    route::Route,
    runtime,
    screens::settings::Section,
    state::remote::Remote,
    theme::{self, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        face::AgentFace,
        motion, space,
    },
};

const HOUR_PX: f32 = 44.;
const BLOCK_PX: f32 = 38.;
const HOURS_W: f32 = 52.;
const HEAD_H: f32 = 44.;
const CASCADE_PX: f32 = 14.;
/// How far the pointer must move before a press on a coming run is a drag rather than a click.
const DRAG_PX: f32 = 4.;

/// How a block looks: how its run ended, or that it's still to come.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Look {
    Needs,
    Something,
    Nothing,
    Planned,
}

/// One block on the week: its day (0 = Monday), minutes after midnight, its lane among the ones it overlaps.
#[derive(Clone, Debug)]
struct Block {
    key: String,
    day: i64,
    minutes: f64,
    title: String,
    meta: String,
    look: Look,
    agent: String,
    routine: String,
    /// The run it shows (none: a coming one).
    run: Option<String>,
    lane: usize,
    /// A coming run whose routine's schedule is a simple one: it can be dragged to another time or day.
    movable: bool,
}

/// A coming run pressed on the week: where the press began and where the pointer is now (window pixels), and whether
/// it has moved far enough to be a drag rather than a click.
#[derive(Clone, Debug)]
pub(super) struct Drag {
    routine: String,
    key: String,
    day: i64,
    minutes: f64,
    from: (f32, f32),
    at: (f32, f32),
    moved: bool,
}

/// Where a drag lands: the day (0 = Monday) and the minutes after midnight. `col_w`: one day column's width.
pub(super) fn drop_target(d: &Drag, col_w: f32) -> (i64, u32) {
    let dx_days = f64::from((d.at.0 - d.from.0) / col_w.max(1.));
    let dy_minutes = f64::from((d.at.1 - d.from.1) / HOUR_PX) * 60.;
    landing(d.day, d.minutes.max(0.) as u32, dx_days, dy_minutes)
}

/// Blocks close in time cascade, like a calendar: each takes the first lane free among the ones it overlaps (and
/// sits that many steps to the right, on top).
fn lanes(mut blocks: Vec<Block>, span: f64) -> Vec<Block> {
    blocks.sort_by(|a, b| a.minutes.total_cmp(&b.minutes));
    let (mut out, mut group): (Vec<Block>, Vec<Block>) = (Vec::new(), Vec::new());
    let mut end = f64::MIN;
    for mut b in blocks {
        if b.minutes >= end {
            out.append(&mut group);
        }
        let busy: Vec<usize> = group
            .iter()
            .filter(|g| g.minutes + span > b.minutes)
            .map(|g| g.lane)
            .collect();
        b.lane = (0..).find(|l| !busy.contains(l)).unwrap_or(0);
        end = end.max(b.minutes + span);
        group.push(b);
    }
    out.append(&mut group);
    out
}

/// Where a time sits in the grid, kept inside the day.
fn top_of(minutes: f64) -> f32 {
    ((minutes / 60.) as f32 * HOUR_PX).clamp(0., 24. * HOUR_PX - BLOCK_PX)
}

impl Routines {
    /// The week's runs and the coming ones, read again on every visit and every week moved to.
    pub(super) fn load_week(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        let from = format::week_start(format::now_ms(), self.offset);
        let path = format!(
            "/api/routine-runs?from={}&to={}",
            from as i64,
            (from + 7. * DAY_MS) as i64
        );
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<RoutineWeek>(&path).await }).await;
            let _ = this.update(cx, |this, cx| {
                this.week = match got {
                    Ok(Ok(week)) => Remote::Ready(week),
                    _ => Remote::Failed,
                };
                cx.notify();
            });
        })
        .detach();
    }

    fn move_week(&mut self, offset: i64, cx: &mut Context<Self>) {
        self.slide = (offset - self.offset).signum() as f32;
        self.offset = offset;
        self.week = Remote::Loading;
        self.load_week(cx);
        cx.notify();
    }

    fn blocks(&self, week: &RoutineWeek, from: f64, cx: &App) -> Vec<Block> {
        let store = self.store.read(cx);
        let routine = |id: &str| store.routines.iter().find(|r| r.id == id);
        let day = |at: f64| ((at - from) / DAY_MS).floor() as i64;
        let runs = week.runs.iter().filter_map(|run| {
            let r = routine(&run.routine_id)?;
            let (look, key) = match run.outcome.as_ref()? {
                RoutineRunOutcome::Needs => (Look::Needs, "needs"),
                RoutineRunOutcome::Something => (Look::Something, "something"),
                RoutineRunOutcome::Nothing => (Look::Nothing, "nothing"),
            };
            Some(Block {
                key: run.id.clone(),
                run: Some(run.id.clone()),
                day: day(run.created_at),
                minutes: format::minutes_of(run.created_at),
                title: r.name.clone(),
                meta: if run.summary.is_empty() {
                    t!(format!("routines.runs.outcome.{key}")).into_owned()
                } else {
                    run.summary.clone()
                },
                look,
                agent: r.agent_id.clone(),
                routine: r.id.clone(),
                lane: 0,
                movable: false,
            })
        });
        let planned = week.planned.iter().enumerate().filter_map(|(i, p)| {
            let r = routine(&p.routine_id)?;
            Some(Block {
                key: format!("p{i}"),
                run: None,
                day: day(p.at),
                minutes: format::minutes_of(p.at),
                title: r.name.clone(),
                meta: t!("routines.legend.planned").into_owned(),
                look: Look::Planned,
                agent: r.agent_id.clone(),
                routine: r.id.clone(),
                lane: 0,
                movable: r.cron.as_deref().is_some_and(|c| move_cron(c, 0, 0).is_some()),
            })
        });
        runs.chain(planned).collect()
    }

    /// A coming run dropped on the week: its routine's schedule moves to where it landed (when it can move).
    fn drop_run(&mut self, d: Drag, cx: &mut Context<Self>) {
        let (day, minutes) = drop_target(&d, self.col_w.get());
        let weekday = ((day + 1) % 7) as u32; // cron counts Sunday as 0; day 0 is Monday
        let cron = {
            let store = self.store.read(cx);
            store.routines.iter().find(|r| r.id == d.routine).and_then(|r| {
                let moved = r.cron.as_deref().and_then(|c| move_cron(c, weekday, minutes))?;
                (Some(moved.as_str()) != r.cron.as_deref()).then_some(moved)
            })
        };
        if let Some(cron) = cron {
            self.patch(&d.routine, json!({ "cron": cron }), cx);
        }
    }

    fn drag_move(&mut self, e: &MouseMoveEvent, cx: &mut Context<Self>) {
        if e.pressed_button != Some(MouseButton::Left) {
            // Released outside the week: no drop.
            if self.drag.take().is_some() {
                cx.notify();
            }
            return;
        }
        let Some(d) = self.drag.as_mut() else { return };
        d.at = (f32::from(e.position.x), f32::from(e.position.y));
        if !d.moved && ((d.at.0 - d.from.0).abs() >= DRAG_PX || (d.at.1 - d.from.1).abs() >= DRAG_PX) {
            d.moved = true;
        }
        cx.notify();
    }

    fn drag_end(&mut self, cx: &mut Context<Self>) {
        let Some(d) = self.drag.take() else { return };
        if d.moved {
            self.drop_run(d, cx);
        }
        cx.notify();
    }

    /// The bar over the grid: the weeks before and after, the range, back to this week, the week's counts, and when the
    /// person's day starts (with the quiet hours).
    fn week_bar(
        &self,
        from: f64,
        counts: WeekCounts,
        day_start: f64,
        quiet: Option<(f64, f64)>,
        p: &Palette,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let l = format::lang();
        let range = format!(
            "{} – {}",
            format::day_month(from, l),
            format::date(from + 6. * DAY_MS, l)
        );
        let offset = self.offset;
        div()
            .flex()
            .flex_wrap()
            .items_center()
            .gap(px(space::X4))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X1))
                    .child(
                        Button::icon_only("week-prev", IconName::ChevronLeft, t!("routines.prevWeek").into_owned())
                            .size(Size::Sm)
                            .on_click(cx.listener(move |this, _, _, cx| this.move_week(offset - 1, cx))),
                    )
                    .child(
                        Button::icon_only(
                            "week-next",
                            IconName::ChevronRight,
                            t!("routines.nextWeek").into_owned(),
                        )
                        .size(Size::Sm)
                        .on_click(cx.listener(move |this, _, _, cx| this.move_week(offset + 1, cx))),
                    )
                    .child(crate::ui::motion::enter(
                        div().ml(px(space::X1)).font_weight(FontWeight::MEDIUM).child(range),
                        SharedString::from(format!("week-range-{offset}")),
                        motion::PAGE_MS,
                        4.,
                    ))
                    .when(offset != 0, |d| {
                        d.child(
                            Button::new("week-today", t!("routines.thisWeek").into_owned())
                                .variant(Variant::Secondary)
                                .size(Size::Sm)
                                .on_click(cx.listener(|this, _, _, cx| this.move_week(0, cx))),
                        )
                    }),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .type_size(Step::Body)
                    .text_color(p.text_muted)
                    .when(counts.done > 0, |d| {
                        d.child(format!(
                            "{} {} · {} {}",
                            t!("routines.stats.runs"),
                            counts.done,
                            t!("routines.stats.told"),
                            counts.told
                        ))
                    })
                    .when(counts.needs > 0, |d| {
                        d.child(
                            Button::new("week-needs", crate::i18n::tn("routines.sideNeeds", counts.needs as i64))
                                .variant(Variant::Ghost)
                                .size(Size::Sm)
                                .on_click(cx.listener(|_, _, _, cx| cx.emit(RoutinesEvent::Navigate(Route::Inbox)))),
                        )
                    }),
            )
            .child(Self::day_start_line(day_start, quiet, p, cx))
            .into_any_element()
    }

    /// When the person's day usually starts and the quiet hours, with Change to Settings › General.
    fn day_start_line(day_start: f64, quiet: Option<(f64, f64)>, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let mut words = vec![t!("routines.dayStartsAround", time = format::hm(day_start as u32)).into_owned()];
        if let Some((from, to)) = quiet {
            words.push(
                t!(
                    "routines.quietFromTo",
                    from = format::hm(from as u32),
                    to = format::hm(to as u32)
                )
                .into_owned(),
            );
        }
        div()
            .flex()
            .items_center()
            .gap(px(space::X1))
            .ml_auto()
            .type_size(Step::Body)
            .text_color(p.text_dim)
            .child(words.join(" · "))
            .child(
                Button::new("week-change", t!("routines.change").into_owned())
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .on_click(cx.listener(|_, _, _, cx| {
                        cx.emit(RoutinesEvent::Navigate(Route::Settings {
                            section: Section::General,
                            provider: None,
                            skill: None,
                        }))
                    })),
            )
            .into_any_element()
    }

    /// What the shapes mean, under the grid.
    fn week_legend(p: &Palette) -> AnyElement {
        let legend = |swatch: Div, label: String| {
            div()
                .flex()
                .items_center()
                .gap(px(space::X1_5))
                .child(swatch)
                .child(label)
        };
        let dot = || div().flex_none().size(px(8.)).rounded_full();
        div()
            .flex()
            .flex_wrap()
            .items_center()
            .gap(px(space::X4))
            .type_size(Step::Body)
            .text_color(p.text_muted)
            .child(legend(dot().bg(p.warning), t!("routines.legend.needs").into_owned()))
            .child(legend(dot().bg(p.text), t!("routines.legend.something").into_owned()))
            .child(legend(
                dot().border_1().border_color(p.text_dim),
                t!("routines.legend.nothing").into_owned(),
            ))
            .child(legend(
                div()
                    .w(px(space::X3))
                    .h(px(8.))
                    .rounded(px(2.))
                    .border_1()
                    .border_dashed()
                    .border_color(p.text_dim),
                t!("routines.legend.planned").into_owned(),
            ))
            .child(legend(
                div().w(px(space::X3)).h_0().border_t_1().border_color(p.border_strong),
                t!("routines.legend.dayStart").into_owned(),
            ))
            .into_any_element()
    }

    /// The week's days, sliding in from the side the person moved to (fading in on the first paint), once per week.
    fn sliding(&self, key: &str, days: impl IntoIterator<Item = impl IntoElement>) -> AnyElement {
        motion::slide_in(
            div().flex().flex_1().min_w_0().children(days),
            SharedString::from(format!("{key}-{}", self.offset)),
            motion::SLIDE_MS,
            32. * self.slide,
        )
    }

    pub(super) fn week_view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let now = format::now_ms();
        let from = format::week_start(now, self.offset);
        let (day_start, quiet) = {
            let s = self.store.read(cx);
            (s.day_start, s.quiet)
        };
        // Open on the working hours once: an hour before the day starts.
        if !self.placed {
            self.placed = true;
            self.week_scroll.set_offset(point(
                Pixels::ZERO,
                -px(((day_start / 60. - 1.).max(0.)) as f32 * HOUR_PX),
            ));
        }
        let week = match &self.week {
            Remote::Ready(w) => Some(w.clone()),
            _ => None,
        };
        let blocks = week.as_ref().map(|w| self.blocks(w, from, cx)).unwrap_or_default();
        let counts = week.as_ref().map(|w| week_counts(&w.runs)).unwrap_or_default();
        let today = ((now - from) / DAY_MS).floor() as i64;
        let bar = self.week_bar(from, counts, day_start, quiet, p, cx);
        let head = div()
            .flex()
            .flex_none()
            .h(px(HEAD_H))
            .border_b_1()
            .border_color(p.border)
            .child(div().flex_none().w(px(HOURS_W)))
            .child(self.sliding(
                "week-head",
                (0..7).map(|d| {
                    let (name, number) = format::weekday_short(from + d as f64 * DAY_MS);
                    let is_today = d == today;
                    div()
                        .flex_1()
                        .flex()
                        .items_center()
                        .justify_center()
                        .gap(px(space::X1_5))
                        .border_l_1()
                        .border_color(p.border)
                        .type_size(Step::Body)
                        .text_color(if is_today { p.text } else { p.text_muted })
                        .child(name)
                        .child(
                            div()
                                .flex()
                                .items_center()
                                .justify_center()
                                .size(px(22.))
                                .rounded_full()
                                .font_weight(FontWeight::SEMIBOLD)
                                .map(|n| match (is_today, d > 4) {
                                    (true, _) => n.bg(p.accent_soft).text_color(p.accent_text),
                                    (false, true) => n.text_color(p.text_dim),
                                    _ => n.text_color(p.text),
                                })
                                .child(number.to_string()),
                        )
                }),
            ));
        let now_minutes = format::minutes_of(now);
        let hours = div()
            .relative()
            .flex_none()
            .w(px(HOURS_W))
            .h(px(24. * HOUR_PX))
            .children((1..24).filter_map(|h| {
                let top = h as f32 * HOUR_PX - 7.;
                // The now label takes the place of an hour it would cover.
                (!((0..7).contains(&today) && (top + 7. - top_of(now_minutes)).abs() < 14.)).then(|| {
                    div()
                        .absolute()
                        .right(px(space::X2))
                        .top(px(top))
                        .type_size(Step::Small)
                        .text_color(p.text_dim)
                        .child(format!("{h:02}:00"))
                })
            }))
            .when((0..7).contains(&today), |d| {
                d.child(
                    div()
                        .absolute()
                        .right(px(space::X1))
                        .top(px(top_of(now_minutes) - 8.))
                        .px(px(space::X1))
                        .rounded(px(crate::theme::tokens::RADIUS_TAG))
                        .bg(p.accent)
                        .type_size(Step::Small)
                        .font_weight(FontWeight::SEMIBOLD)
                        .text_color(p.on_accent)
                        .child(format::clock(now, format::lang())),
                )
            });
        let columns = (0..7).map(|d| self.day_column(d, today, now_minutes, &blocks, day_start, quiet, window, cx));
        let grid = div()
            .id("week-scroll")
            .flex_1()
            .min_h_0()
            .overflow_y_scroll()
            .track_scroll(&self.week_scroll)
            .child(div().flex().child(hours).child(self.sliding("week-cols", columns)));
        let card = div()
            .flex()
            .flex_col()
            .flex_1()
            .min_h_0()
            .rounded(px(theme::tokens::RADIUS_CARD))
            .border_1()
            .border_color(p.border)
            .bg(p.bg_surface)
            .overflow_hidden()
            // A coming run's drag follows the pointer over the whole week and drops where the pointer is released.
            .on_mouse_move(cx.listener(|this, e: &MouseMoveEvent, _, cx| this.drag_move(e, cx)))
            .on_mouse_up(
                MouseButton::Left,
                cx.listener(|this, _: &MouseUpEvent, _, cx| this.drag_end(cx)),
            )
            .child(head)
            .child(grid);
        div()
            .flex()
            .flex_col()
            .gap(px(space::X4))
            .size_full()
            .px(px(space::X6))
            .py(px(space::X5))
            .child(bar)
            .child(card)
            .child(Self::week_legend(p))
            .when_some(self.error.clone(), |d, e| {
                d.child(div().type_size(Step::Body).text_color(p.danger).child(e))
            })
            .into_any_element()
    }

    #[allow(clippy::too_many_arguments)]
    fn day_column(
        &self,
        d: i64,
        today: i64,
        now_minutes: f64,
        blocks: &[Block],
        day_start: f64,
        quiet: Option<(f64, f64)>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let weekday = ((d + 1) % 7) as u32; // cron counts Sunday as 0; d counts from Monday
        let view = cx.entity();
        // Each empty half hour, pressed, starts a new routine there; hovered, it shows its time, dashed. A pointer
        // shortcut only: the header's New routine (whose dialog takes the schedule) is the way for keyboard and screen
        // readers, so these 336 cells are not announced as buttons.
        let slots = (0..48).map(|half| {
            let minutes = half * 30;
            let view = view.clone();
            div()
                .id(SharedString::from(format!("slot-{d}-{half}")))
                .absolute()
                .left_0()
                .right_0()
                .top(px(half as f32 * HOUR_PX / 2.))
                .h(px(HOUR_PX / 2.))
                .cursor_pointer()
                .group("slot")
                .child(
                    div()
                        .absolute()
                        .inset(px(2.))
                        .rounded(px(crate::theme::tokens::RADIUS_TAG))
                        .border_1()
                        .border_dashed()
                        .border_color(p.border_strong)
                        .px(px(space::X1_5))
                        .type_size(Step::Small)
                        .text_color(p.text_muted)
                        .invisible()
                        .group_hover("slot", |s| s.visible())
                        .child(crate::format::hm(minutes)),
                )
                .on_click(move |_, window, cx| Routines::new_dialog(&view, Some((weekday, minutes)), window, cx))
        });
        let quiet_bands = quiet.map(|(a, b)| {
            let spans = if a < b {
                vec![(a, b)]
            } else {
                vec![(a, 24. * 60.), (0., b)]
            };
            spans.into_iter().filter(|(s, e)| e > s).map(|(s, e)| {
                div()
                    .absolute()
                    .left_0()
                    .right_0()
                    .top(px((s / 60.) as f32 * HOUR_PX))
                    .h(px(((e - s) / 60.) as f32 * HOUR_PX))
                    .bg(crate::ui::motion::fade(p.bg_canvas, 0.6))
            })
        });
        let mine = lanes(
            blocks.iter().filter(|b| b.day == d).cloned().collect(),
            f64::from(BLOCK_PX / HOUR_PX) * 60.,
        );
        // Each block's routine menu (right-click), the same as the list's ⋯.
        let menus: Vec<Option<crate::ui::menu::Items>> = mine
            .iter()
            .map(|b| {
                let r = self
                    .store
                    .read(cx)
                    .routines
                    .iter()
                    .find(|r| r.id == b.routine)
                    .cloned()?;
                let agent = self.store.read(cx).agent_name(Some(&r.agent_id));
                Some(self.menu(&r, agent, cx))
            })
            .collect();
        let tones: Vec<usize> = mine.iter().map(|b| self.store.read(cx).tone(Some(&b.agent))).collect();
        let dragging = self.drag.clone().filter(|d| d.moved);
        // One day column's width, measured as it draws (a drag's days are read from it).
        let col_w = self.col_w.clone();
        let cards: Vec<AnyElement> = mine
            .into_iter()
            .zip(menus)
            .zip(tones)
            .enumerate()
            .map(|(i, ((b, items), tone))| {
                let (border, bg, text) = match b.look {
                    Look::Needs => (crate::ui::motion::fade(p.warning, 0.5), p.bg_raised, p.warning),
                    Look::Something => (p.border_strong, p.bg_raised, p.text),
                    Look::Nothing => (p.border, p.bg_surface, p.text_dim),
                    Look::Planned => (p.border_strong, p.bg_surface, p.text_muted),
                };
                let (routine, run) = (b.routine.clone(), b.run.clone());
                let key = ElementId::from(SharedString::from(format!("week-block-{}", b.key)));
                let top = top_of(b.minutes);
                // The block that is being dragged follows the pointer and says where it would land.
                let moving = dragging.as_ref().filter(|d| d.key == b.key);
                let (dx, dy) = moving.map_or((0., 0.), |d| (d.at.0 - d.from.0, d.at.1 - d.from.1));
                let meta = match moving.map(|d| drop_target(d, col_w.get())) {
                    Some((day, minutes)) => {
                        let weekday = ((day + 1) % 7) as u32;
                        format!("{} {}", format::weekday_abbr(weekday), format::hm(minutes))
                    }
                    None => b.meta.clone(),
                };
                // Arriving with the week: each fades in and settles 4px, the days and hours after one another.
                let delay = (d as u64 * 40 + i as u64 * 30).min(320);
                let block = div()
                    .id(key.clone())
                    // week-block-role: a run (or a coming one), opening its routine's sheet.
                    .role(Role::Button)
                    .aria_label(format!("{}: {}", b.title, meta))
                    .absolute()
                    .top(px(top + dy))
                    .h(px(BLOCK_PX))
                    .left(px(4. + b.lane as f32 * CASCADE_PX + dx))
                    .right(px(4.))
                    .flex()
                    .flex_col()
                    .px(px(space::X1_5))
                    .py(px(space::X1))
                    .rounded(px(crate::theme::tokens::RADIUS_TAG))
                    .border_1()
                    .when(b.look == Look::Planned, |d| d.border_dashed())
                    .border_color(border)
                    .bg(bg)
                    .type_size(Step::Small)
                    .text_color(text)
                    .overflow_hidden()
                    .cursor_pointer()
                    .hover(|s| s.border_color(p.text_muted))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X1_5))
                            .font_weight(FontWeight::MEDIUM)
                            .child(AgentFace::new(SharedString::from(format!("week-face-{}", b.key)), tone).size(14.))
                            .child(div().truncate().child(b.title.clone())),
                    )
                    .child(div().truncate().opacity(0.8).child(meta.clone()))
                    // A coming run of a simple schedule: a press that moves becomes a drag, one that doesn't is a click.
                    .when(b.movable, |el| {
                        el.on_mouse_down(
                            MouseButton::Left,
                            cx.listener({
                                let (routine, key, day, minutes) = (b.routine.clone(), b.key.clone(), b.day, b.minutes);
                                move |this, e: &MouseDownEvent, _, cx| {
                                    let at = (f32::from(e.position.x), f32::from(e.position.y));
                                    this.drag = Some(Drag {
                                        routine: routine.clone(),
                                        key: key.clone(),
                                        day,
                                        minutes,
                                        from: at,
                                        at,
                                        moved: false,
                                    });
                                    cx.notify();
                                }
                            }),
                        )
                    })
                    // The routine's sheet (the run pressed in it); its chat only from there.
                    .on_click(cx.listener(move |_, _, window, cx| {
                        Routines::sheet_dialog(&cx.entity(), routine.clone(), run.clone(), window, cx)
                    }))
                    .tooltip({
                        let tip = format!("{}: {}", b.title, meta);
                        move |window, cx| gpui_kit::component::tooltip::Tooltip::new(tip.clone()).build(window, cx)
                    });
                let block = match items {
                    Some(items) => crate::ui::menu::on_right_click(&key, block, items, None, window, cx),
                    None => block.into_any_element(),
                };
                let total = motion::ENTER_MS + delay;
                div()
                    .absolute()
                    .inset_0()
                    .child(block)
                    .with_animation(
                        SharedString::from(format!("week-in-{}-{}", self.offset, b.key)),
                        Animation::new(motion::ms(total)),
                        move |el, t| {
                            let t = ease_out_quint()(
                                ((t * total as f32 - delay as f32) / motion::ENTER_MS as f32).clamp(0., 1.),
                            );
                            el.opacity(t).top(px(4. * (1. - t)))
                        },
                    )
                    .into_any_element()
            })
            .collect();
        div()
            .relative()
            .flex_1()
            .min_w_0()
            .h(px(24. * HOUR_PX))
            .border_l_1()
            .border_color(p.border)
            .when(d > 4, |c| c.bg(crate::ui::motion::fade(p.bg_canvas, 0.5)))
            .when(d == 0, |c| {
                c.child(
                    canvas(
                        move |bounds, _, _| col_w.set(f32::from(bounds.size.width)),
                        |_, _, _, _| {},
                    )
                    .absolute()
                    .size_full(),
                )
            })
            .children((0..24).map(|h| {
                div()
                    .absolute()
                    .left_0()
                    .right_0()
                    .top(px(h as f32 * HOUR_PX))
                    .h(px(1.))
                    .bg(crate::ui::motion::fade(p.border, 0.5))
            }))
            .children(quiet_bands.into_iter().flatten())
            .when(d < 5, |c| {
                c.child(
                    div()
                        .absolute()
                        .left_0()
                        .right_0()
                        .top(px(top_of(day_start)))
                        .h_0()
                        .border_t_1()
                        .border_dashed()
                        .border_color(p.border_strong),
                )
            })
            .children(slots)
            .children(cards)
            .when(d == today, |c| {
                c.child(
                    div()
                        .absolute()
                        .left_0()
                        .right_0()
                        .top(px(top_of(now_minutes) - 1.))
                        .h(px(2.))
                        .bg(p.accent)
                        .child(
                            // A soft ring breathing out of the now dot (still under reduced motion).
                            div()
                                .absolute()
                                .left(px(-9.))
                                .top(px(-8.))
                                .size(px(18.))
                                .rounded_full()
                                .bg(p.accent)
                                .with_animation(
                                    "week-now-pulse",
                                    Animation::new(motion::ms(2000)).repeat(),
                                    |el, t| el.opacity(0.35 * (1. - t)),
                                ),
                        )
                        .child(
                            div()
                                .absolute()
                                .left(px(-5.))
                                .top(px(-4.))
                                .size(px(10.))
                                .rounded_full()
                                .bg(p.accent),
                        ),
                )
            })
            .into_any_element()
    }
}

/// The header's view switch: the week or the agenda list.
pub fn view_switch(page: &Entity<Routines>, cx: &App) -> crate::ui::segmented::Segmented {
    let list = crate::state::prefs::Prefs::get(cx).routines_list;
    let view = page.downgrade();
    crate::ui::segmented::Segmented::new(
        "routines-view",
        t!("routines.view").into_owned(),
        vec![
            t!("routines.week").into_owned().into(),
            t!("routines.list").into_owned().into(),
        ],
        usize::from(list),
        Rc::new(move |ix, _, cx| {
            crate::state::prefs::Prefs::update(cx, |p| p.routines_list = ix == 1);
            let _ = view.update(cx, |this, cx| {
                if ix == 0 {
                    this.load_week(cx);
                }
                cx.notify();
            });
        }),
    )
    .quiet()
}

#[cfg(test)]
mod tests {
    use super::{Block, Drag, Look, drop_target, lanes};

    fn at(key: &str, minutes: f64) -> Block {
        Block {
            key: key.into(),
            run: None,
            day: 0,
            minutes,
            title: String::new(),
            meta: String::new(),
            look: Look::Nothing,
            agent: String::new(),
            routine: String::new(),
            lane: 0,
            movable: false,
        }
    }

    #[test]
    fn overlapping_blocks_share_lanes_and_apart_ones_dont() {
        let out = lanes(vec![at("b", 545.), at("a", 540.), at("c", 560.), at("d", 900.)], 52.);
        let of = |k: &str| out.iter().find(|b| b.key == k).map(|b| b.lane).unwrap();
        assert_eq!((of("a"), of("b"), of("c"), of("d")), (0, 1, 2, 0));
    }

    #[test]
    fn a_drag_lands_where_the_pointer_is_released() {
        // A column 100px wide and an hour 44px tall: one column right and 30 minutes down, from 09:00 on Tuesday.
        let d = Drag {
            routine: "r".into(),
            key: "p0".into(),
            day: 1,
            minutes: 540.,
            from: (50., 50.),
            at: (50. + 100., 50. + 22.),
            moved: true,
        };
        assert_eq!(drop_target(&d, 100.), (2, 570));
        // No width measured yet: the drag doesn't divide by zero, and the day stays inside the week.
        assert_eq!(drop_target(&d, 0.).0, 6);
    }
}
