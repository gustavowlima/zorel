// The day-range field (DESIGN.md's `DateRangeField`): one filled field showing the span it holds ("16 nov – 22 nov 2026",
// a calendar before it, an × to clear it), or "Any day". Pressed, a panel hangs from it, at least as wide as the field:
// two typeable days at the top (From, To; masked to the locale's order and checked, so a day that does not exist or is
// outside the bounds shows a quiet error and is not taken; a good one moves the calendar to it), the range calendar
// (ui/calendar.rs `MonthGrid` in span mode: the first pick starts the span, the second ends it, the hover previews it),
// the quick spans (Today, Last 7 days, Last 30 days, This month) and the footer: Clear, and Apply, live only for a whole
// span. Enter in a day field applies, Escape closes without applying (the span held stays as it was). What the panel
// holds is a draft: nothing reaches the owner until Apply or Clear. The span rules are zorel-model's `calendar`.
use std::{cell::Cell, rc::Rc};

use gpui_kit::{
    assets::IconName,
    component::{
        Selectable,
        input::{Input, InputEvent, InputState},
        popover::Popover,
    },
    *,
};
use jiff::civil::Date;
use rust_i18n::t;
use zorel_model::calendar::{self, DateOrder, Draft, Preset};

use crate::{
    format, theme,
    theme::tokens,
    ui::{
        button::{Button, Size, Variant},
        calendar::{MonthGrid, OnDraft},
        field,
        icon::{self, icon},
        layout, motion, space,
        type_scale::{Step, TypeStep},
    },
};

/// What the field hands its owner: the span applied (earlier day first), or None when cleared.
pub type OnSpan = Rc<dyn Fn(Option<(Date, Date)>, &mut Window, &mut App) + 'static>;
/// Shuts the panel.
type Dismiss = Rc<dyn Fn(&mut Window, &mut App) + 'static>;

/// The mask of a typed day: two digits, two digits, four digits, in the locale's order.
const MASK: &str = "99/99/9999";

#[derive(IntoElement)]
pub struct DateRangeField {
    id: ElementId,
    name: SharedString,
    value: Option<(Date, Date)>,
    today: Date,
    max: Option<Date>,
    on_change: OnSpan,
}

impl DateRangeField {
    /// `name` is the field's accessible name; `today` the person's own day (the quick spans end on it).
    pub fn new(
        id: impl Into<ElementId>,
        name: impl Into<SharedString>,
        value: Option<(Date, Date)>,
        today: Date,
        on_change: OnSpan,
    ) -> Self {
        Self {
            id: id.into(),
            name: name.into(),
            value,
            today,
            max: None,
            on_change,
        }
    }

    /// The last day that can be picked (the audit log: today, no future days).
    pub fn max(mut self, day: Date) -> Self {
        self.max = Some(day);
        self
    }
}

impl RenderOnce for DateRangeField {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let key = self.id.to_string();
        // The trigger's width, measured each frame: the panel is at least that wide.
        let width = window
            .use_keyed_state(SharedString::from(format!("{key}-width")), cx, |_, _| {
                Rc::new(Cell::new(Pixels::ZERO))
            })
            .read(cx)
            .clone();
        let trigger = RangeTrigger {
            id: SharedString::from(format!("{key}-trigger")).into(),
            name: self.name,
            value: self.value,
            open: false,
            width: width.clone(),
            on_clear: self.value.is_some().then(|| self.on_change.clone()),
        };
        let (panel_key, enter_key) = (
            SharedString::from(format!("{key}-panel-state")),
            SharedString::from(format!("{key}-enter")),
        );
        let (value, today, max, on_change) = (self.value, self.today, self.max, self.on_change);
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
                let (key, on_change, width) = (key.clone(), on_change.clone(), width.clone());
                let panel = window.use_keyed_state(panel_key.clone(), cx, move |window, cx| {
                    RangePanel::new(key, value, today, max, on_change, dismiss, width, window, cx)
                });
                motion::enter(div().child(panel), enter_key.clone(), motion::MENU_IN_MS, -4.)
            })
    }
}

/// The closed field: the calendar, the span or "Any day", and the × while a span is held.
#[derive(IntoElement)]
struct RangeTrigger {
    id: ElementId,
    name: SharedString,
    value: Option<(Date, Date)>,
    open: bool,
    width: Rc<Cell<Pixels>>,
    on_clear: Option<OnSpan>,
}

impl Selectable for RangeTrigger {
    fn selected(mut self, selected: bool) -> Self {
        self.open = selected;
        self
    }

    fn is_selected(&self) -> bool {
        self.open
    }
}

