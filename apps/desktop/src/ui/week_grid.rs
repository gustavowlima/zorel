// The calendar grid Routines' week and the Agenda share (the Doop week frames): the card, the day heads, the hours
// column, a day's column (hour lines, quiet hours, the usual day start, the now line) and where a time sits in it.
// The callers add what goes on the days (a routine's run, a meeting) and their own handlers.
use std::{cell::Cell, rc::Rc};

use gpui_kit::{prelude::FluentBuilder, *};

use crate::{
    format,
    theme::tokens::{self, Palette},
    ui::{
        motion, space,
        type_scale::{Step, TypeStep},
    },
};

pub const HOUR_PX: f32 = 44.;
pub const HOURS_W: f32 = 52.;
pub const HEAD_H: f32 = 44.;
/// A day column's height: all 24 hours.
pub const DAY_PX: f32 = 24. * HOUR_PX;

/// Where a time sits in a day column, kept inside the day for a block `block_px` tall.
pub fn top_of(minutes: f64, block_px: f32) -> f32 {
    ((minutes / 60.) as f32 * HOUR_PX).clamp(0., DAY_PX - block_px)
}

/// The grid's rounded card; the caller adds its handlers, the head and the scrolling hours.
pub fn card(p: &Palette) -> Div {
    div()
        .flex()
        .flex_col()
        .flex_1()
        .min_h_0()
        .rounded(px(tokens::RADIUS_CARD))
        .border_1()
        .border_color(p.border)
        .bg(p.bg_surface)
        .overflow_hidden()
}

/// The head over the grid: a spacer over the hours column, then `days` (the day cells, already in their row).
pub fn head(days: AnyElement, p: &Palette) -> Div {
    div()
        .flex()
        .flex_none()
        .h(px(HEAD_H))
        .border_b_1()
        .border_color(p.border)
        .child(div().flex_none().w(px(HOURS_W)))
        .child(days)
}

/// The day heads: weekday and date, today's date on the accent, a weekend's dimmer. `count` days from `from`.
pub fn head_cells(from: f64, count: usize, today: i64, p: &Palette) -> Vec<Div> {
    (0..count as i64)
        .map(|d| {
            let at = from + d as f64 * zorel_model::agenda::DAY_MS;
            let (name, number) = format::weekday_short(at);
            let weekend = format::weekday_index(at) > 4;
            let is_today = d == today;
            div()
                .flex_1()
                .flex()
                .items_center()
                .justify_center()
                .gap(px(space::X2))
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
                        .map(|n| match (is_today, weekend) {
                            (true, _) => n.bg(p.accent).text_color(p.on_accent),
                            (false, true) => n.text_color(p.text_dim),
                            _ => n.text_color(p.text),
                        })
                        .child(number.to_string()),
                )
        })
        .collect()
}

/// How far each overlapping block steps right of the one under it (a calendar's cascade).
pub const CASCADE_PX: f32 = 14.;

/// The shown days, sliding in from the side the person moved to (`slide`: -1, 0 or 1; fading in on the first paint).
/// `key` changes once per page, so the slide plays once.
pub fn slide(key: String, slide: f32, days: impl IntoIterator<Item = impl IntoElement>) -> AnyElement {
    motion::slide_in(
        div().flex().flex_1().min_w_0().children(days),
        SharedString::from(key),
        motion::SLIDE_MS,
        32. * slide,
    )
}

/// The hours column: an hour label at each line, and the now label (replacing an hour it would cover) when today is shown.
pub fn hours(today_shown: bool, now_minutes: f64, p: &Palette) -> Div {
    div()
        .relative()
        .flex_none()
        .w(px(HOURS_W))
        .h(px(DAY_PX))
        .children((1..24).filter_map(|h| {
            let top = h as f32 * HOUR_PX - 7.;
            // The now label takes the place of an hour it would cover.
            (!(today_shown && (top + 7. - top_of(now_minutes, 38.)).abs() < 14.)).then(|| {
                div()
                    .absolute()
                    .right(px(space::X2))
                    .top(px(top))
                    .type_size(Step::Small)
                    .text_color(p.text_dim)
                    .child(format!("{h:02}:00"))
            })
        }))
        .when(today_shown, |d| {
            d.child(
                div()
                    .absolute()
                    .right(px(space::X1))
                    .top(px(top_of(now_minutes, 38.) - 8.))
                    .px(px(space::X1))
                    .rounded(px(tokens::RADIUS_TAG))
                    .bg(p.accent)
                    .type_size(Step::Small)
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(p.on_accent)
                    .child(format::clock(format::now_ms(), format::lang())),
            )
        })
}

/// One day's column, with its backdrop: the hour lines, the quiet hours shaded, a dashed line where a weekday usually
/// starts. `weekday`: 0 = Monday. `first`: the column whose width is measured into `col_w` as it draws.
pub fn column(
    weekday: i64,
    first: bool,
    day_start: f64,
    quiet: Option<(f64, f64)>,
    col_w: Option<Rc<Cell<f32>>>,
    p: &Palette,
) -> Div {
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
                .bg(motion::fade(p.bg_canvas, 0.6))
        })
    });
    div()
        .relative()
        .flex_1()
        .min_w_0()
        .h(px(DAY_PX))
        .border_l_1()
        .border_color(p.border)
        .when(weekday > 4, |c| c.bg(motion::fade(p.bg_canvas, 0.5)))
        .when_some(col_w.filter(|_| first), |c, col_w| {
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
                .bg(motion::fade(p.border, 0.5))
        }))
        .children(quiet_bands.into_iter().flatten())
        .when(weekday < 5, |c| {
            c.child(
                div()
                    .absolute()
                    .left_0()
                    .right_0()
                    .top(px(top_of(day_start, 38.)))
                    .h_0()
                    .border_t_1()
                    .border_dashed()
                    .border_color(p.border_strong),
            )
        })
}

/// The now line across today's column, with a dot that breathes a soft ring (still under reduced motion).
pub fn now_line(now_minutes: f64, p: &Palette) -> Div {
    div()
        .absolute()
        .left_0()
        .right_0()
        .top(px(top_of(now_minutes, 38.) - 1.))
        .h(px(2.))
        .bg(p.accent)
        .child(
            div()
                .absolute()
                .left(px(-9.))
                .top(px(-8.))
                .size(px(18.))
                .rounded_full()
                .bg(p.accent)
                .with_animation("week-now-pulse", Animation::new(motion::ms(2000)).repeat(), |el, t| {
                    el.opacity(0.35 * (1. - t))
                }),
        )
        .child(
            div()
                .absolute()
                .left(px(-5.))
                .top(px(-4.))
                .size(px(10.))
                .rounded_full()
                .bg(p.accent),
        )
}
