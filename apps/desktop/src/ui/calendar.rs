// The date picker (parity 5.17, the web's type=date with min today): a filled field that shows the day it holds and opens
// a month grid on the kit's Popover. The grid shows one month at a time, Monday first. A
// day before today is drawn muted and does not pick; today has a ring, the chosen day is filled. The keys: arrows move
// the cursor day (up and down by a week), Page Up and Page Down move a month, Enter or Space picks the cursor day, and
// Escape closes the list (the Popover's). The grid is a view of its own, kept while the list is open, so it opens on the
// chosen day's month. The same grid picks a span for the day-range field (ui/date_range.rs), with the same look.
use std::{f32::consts::PI, rc::Rc};

use gpui_kit::{
    assets::IconName,
    component::{Selectable, popover::Popover},
    prelude::FluentBuilder,
    *,
};
use jiff::{Span, civil::Date};
use rust_i18n::t;
use zorel_model::calendar;

use crate::{
    format, theme,
    theme::tokens,
    ui::{
        button::{Button, Size, Variant},
        icon::{self, icon},
        layout, motion, space,
        type_scale::{Step, TypeStep},
    },
};

/// What a pick hands back: the day chosen.
pub type OnDay = Rc<dyn Fn(Date, &mut Window, &mut App) + 'static>;
/// Shuts the list the grid is in.
type Dismiss = Rc<dyn Fn(&mut Window, &mut App) + 'static>;

/// The date field: the day it holds (`chosen`), and a grid of the month around it that picks a day from `today` on.
#[derive(IntoElement)]
pub struct DatePicker {
    id: ElementId,
    name: SharedString,
    chosen: Option<Date>,
    today: Date,
    on_pick: OnDay,
}

impl DatePicker {
    pub fn new(
        id: impl Into<ElementId>,
        name: impl Into<SharedString>,
        chosen: Option<Date>,
        today: Date,
        on_pick: OnDay,
    ) -> Self {
        Self {
            id: id.into(),
            name: name.into(),
            chosen,
            today,
            on_pick,
        }
    }
}

impl RenderOnce for DatePicker {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let lang = format::lang();
        let trigger = DateTrigger {
            id: SharedString::from(format!("{}-trigger", self.id)).into(),
            name: self.name,
            value: self
                .chosen
                .map(|day| format::weekday_date(calendar::at_noon(day), lang)),
            open: false,
        };
        let key = self.id.to_string();
        let (grid_key, enter_key) = (
            SharedString::from(format!("{key}-grid")),
            SharedString::from(format!("{key}-enter")),
        );
        let (chosen, today, on_pick) = (self.chosen, self.today, self.on_pick);
        Popover::new(self.id)
            .w_full()
            .anchor(Anchor::TopLeft)
            .offset(px(space::X1_5))
            .appearance(false)
            .trigger(trigger)
            .content(move |_, window, cx| {
                let popover = cx.entity().downgrade();
                let dismiss: Dismiss = Rc::new(move |window, cx| {
                    let _ = popover.update(cx, |list, cx| list.dismiss(window, cx));
                });
                let (key, on_pick) = (key.clone(), on_pick.clone());
                let grid = window.use_keyed_state(grid_key.clone(), cx, move |window, cx| {
                    MonthGrid::new(key, chosen, today, on_pick, dismiss, window, cx)
                });
                motion::enter(div().child(grid), enter_key.clone(), motion::MENU_IN_MS, -4.)
            })
    }
}

#[derive(IntoElement)]
struct DateTrigger {
    id: ElementId,
    name: SharedString,
    value: Option<String>,
    open: bool,
}

impl Selectable for DateTrigger {
    fn selected(mut self, selected: bool) -> Self {
        self.open = selected;
        self
    }

    fn is_selected(&self) -> bool {
        self.open
    }
}