impl RenderOnce for RangeTrigger {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let p = theme::palette(window);
        let pointer = motion::pointer(&self.id, window, cx);
        let lit = pointer.read(cx).hovered || self.open;
        let key = self.id.to_string();
        let (text, tone) = match self.value {
            Some((a, b)) => (format::day_span(a, b, format::lang()), p.text),
            None => (t!("dateRange.any").into_owned(), p.text_muted),
        };
        let clear = self.on_clear.map(|on_clear| {
            div()
                .id(SharedString::from(format!("{key}-clear")))
                .test_support()
                .role(Role::Button)
                .aria_label(t!("dateRange.clearName").into_owned())
                .flex()
                .flex_none()
                .items_center()
                .justify_center()
                .size(px(space::X5))
                .rounded_full()
                .bg(p.bg_control)
                .cursor_pointer()
                .child(icon(IconName::Close, icon::XS).text_color(p.text_secondary))
                // On the press, before the field's own press opens the panel.
                .on_mouse_down(MouseButton::Left, move |_, window, cx| {
                    cx.stop_propagation();
                    on_clear(None, window, cx);
                })
        });
        let width = self.width;
        let row = div()
            .id(self.id.clone())
            .test_support()
            .role(Role::ComboBox)
            .aria_label(self.name)
            .aria_expanded(self.open)
            .relative()
            .flex()
            .items_center()
            .gap(px(space::X2))
            .w_full()
            .h(px(tokens::FIELD_H))
            .px(px(space::X2_5))
            .rounded(px(tokens::RADIUS_CONTROL))
            .border_1()
            .border_color(if lit { p.text_dim } else { p.border_strong })
            .bg(p.bg_field)
            .cursor_pointer()
            .type_size(Step::Body)
            .child(icon(IconName::Calendar, icon::MD).text_color(p.text_dim))
            .child(div().flex_1().min_w_0().truncate().text_color(tone).child(text))
            .children(clear)
            .child(
                canvas(move |b, _, _| width.set(b.size.width), |_, _, _, _| {})
                    .absolute()
                    .size_full()
                    .top_0()
                    .left_0(),
            );
        motion::track(row, &pointer)
    }
}

/// The open panel: the draft span, the two typed days and the grid. Kept while the panel is open; a new one, from the
/// span held, each time it opens.
struct RangePanel {
    id: String,
    draft: Draft,
    order: DateOrder,
    today: Date,
    max: Option<Date>,
    from: Entity<InputState>,
    to: Entity<InputState>,
    /// A typed day that was not taken (From, To), and why.
    errors: [Option<String>; 2],
    grid: Entity<MonthGrid>,
    width: Rc<Cell<Pixels>>,
    on_change: OnSpan,
    dismiss: Dismiss,
    _typing: Vec<Subscription>,
}

impl RangePanel {
    #[allow(clippy::too_many_arguments)]
    fn new(
        id: String,
        value: Option<(Date, Date)>,
        today: Date,
        max: Option<Date>,
        on_change: OnSpan,
        dismiss: Dismiss,
        width: Rc<Cell<Pixels>>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let order = DateOrder::of(format::lang());
        let draft = Draft::of(value);
        let mut field = |day: Option<Date>| {
            cx.new(|cx| {
                let mut input = InputState::new(window, cx)
                    .mask_pattern(MASK)
                    .placeholder(t!("dateRange.pattern").into_owned());
                if let Some(day) = day {
                    input.set_value(calendar::typed(day, order), window, cx);
                }
                input
            })
        };
        let (from, to) = (field(draft.start), field(draft.end));
        let typing = [(from.clone(), 0), (to.clone(), 1)]
            .into_iter()
            .map(|(input, end)| {
                cx.subscribe_in(
                    &input,
                    window,
                    move |this, _, event: &InputEvent, window, cx| match event {
                        InputEvent::Change => this.typed(end, cx),
                        InputEvent::PressEnter { .. } => this.apply(window, cx),
                        _ => {}
                    },
                )
            })
            .collect();
        let panel = cx.entity().downgrade();
        let on_draft: OnDraft = Rc::new(move |draft, window, cx| {
            let _ = panel.update(cx, |this, cx| this.picked(draft, window, cx));
        });
        let grid_id = format!("{id}-grid");
        let grid = cx.new(|cx| MonthGrid::span(grid_id, draft, today, (None, max), on_draft, window, cx));
        Self {
            id,
            draft,
            order,
            today,
            max,
            from,
            to,
            errors: [None, None],
            grid,
            width,
            on_change,
            dismiss,
            _typing: typing,
        }
    }