impl RenderOnce for DateTrigger {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let p = theme::palette(window);
        let pointer = motion::pointer(&self.id, window, cx);
        let lit = pointer.read(cx).hovered || self.open;
        let fg = motion::color(&self.id, "fg", if lit { p.text } else { p.text_secondary }, window, cx);
        let text = match self.value {
            Some(day) => div().flex_1().min_w_0().truncate().child(day),
            None => div()
                .flex_1()
                .min_w_0()
                .truncate()
                .text_color(p.text_muted)
                .child(t!("select.choose").into_owned()),
        };
        let row = div()
            .id(self.id)
            .test_support()
            .role(Role::ComboBox)
            .aria_label(self.name)
            .aria_expanded(self.open)
            .flex()
            .items_center()
            .gap(px(space::X1_5))
            .w_full()
            .h(px(tokens::FIELD_H))
            .px(px(space::X2_5))
            .rounded(px(tokens::RADIUS_CONTROL))
            .border_1()
            .border_color(if lit { p.text_dim } else { p.border_strong })
            .bg(p.bg_field)
            .cursor_pointer()
            .type_size(Step::Body)
            .text_color(fg)
            .child(text)
            .child(
                icon(IconName::ChevronDown, icon::XS)
                    .text_color(Rgba { a: 0.7, ..fg.into() })
                    .rotate(radians(if self.open { PI } else { 0. })),
            );
        motion::track(row, &pointer)
    }
}

/// What a pick on the grid does.
enum Pick {
    /// One day (the date field): a pick hands the day back and shuts the list.
    Day {
        chosen: Option<Date>,
        on_pick: OnDay,
        dismiss: Dismiss,
    },
    /// A span (ui/date_range.rs): the first pick starts it, the second ends it, and each change is handed back. While
    /// only the start is set, the day under the pointer (or the cursor) previews the span.
    Span { draft: calendar::Draft, on_change: OnDraft },
}

/// What a span pick hands back: the span as it now stands.
pub(crate) type OnDraft = Rc<dyn Fn(calendar::Draft, &mut Window, &mut App) + 'static>;

/// The month a list shows, and the cursor day its keys act on. A view of its own, so a key or a month step redraws the
/// grid and nothing else. One look for both pickers: a day outside the bounds is muted and picks nothing, today is
/// ringed, a chosen day (a span's ends) is a filled accent pill, and the days between a span's ends sit on the accent's
/// soft wash.
pub struct MonthGrid {
    id: String,
    pick: Pick,
    today: Date,
    min: Option<Date>,
    max: Option<Date>,
    /// The first day of the month shown.
    shown: Date,
    cursor: Date,
    /// The day under the pointer, for a span's preview.
    hover: Option<Date>,
    focus: FocusHandle,
}

impl MonthGrid {
    /// The date field's grid: one day, from today on.
    fn new(
        id: String,
        chosen: Option<Date>,
        today: Date,
        on_pick: OnDay,
        dismiss: Dismiss,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let pick = Pick::Day {
            chosen,
            on_pick,
            dismiss,
        };
        Self::with(id, pick, chosen.unwrap_or(today), today, Some(today), None, window, cx)
    }

    /// A day-range field's grid: a span within `min`..`max` (either open).
    pub(crate) fn span(
        id: String,
        draft: calendar::Draft,
        today: Date,
        bounds: (Option<Date>, Option<Date>),
        on_change: OnDraft,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let cursor = calendar::clamp(draft.end.or(draft.start).unwrap_or(today), bounds.0, bounds.1);
        let pick = Pick::Span { draft, on_change };
        Self::with(id, pick, cursor, today, bounds.0, bounds.1, window, cx)
    }

    #[allow(clippy::too_many_arguments)]
    fn with(
        id: String,
        pick: Pick,
        cursor: Date,
        today: Date,
        min: Option<Date>,
        max: Option<Date>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        // The keys act as soon as the list opens: the grid takes the focus, as a select's search does. It is a tab stop,
        // so Tab comes back to it from a range field's inputs and buttons.
        let focus = cx.focus_handle().tab_stop(true);
        focus.focus(window, cx);
        Self {
            id,
            pick,
            today,
            min,
            max,
            shown: calendar::month_start(cursor),
            cursor,
            hover: None,
            focus,
        }
    }