    /// A day typed in From (`end` 0) or To (1). Half typed, nothing changes; a whole day is taken when it exists and
    /// is within the bounds, or shows why it is not; an emptied field opens that end.
    fn typed(&mut self, end: usize, cx: &mut Context<Self>) {
        let input = if end == 0 { &self.from } else { &self.to };
        let text = input.read(cx).value().to_string();
        let digits = text.chars().filter(char::is_ascii_digit).count();
        let (day, error) = match calendar::parse_typed(&text, self.order) {
            _ if digits == 0 => (None, None),
            _ if digits < 8 => {
                self.errors[end] = None;
                cx.notify();
                return;
            }
            None => (None, Some(t!("dateRange.invalid").into_owned())),
            Some(day) if !calendar::within(day, None, self.max) => {
                (None, Some(t!("dateRange.outside").into_owned()))
            }
            Some(day) => (Some(day), None),
        };
        self.errors[end] = error.clone();
        if error.is_some() {
            cx.notify();
            return;
        }
        if end == 0 {
            self.draft.start = day;
        } else {
            self.draft.end = day;
        }
        let draft = self.draft;
        self.grid.update(cx, |grid, cx| grid.set_draft(draft, day, cx));
        cx.notify();
    }

    /// The grid picked a day: the draft and the typed days follow it.
    fn picked(&mut self, draft: Draft, window: &mut Window, cx: &mut Context<Self>) {
        self.draft = draft;
        self.write_fields(window, cx);
        cx.notify();
    }

    /// A quick span, kept within the bounds; the grid shows its last month.
    fn preset(&mut self, preset: Preset, window: &mut Window, cx: &mut Context<Self>) {
        let span = calendar::clamp_span(preset.span(self.today), None, self.max);
        self.draft = Draft::of(Some(span));
        self.write_fields(window, cx);
        let draft = self.draft;
        self.grid.update(cx, |grid, cx| grid.set_draft(draft, Some(span.1), cx));
        cx.notify();
    }

    /// Writes the draft's ends into the day fields (no Change event: `set_value` emits none) and clears their errors.
    fn write_fields(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let order = self.order;
        for (input, day) in [(&self.from, self.draft.start), (&self.to, self.draft.end)] {
            let text = day.map(|d| calendar::typed(d, order)).unwrap_or_default();
            input.update(cx, |input, cx| input.set_value(text, window, cx));
        }
        self.errors = [None, None];
    }

    /// The span Apply would hand over: a whole one, with no day field in error.
    fn ready(&self) -> Option<(Date, Date)> {
        self.draft
            .complete()
            .filter(|_| self.errors.iter().all(Option::is_none))
    }

    fn apply(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(span) = self.ready() {
            (self.on_change)(Some(span), window, cx);
            (self.dismiss)(window, cx);
        }
    }

    fn clear(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        (self.on_change)(None, window, cx);
        (self.dismiss)(window, cx);
    }
}

impl Render for RangePanel {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl RangePanel {
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let id = self.id.clone();
        let day_field = |end: &str, label: String, input: &Entity<InputState>| {
            div()
                .flex()
                .flex_col()
                .flex_1()
                .min_w_0()
                .gap(px(space::X1))
                .child(div().type_size(Step::Small).text_color(p.text_muted).child(label))
                .child(
                    field::frame_sm(Input::new(input).appearance(false), p)
                        .id(SharedString::from(format!("{id}-{end}")))
                        .test_support(),
                )
        };
        let error = self.errors.iter().flatten().next().cloned().map(|error| {
            div()
                .id(SharedString::from(format!("{id}-error")))
                .test_support()
                .type_size(Step::Small)
                .text_color(p.danger)
                .child(error)
        });
        let typed = div()
            .flex()
            .gap(px(space::X2))
            .child(day_field("from", t!("dateRange.from").into_owned(), &self.from))
            .child(day_field("to", t!("dateRange.to").into_owned(), &self.to));
        let presets = div()
            .flex()
            .flex_wrap()
            .gap(px(space::X1))
            .children(Preset::ALL.map(|preset| {
                Button::new(
                    SharedString::from(format!("{id}-preset-{}", preset.key())),
                    t!(format!("dateRange.presets.{}", preset.key())).into_owned(),
                )
                .variant(Variant::Ghost)
                .size(Size::Xs)
                .on_click(cx.listener(move |this, _, window, cx| this.preset(preset, window, cx)))
            }));
        let footer = div()
            .flex()
            .items_center()
            .justify_between()
            .gap(px(space::X2))
            .child(
                Button::new(
                    SharedString::from(format!("{id}-clear-all")),
                    t!("dateRange.clear").into_owned(),
                )
                .variant(Variant::Ghost)
                .size(Size::Sm)
                .on_click(cx.listener(|this, _, window, cx| this.clear(window, cx))),
            )
            .child(
                Button::new(
                    SharedString::from(format!("{id}-apply")),
                    t!("dateRange.apply").into_owned(),
                )
                .variant(Variant::Primary)
                .size(Size::Sm)
                .disabled(self.ready().is_none())
                .on_click(cx.listener(|this, _, window, cx| this.apply(window, cx))),
            );
        let width = self.width.get().max(px(layout::MENU_W));
        layout::panel(SharedString::from(format!("{id}-panel")), p)
            .w(width)
            .flex()
            .flex_col()
            .gap(px(space::X3))
            .child(typed)
            .children(error)
            .child(self.grid.clone())
            .child(presets)
            .child(div().h(px(layout::HAIRLINE)).bg(p.border))
            .child(footer)
    }
}