    /// The span changed outside the grid (a typed day, a quick span): draw it, and show the month of `show`.
    pub(crate) fn set_draft(&mut self, draft: calendar::Draft, show: Option<Date>, cx: &mut Context<Self>) {
        if let Pick::Span { draft: held, .. } = &mut self.pick {
            *held = draft;
        }
        if let Some(day) = show {
            self.cursor = day;
            self.shown = calendar::month_start(day);
        }
        self.hover = None;
        cx.notify();
    }

    /// Moves the cursor by `days`; the month shown follows it.
    fn step_days(&mut self, days: i64) {
        if let Ok(day) = self.cursor.checked_add(Span::new().days(days)) {
            self.cursor = day;
            self.shown = calendar::month_start(day);
        }
    }

    /// Shows the month `months` away; the cursor comes along when it would be off the month shown.
    fn step_months(&mut self, months: i32) {
        self.shown = calendar::shift_month(self.shown, months);
        if calendar::month_start(self.cursor) != self.shown {
            self.cursor = self.shown;
        }
    }

    /// A press on `day` (or Enter on the cursor): a day outside the bounds does nothing.
    fn choose(&mut self, day: Date, window: &mut Window, cx: &mut Context<Self>) {
        if !calendar::within(day, self.min, self.max) {
            return;
        }
        self.cursor = day;
        match &mut self.pick {
            Pick::Day { on_pick, dismiss, .. } => {
                let (on_pick, dismiss) = (on_pick.clone(), dismiss.clone());
                on_pick(day, window, cx);
                dismiss(window, cx);
            }
            Pick::Span { draft, on_change } => {
                *draft = draft.pick(day);
                let (draft, on_change) = (*draft, on_change.clone());
                self.hover = None;
                on_change(draft, window, cx);
            }
        }
        cx.notify();
    }

    /// A key that moves the grid; Enter or Space picks the cursor day. Returns whether the key did anything.
    fn key(&mut self, key: &str, window: &mut Window, cx: &mut Context<Self>) -> bool {
        match key {
            "left" => self.step_days(-1),
            "right" => self.step_days(1),
            "up" => self.step_days(-7),
            "down" => self.step_days(7),
            "pageup" => self.step_months(-1),
            "pagedown" => self.step_months(1),
            "enter" | "space" => {
                self.choose(self.cursor, window, cx);
                return true;
            }
            _ => return false,
        }
        cx.notify();
        true
    }

    /// Whether the grid waits for a span's end (the only time the pointer previews anything).
    fn awaiting_end(&self) -> bool {
        matches!(&self.pick, Pick::Span { draft, .. } if draft.start.is_some() && draft.end.is_none())
    }

    /// The span drawn: the chosen day alone, or a span's ends with the preview while its end is open.
    fn drawn(&self, focused: bool) -> Option<(Date, Date)> {
        match &self.pick {
            Pick::Day { chosen, .. } => chosen.map(|day| (day, day)),
            Pick::Span { draft, .. } => draft.shown(self.hover.or(focused.then_some(self.cursor))),
        }
    }