#[cfg(test)]
mod tests {
    use std::{cell::RefCell, rc::Rc};

    use gpui_kit::{
        AppContext as _, Context, IntoElement, Render, TestAppContext, Window, WindowHandle, base::Root,
        test::TestWindowExt,
    };
    use jiff::civil::{Date, date};
    use zorel_model::calendar::DateOrder;

    use super::{DateRangeField, OnSpan};
    use crate::screens::home::harness;

    /// Today in the tests is a fixed day; the field picks up to it, as the audit log's does.
    fn today() -> Date {
        date(2026, 11, 17)
    }

    fn day(key: Date) -> String {
        format!("days-grid-day-{}", zorel_model::calendar::key(key))
    }

    type Applied = Rc<RefCell<Vec<Option<(Date, Date)>>>>;

    /// A range field whose applied spans are kept, holding `value`.
    struct Host {
        value: Option<(Date, Date)>,
        applied: Applied,
    }

    impl Render for Host {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            let applied = self.applied.clone();
            let on_change: OnSpan = Rc::new(move |span, _, _| applied.borrow_mut().push(span));
            DateRangeField::new("days", "Days", self.value, today(), on_change).max(today())
        }
    }

    fn open(cx: &mut TestAppContext, value: Option<(Date, Date)>) -> (WindowHandle<Root>, Applied) {
        harness::globals(cx);
        let applied: Applied = Rc::default();
        let window = cx.update(|cx| {
            let (window, _) = gpui_kit::open_window(harness::options(), cx, {
                let applied = applied.clone();
                move |_, cx| cx.new(move |_| Host { value, applied })
            })
            .expect("the window opens");
            window.downcast::<Root>().expect("the root")
        });
        (window, applied)
    }

    fn act(cx: &mut TestAppContext, window: WindowHandle<Root>, f: impl FnOnce(&mut Window, &mut gpui_kit::App)) {
        cx.update_window(window.into(), |_, window, cx| f(window, cx))
            .expect("the window is open");
        cx.run_until_parked();
    }

    fn click(cx: &mut TestAppContext, window: WindowHandle<Root>, id: String) {
        act(cx, window, |w, cx| w.click(id, cx));
    }

    /// Draws a frame and reads the element with this id: (on screen, disabled, selected).
    fn read(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) -> Option<(Option<bool>, Option<bool>)> {
        cx.update_window(window.into(), |_, window, cx| {
            window.render_frame(cx);
            window.try_find(id.to_string()).map(|e| (e.disabled(), e.selected()))
        })
        .expect("the window is open")
    }

    /// Whether Apply is on screen and disabled (an enabled button reports no flag).
    fn apply_disabled(cx: &mut TestAppContext, window: WindowHandle<Root>) -> Option<bool> {
        read(cx, window, "days-apply").map(|(disabled, _)| disabled == Some(true))
    }

    #[gpui_kit::test]
    async fn two_clicks_make_a_span_and_apply_hands_it_over(cx: &mut TestAppContext) {
        let (window, applied) = open(cx, None);
        assert!(
            read(cx, window, &day(date(2026, 11, 10))).is_none(),
            "the panel is shut at first"
        );
        click(cx, window, "days-trigger".into());
        assert_eq!(apply_disabled(cx, window), Some(true), "nothing to apply yet");
        click(cx, window, day(date(2026, 11, 10)));
        assert_eq!(apply_disabled(cx, window), Some(true), "one end is not a span");
        click(cx, window, day(date(2026, 11, 14)));
        assert_eq!(apply_disabled(cx, window), Some(false), "two ends are");
        click(cx, window, "days-apply".into());
        assert_eq!(*applied.borrow(), vec![Some((date(2026, 11, 10), date(2026, 11, 14)))]);
        assert!(read(cx, window, "days-apply").is_none(), "applying shuts the panel");
    }

    #[gpui_kit::test]
    async fn a_second_click_before_the_first_swaps_the_ends(cx: &mut TestAppContext) {
        let (window, applied) = open(cx, None);
        click(cx, window, "days-trigger".into());
        click(cx, window, day(date(2026, 11, 14)));
        click(cx, window, day(date(2026, 11, 3)));
        click(cx, window, "days-apply".into());
        assert_eq!(*applied.borrow(), vec![Some((date(2026, 11, 3), date(2026, 11, 14)))]);
    }

    #[gpui_kit::test]
    async fn a_quick_span_sets_the_draft_ending_today(cx: &mut TestAppContext) {
        let (window, applied) = open(cx, None);
        click(cx, window, "days-trigger".into());
        click(cx, window, "days-preset-last7".into());
        assert_eq!(
            read(cx, window, &day(date(2026, 11, 11))).and_then(|(_, selected)| selected),
            Some(true),
            "the span's first day is an end"
        );
        click(cx, window, "days-apply".into());
        assert_eq!(*applied.borrow(), vec![Some((date(2026, 11, 11), today()))]);
    }

    #[gpui_kit::test]
    async fn a_typed_day_that_does_not_exist_is_not_taken(cx: &mut TestAppContext) {
        let (window, applied) = open(cx, None);
        click(cx, window, "days-trigger".into());
        click(cx, window, "days-to".into());
        act(cx, window, |w, cx| w.input("2222222222", cx));
        assert!(read(cx, window, "days-error").is_some(), "a quiet error says why");
        click(cx, window, day(date(2026, 11, 10)));
        click(cx, window, day(date(2026, 11, 12)));
        assert_eq!(
            apply_disabled(cx, window),
            Some(false),
            "a pick writes the fields again and clears the error"
        );
        assert!(read(cx, window, "days-error").is_none());
        assert!(applied.borrow().is_empty(), "nothing reaches the owner before Apply");
    }

    #[gpui_kit::test]
    async fn a_typed_day_is_taken_and_the_calendar_moves_to_it(cx: &mut TestAppContext) {
        let (window, _) = open(cx, None);
        click(cx, window, "days-trigger".into());
        let october = date(2026, 10, 20);
        let typed = zorel_model::calendar::typed(october, DateOrder::of(crate::format::lang()));
        click(cx, window, "days-from".into());
        act(cx, window, |w, cx| w.input(&typed.replace('/', ""), cx));
        assert!(read(cx, window, "days-error").is_none(), "a real day shows no error");
        assert_eq!(
            read(cx, window, &day(october)).and_then(|(_, selected)| selected),
            Some(true),
            "the grid shows October with the typed day as the start"
        );
    }

    #[gpui_kit::test]
    async fn escape_shuts_the_panel_and_keeps_the_span_held(cx: &mut TestAppContext) {
        let held = (date(2026, 11, 2), date(2026, 11, 4));
        let (window, applied) = open(cx, Some(held));
        click(cx, window, "days-trigger".into());
        click(cx, window, day(date(2026, 11, 10)));
        act(cx, window, |w, cx| w.press("escape", cx));
        assert!(read(cx, window, "days-apply").is_none(), "escape shuts the panel");
        assert!(applied.borrow().is_empty(), "and applies nothing");
        click(cx, window, "days-trigger".into());
        assert_eq!(
            read(cx, window, &day(held.0)).and_then(|(_, selected)| selected),
            Some(true),
            "it opens again on the span held, not the abandoned draft"
        );
        assert_eq!(apply_disabled(cx, window), Some(false));
    }

    #[gpui_kit::test]
    async fn days_after_the_last_one_do_not_pick(cx: &mut TestAppContext) {
        let (window, _) = open(cx, None);
        click(cx, window, "days-trigger".into());
        click(cx, window, day(date(2026, 11, 20)));
        click(cx, window, day(date(2026, 11, 21)));
        assert_eq!(apply_disabled(cx, window), Some(true), "future days pick nothing");
        assert_eq!(
            read(cx, window, &day(date(2026, 11, 20))).and_then(|(_, selected)| selected),
            Some(false)
        );
    }

    #[gpui_kit::test]
    async fn the_cross_clears_the_span_without_opening_the_panel(cx: &mut TestAppContext) {
        let (window, applied) = open(cx, Some((date(2026, 11, 2), date(2026, 11, 4))));
        click(cx, window, "days-trigger-clear".into());
        assert_eq!(*applied.borrow(), vec![None]);
        assert!(read(cx, window, "days-apply").is_none(), "the panel stays shut");
    }
}