    /// One day's cell. A span's band is the cell's own box (no gap between cells, so the wash runs on), rounded at its
    /// ends; the day itself is the pill inside it.
    fn cell(
        &self,
        day: Option<Date>,
        drawn: Option<(Date, Date)>,
        p: &tokens::Palette,
        lang: format::Lang,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let wide = matches!(self.pick, Pick::Span { .. });
        let Some(day) = day else {
            return div()
                .h(px(tokens::CONTROL_H_SM))
                .map(|d| {
                    if wide {
                        d.flex_1()
                    } else {
                        d.w(px(tokens::CONTROL_H_SM)).flex_none()
                    }
                })
                .into_any_element();
        };
        let allowed = calendar::within(day, self.min, self.max);
        let (in_span, edge) = drawn.map_or((false, false), |(a, b)| (day >= a && day <= b, day == a || day == b));
        let band = drawn.filter(|(a, b)| in_span && a != b);
        let today = day == self.today;
        let name = format::weekday_date(calendar::at_noon(day), lang);
        let label = if today {
            format!("{name}, {}", t!("flows.panel.todayName"))
        } else if allowed {
            name
        } else if self.min == Some(self.today) && day < self.today {
            format!("{name}, {}", t!("flows.panel.beforeToday"))
        } else {
            format!("{name}, {}", t!("dateRange.unavailable"))
        };
        let clear = Rgba { a: 0., ..p.bg_control };
        let (bg, fg) = match (edge, day == self.cursor) {
            (true, _) => (p.accent, p.on_accent),
            (false, true) => (p.bg_control, if allowed { p.text } else { p.text_dim }),
            _ => (
                clear,
                if !allowed {
                    p.text_dim
                } else if today {
                    p.accent_text
                } else {
                    p.text
                },
            ),
        };
        let ring = if today && !edge {
            p.accent_line
        } else {
            Rgba { a: 0., ..p.accent_line }
        };
        let group = SharedString::from(format!("{}-day", self.id));
        let pill = div()
            .flex()
            .flex_none()
            .items_center()
            .justify_center()
            .w(px(tokens::CONTROL_H_SM))
            .h(px(tokens::CONTROL_H_SM))
            .rounded(px(tokens::RADIUS_CONTROL_SM))
            .border_1()
            .border_color(ring)
            .bg(bg)
            .text_color(fg)
            .when(allowed && !edge, |c| {
                c.group_hover(group.clone(), |s| s.bg(p.bg_control_hover))
            })
            .child(day.day().to_string());
        let mut cell = div()
            .id(ElementId::from(format!("{}-day-{}", self.id, calendar::key(day))))
            .test_support()
            .group(group)
            .role(Role::Button)
            .aria_label(label)
            .aria_selected(edge)
            .flex()
            .items_center()
            .justify_center()
            .h(px(tokens::CONTROL_H_SM))
            .map(|d| {
                if wide {
                    d.flex_1()
                } else {
                    d.w(px(tokens::CONTROL_H_SM)).flex_none()
                }
            })
            .type_size(Step::Body)
            .when_some(band, |c, (a, b)| {
                c.bg(p.accent_soft)
                    .when(day == a, |c| c.rounded_l(px(tokens::RADIUS_CONTROL_SM)))
                    .when(day == b, |c| c.rounded_r(px(tokens::RADIUS_CONTROL_SM)))
            })
            .child(pill);
        if allowed {
            cell = cell
                .cursor_pointer()
                .on_click(cx.listener(move |this, _, window, cx| this.choose(day, window, cx)));
            if wide {
                cell = cell.on_hover(cx.listener(move |this, hovered: &bool, _, cx| {
                    if !this.awaiting_end() {
                        return;
                    }
                    let hover = if *hovered {
                        Some(day)
                    } else {
                        this.hover.filter(|&d| d != day)
                    };
                    if hover != this.hover {
                        this.hover = hover;
                        cx.notify();
                    }
                }));
            }
        }
        cell.into_any_element()
    }
}

impl Render for MonthGrid {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl MonthGrid {
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let lang = format::lang();
        let header = div()
            .flex()
            .items_center()
            .justify_between()
            .gap(px(space::X2))
            .child(
                Button::icon_only(
                    format!("{}-earlier", self.id),
                    IconName::ChevronLeft,
                    t!("flows.panel.previousMonth").into_owned(),
                )
                .variant(Variant::Ghost)
                .size(Size::Xs)
                .on_click(cx.listener(|this, _, _, cx| {
                    this.step_months(-1);
                    cx.notify();
                })),
            )
            .child(
                div()
                    .flex_1()
                    .text_center()
                    .type_size(Step::Body)
                    .text_color(p.text)
                    .child(format::month_title(self.shown, lang)),
            )
            .child(
                Button::icon_only(
                    format!("{}-later", self.id),
                    IconName::ChevronRight,
                    t!("flows.panel.nextMonth").into_owned(),
                )
                .variant(Variant::Ghost)
                .size(Size::Xs)
                .on_click(cx.listener(|this, _, _, cx| {
                    this.step_months(1);
                    cx.notify();
                })),
            );
        // Monday first, the weeks' order (cron numbers: 1 is Monday, 0 is Sunday).
        let wide = matches!(self.pick, Pick::Span { .. });
        let weekdays = [1u32, 2, 3, 4, 5, 6, 0].map(|cron| {
            div()
                .flex()
                .map(|d| {
                    if wide {
                        d.flex_1()
                    } else {
                        d.w(px(tokens::CONTROL_H_SM)).flex_none()
                    }
                })
                .items_center()
                .justify_center()
                .h(px(tokens::CONTROL_H_SM))
                .type_size(Step::Small)
                .text_color(p.text_muted)
                .child(format::weekday_abbr(cron))
        });
        let drawn = self.drawn(self.focus.is_focused(window));
        let weeks: Vec<AnyElement> = calendar::weeks(self.shown)
            .into_iter()
            .map(|week| {
                let cells: Vec<AnyElement> = week.into_iter().map(|day| self.cell(day, drawn, p, lang, cx)).collect();
                div().flex().children(cells).into_any_element()
            })
            .collect();
        // The date field's grid is its own floating panel; a range field's sits inside the range panel.
        let surface = match self.pick {
            Pick::Day { .. } => layout::panel(format!("{}-panel", self.id), p),
            Pick::Span { .. } => div().id(SharedString::from(format!("{}-panel", self.id))),
        };
        surface
            .flex()
            .flex_col()
            .gap(px(space::X1))
            .track_focus(&self.focus)
            .on_key_down(cx.listener(|this, event: &KeyDownEvent, window, cx| {
                if this.key(&event.keystroke.key, window, cx) {
                    cx.stop_propagation();
                }
            }))
            .child(header)
            .child(div().flex().children(weekdays))
            .children(weeks)
    }
}

#[cfg(test)]
mod tests {
    use std::{cell::RefCell, rc::Rc};

    use gpui_kit::{
        AppContext as _, Context, IntoElement, Render, TestAppContext, Window, base::Root, test::TestWindowExt,
    };
    use jiff::{
        Span,
        civil::{Date, date},
    };

    use super::{DatePicker, OnDay};
    use crate::screens::home::harness;

    /// Today in the tests is a fixed day, so the grid's past days and its first week are the same on every day.
    fn today() -> Date {
        date(2026, 11, 17)
    }

    fn day(offset: i64) -> Date {
        today().checked_add(Span::new().days(offset)).expect("a date")
    }

    fn key(day: Date) -> String {
        format!("date-day-{}", zorel_model::calendar::key(day))
    }

    /// A date field whose picks are kept, so a test can read what was chosen.
    struct Field {
        chosen: Option<Date>,
        picked: Rc<RefCell<Vec<Date>>>,
    }

    impl Render for Field {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            let picked = self.picked.clone();
            let on_pick: OnDay = Rc::new(move |day, _, _| picked.borrow_mut().push(day));
            DatePicker::new("date", "Date", self.chosen, today(), on_pick)
        }
    }

    /// Opens a field on a fresh window and returns the window and the picks it reports.
    fn open_field(
        cx: &mut TestAppContext,
        chosen: Option<Date>,
    ) -> (gpui_kit::WindowHandle<Root>, Rc<RefCell<Vec<Date>>>) {
        harness::globals(cx);
        let picked = Rc::new(RefCell::new(Vec::new()));
        let window = cx.update(|cx| {
            let (window, _) = gpui_kit::open_window(harness::options(), cx, {
                let picked = picked.clone();
                move |_, cx| cx.new(move |_| Field { chosen, picked })
            })
            .expect("the window opens");
            window.downcast::<Root>().expect("the root")
        });
        (window, picked)
    }

    /// Whether the grid is on screen after a frame, and whether the day's cell is drawn there.
    fn on_screen(cx: &mut TestAppContext, window: gpui_kit::WindowHandle<Root>, id: &str) -> bool {
        cx.update_window(window.into(), |_, window, cx| {
            window.render_frame(cx);
            window.try_find(id.to_string()).is_some()
        })
        .expect("the window is open")
    }

    fn click(cx: &mut TestAppContext, window: gpui_kit::WindowHandle<Root>, id: String) {
        cx.update_window(window.into(), |_, window, cx| window.click(id, cx))
            .expect("the window is open");
        cx.run_until_parked();
    }

    /// The date field's list is shut until its trigger is pressed; a pick is taken from the grid and shuts it.
    #[gpui_kit::test]
    async fn a_day_is_picked_from_the_grid_and_the_list_shuts(cx: &mut TestAppContext) {
        let (window, picked) = open_field(cx, None);
        assert!(!on_screen(cx, window, &key(day(3))), "the list is shut at first");
        click(cx, window, "date-trigger".to_string());
        assert!(
            on_screen(cx, window, &key(day(3))),
            "pressing the field draws the month"
        );
        click(cx, window, key(day(3)));
        assert_eq!(*picked.borrow(), vec![day(3)], "the pick is the day pressed");
        assert!(!on_screen(cx, window, &key(day(3))), "a pick shuts the list");
    }

    /// Days before today are drawn but do not pick.
    #[gpui_kit::test]
    async fn days_before_today_are_drawn_and_do_not_pick(cx: &mut TestAppContext) {
        let (window, picked) = open_field(cx, None);
        click(cx, window, "date-trigger".to_string());
        assert!(on_screen(cx, window, &key(day(-1))), "yesterday is in the month shown");
        click(cx, window, key(day(-1)));
        assert!(picked.borrow().is_empty(), "a day before today does not pick");
        assert!(
            on_screen(cx, window, &key(day(3))),
            "the list stays open after a refused day"
        );
    }

    /// The arrows move the cursor, Enter picks it, and the month buttons step the month shown.
    #[gpui_kit::test]
    async fn the_keys_move_the_cursor_and_enter_picks_it(cx: &mut TestAppContext) {
        let (window, picked) = open_field(cx, None);
        click(cx, window, "date-trigger".to_string());
        cx.update_window(window.into(), |_, window, cx| {
            window.press("right", cx);
            window.press("down", cx);
            window.press("enter", cx);
        })
        .expect("the window is open");
        cx.run_until_parked();
        assert_eq!(
            *picked.borrow(),
            vec![day(8)],
            "right, then a week down, is eight days on"
        );
    }

    /// The month buttons step the month shown: later from November is December, and two steps back is October.
    #[gpui_kit::test]
    async fn the_month_buttons_step_the_month_shown(cx: &mut TestAppContext) {
        let (window, _) = open_field(cx, None);
        click(cx, window, "date-trigger".to_string());
        click(cx, window, "date-later".to_string());
        let december_31 = date(2026, 12, 31);
        assert!(on_screen(cx, window, &key(december_31)), "December is shown");
        assert!(!on_screen(cx, window, &key(day(3))), "November is no longer shown");
        click(cx, window, "date-earlier".to_string());
        click(cx, window, "date-earlier".to_string());
        let october_31 = date(2026, 10, 31);
        assert!(on_screen(cx, window, &key(october_31)), "two steps back is October");
    }
}
