// A select (the approved select prototype, 2026-11-17). Up to SEARCH_AT options it is a plain select: the trigger is a
// control-radius button (a quiet ghost in a strip, or a form's field with `filled`) showing the choice (its mark, its
// name, an optional detail on the right) or a muted "Choose…", and a chevron that turns while open. Past SEARCH_AT it is a
// combobox: the trigger is itself the text field (the field tone, at the select's height); a click or focus opens the
// list with the field ready to type, the current value as its placeholder, and typing filters the list live (accents and
// case ignored, the label and each option's extra keys searched: zorel-model search.rs). An × clears what was typed.
// The list floats on `layout::panel` (card radius, inset 8) exactly as wide as the trigger (wider, up to LIST_W, only
// for a narrow trigger), under it or above it when there is no room below; rows at the item radius (RADIUS_ITEM), concentric with it:
// optional group headings, a second line, a detail on the right, disabled options greyed, ✓ on the chosen one; the part
// of a name that matched is bold on a faint accent wash. A searchable list ends in a quiet footer: the keys and the count.
// Keys, the same for both: ↑/↓ move the highlight over the enabled options shown (wrapping), Enter picks it (or opens),
// Esc closes keeping the old value, Tab closes and moves on; Space opens a plain one. The pointer moves the highlight;
// a click picks without the field losing focus; a click outside closes and keeps the old value. The list enters in
// MENU_IN_MS (ui/motion, which honours reduced motion); colours ease (motion::color).
use std::{cell::Cell, f32::consts::PI, ops::Range, rc::Rc};

use gpui_kit::{
    assets::IconName,
    base::{Align, POPUP_PRIORITY, Placement, Positioner},
    component::input::{Input, InputEvent, InputState},
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use zorel_model::search;

use crate::ui::icon::{self, icon};
use crate::ui::space;
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    theme::{self, tokens},
    ui::{face::AgentFace, layout, motion},
};

/// What an option shows before its name.
#[derive(Clone, PartialEq, Default)]
pub enum Mark {
    #[default]
    None,
    Face(usize),
    Icon(IconName),
}

/// One choice. Only `id`, `label` and `mark` are needed; the rest enrich a long list (`..Default::default()`).
#[derive(Clone, PartialEq, Default)]
pub struct SelectOption {
    pub id: String,
    pub label: SharedString,
    pub mark: Mark,
    /// A second, muted line under the name (a zone's full id, an option's hint).
    pub detail: Option<SharedString>,
    /// A muted detail on the right, shown in the trigger too (a zone's UTC offset).
    pub side: Option<SharedString>,
    /// More words the search finds it by (a zone's region and offset, an agent's provider).
    pub keys: Vec<String>,
    /// The heading it sits under; consecutive options with the same group share one heading.
    pub group: Option<SharedString>,
    /// Shown greyed, skipped by the keys, never picked.
    pub disabled: bool,
}

/// More options than this and the select is a combobox (the web's SEARCH_AT).
pub const SEARCH_AT: usize = 8;

/// The options that match what is typed (accents and case ignored; the label and the extra keys), each with the
/// part of its label that matched; all of them, nothing marked, with nothing typed.
pub fn matching<'a>(options: &'a [SelectOption], query: &str) -> Vec<(&'a SelectOption, Option<Range<usize>>)> {
    options
        .iter()
        .filter_map(|o| search::hit(&o.label, &o.keys, query).map(|hit| (o, hit.in_label)))
        .collect()
}

pub type OnPick = Rc<dyn Fn(&str, &mut Window, &mut App) + 'static>;

/// The key context the select's bindings live in: deeper than a dialog's, so Esc closes the list first.
const CONTEXT: &str = "ZorelSelect";

actions!(zorel_select, [Up, Down, Confirm, Cancel, Leave]);

/// Marks that the select's key bindings are installed (once, the first time a select draws).
struct KeysBound;

impl Global for KeysBound {}

fn bind_keys(cx: &mut App) {
    if cx.has_global::<KeysBound>() {
        return;
    }
    cx.set_global(KeysBound);
    cx.bind_keys([
        KeyBinding::new("up", Up, Some(CONTEXT)),
        KeyBinding::new("down", Down, Some(CONTEXT)),
        KeyBinding::new("enter", Confirm, Some(CONTEXT)),
        KeyBinding::new("escape", Cancel, Some(CONTEXT)),
        KeyBinding::new("tab", Leave, Some(CONTEXT)),
        KeyBinding::new("shift-tab", Leave, Some(CONTEXT)),
    ]);
}

#[derive(IntoElement)]
pub struct Select {
    id: ElementId,
    /// What screen readers call it ("Project").
    name: SharedString,
    options: Vec<SelectOption>,
    selected: String,
    /// Shown before the choice in the trigger (the project's folder).
    prefix: Option<IconName>,
    /// Names the choice in the trigger ("Canal:" before "Todos"), so two filters that read the same stay apart.
    lead: Option<SharedString>,
    /// The combobox field's placeholder when nothing is chosen (default "Search…").
    search: Option<SharedString>,
    on_pick: OnPick,
    /// A form's field (the text fields' wash, hairline and height, the row's width), not a quiet toolbar choice.
    filled: bool,
    /// A filled field that shares its row with another (Início and Fim): it takes the room it's given, no minimum.
    shrinks: bool,
    /// A setting's choice (the prototype's pill): the control fill, no line and no chevron, at the small control height.
    pill: bool,
}

impl Select {
    pub fn filled(mut self) -> Self {
        self.filled = true;
        self
    }

    /// A filled field that may be narrower than a pill (two side by side in a dialog).
    pub fn shrinks(mut self) -> Self {
        self.filled = true;
        self.shrinks = true;
        self
    }

    /// The pill a settings row ends in; a combobox keeps its field look.
    pub fn pill(mut self) -> Self {
        self.pill = true;
        self
    }

    pub fn new(
        id: impl Into<ElementId>,
        name: impl Into<SharedString>,
        options: Vec<SelectOption>,
        selected: impl Into<String>,
        on_pick: OnPick,
    ) -> Self {
        Self {
            id: id.into(),
            name: name.into(),
            options,
            selected: selected.into(),
            prefix: None,
            lead: None,
            search: None,
            on_pick,
            filled: false,
            shrinks: false,
            pill: false,
        }
    }

    pub fn prefix(mut self, icon: IconName) -> Self {
        self.prefix = Some(icon);
        self
    }

    pub fn lead(mut self, text: impl Into<SharedString>) -> Self {
        self.lead = Some(text.into());
        self
    }

    pub fn search(mut self, placeholder: impl Into<SharedString>) -> Self {
        self.search = Some(placeholder.into());
        self
    }
}

/// A select's state while it lives on screen: open or not, the highlighted option (by id, so filtering keeps it), the
/// trigger's focus and box, and the combobox's field. The props of the last draw are kept too, so the keys and the
/// field's events act on what is shown.
struct State {
    open: bool,
    active: Option<String>,
    /// Scroll the highlighted row into view on the next draw (after a key moved it).
    reveal: bool,
    focus: FocusHandle,
    query: Option<Entity<InputState>>,
    trigger: Rc<Cell<Bounds<Pixels>>>,
    scroll: ScrollHandle,
    options: Rc<Vec<SelectOption>>,
    selected: String,
    search: SharedString,
    on_pick: Option<OnPick>,
    _subscriptions: Vec<Subscription>,
}

impl State {
    fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let focus = cx.focus_handle().tab_stop(true);
        let subscriptions = vec![
            // A combobox opens as soon as it takes focus (a click or Tab), with the field ready to type.
            cx.on_focus_in(&focus, window, |this, window, cx| {
                if this.searchable() {
                    this.show(window, cx);
                }
            }),
            // Focus that leaves (Tab, a click on another field) closes it, keeping the old value.
            cx.on_focus_out(&focus, window, |this, _, window, cx| this.close(window, cx)),
        ];
        Self {
            open: false,
            active: None,
            reveal: false,
            focus,
            query: None,
            trigger: Rc::new(Cell::new(Bounds::default())),
            scroll: ScrollHandle::new(),
            options: Rc::new(Vec::new()),
            selected: String::new(),
            search: SharedString::default(),
            on_pick: None,
            _subscriptions: subscriptions,
        }
    }

    fn searchable(&self) -> bool {
        self.options.len() > SEARCH_AT
    }

    /// The combobox's field, made the first time the select is long enough to need it.
    fn ensure_query(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.query.is_some() {
            return;
        }
        let query = cx.new(|cx| InputState::new(window, cx));
        let changes = cx.subscribe_in(&query, window, |this, query, event: &InputEvent, window, cx| {
            if !matches!(event, InputEvent::Change) {
                return;
            }
            // Typing filters: the highlight goes to the first option left, and a closed list opens.
            if !this.open && !query.read(cx).value().is_empty() {
                this.show(window, cx);
            }
            this.active = this.pickable(cx).first().cloned();
            this.reveal = true;
            cx.notify();
        });
        self._subscriptions.push(changes);
        self.query = Some(query);
    }

    fn typed(&self, cx: &App) -> String {
        match (&self.query, self.open) {
            (Some(q), true) => q.read(cx).value().to_string(),
            _ => String::new(),
        }
    }

    /// The ids the keys move over: the enabled options shown, in order.
    fn pickable(&self, cx: &App) -> Vec<String> {
        matching(&self.options, &self.typed(cx))
            .into_iter()
            .filter(|(o, _)| !o.disabled)
            .map(|(o, _)| o.id.clone())
            .collect()
    }

    fn chosen(&self) -> Option<&SelectOption> {
        self.options.iter().find(|o| o.id == self.selected)
    }

    fn show(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.open {
            return;
        }
        self.open = true;
        let chosen = self.chosen().filter(|o| !o.disabled).map(|o| o.id.clone());
        if let Some(query) = self.query.clone().filter(|_| self.searchable()) {
            let hint = self
                .chosen()
                .map(|o| o.label.clone())
                .unwrap_or_else(|| self.search.clone());
            query.update(cx, |q, cx| {
                q.set_value("", window, cx);
                q.set_placeholder(hint, window, cx);
            });
            query.read(cx).focus_handle(cx).focus(window, cx);
        } else {
            self.focus.focus(window, cx);
        }
        self.active = chosen.or_else(|| self.pickable(cx).first().cloned());
        self.reveal = true;
        cx.notify();
    }

    /// Closes the list; nothing is picked, so the old value stays. Focus stays on the trigger.
    fn close(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.open {
            return;
        }
        self.open = false;
        if let Some(query) = self.query.clone() {
            let typing = query.read(cx).focus_handle(cx).is_focused(window);
            query.update(cx, |q, cx| q.set_value("", window, cx));
            if typing {
                self.focus.focus(window, cx);
            }
        }
        cx.notify();
    }

    fn toggle(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.open {
            self.close(window, cx);
        } else {
            self.show(window, cx);
        }
    }

    fn pick(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        if self.options.iter().any(|o| o.id == id && o.disabled) {
            return;
        }
        self.close(window, cx);
        if let Some(on_pick) = self.on_pick.clone() {
            on_pick(id, window, cx);
        }
    }

    fn step(&mut self, down: bool, window: &mut Window, cx: &mut Context<Self>) {
        if !self.open {
            self.show(window, cx);
            return;
        }
        let ids = self.pickable(cx);
        let at = self.active.as_ref().and_then(|a| ids.iter().position(|i| i == a));
        self.active = search::step(at, ids.len(), down).map(|i| ids[i].clone());
        self.reveal = true;
        cx.notify();
    }

    fn on_up(&mut self, _: &Up, window: &mut Window, cx: &mut Context<Self>) {
        self.step(false, window, cx);
    }

    fn on_down(&mut self, _: &Down, window: &mut Window, cx: &mut Context<Self>) {
        self.step(true, window, cx);
    }

    fn on_confirm(&mut self, _: &Confirm, window: &mut Window, cx: &mut Context<Self>) {
        if !self.open {
            self.show(window, cx);
            return;
        }
        if let Some(id) = self.active.clone().filter(|a| self.pickable(cx).contains(a)) {
            self.pick(&id, window, cx);
        }
    }

    fn on_cancel(&mut self, _: &Cancel, window: &mut Window, cx: &mut Context<Self>) {
        if self.open {
            self.close(window, cx);
        } else {
            cx.propagate(); // a closed select leaves Escape to what holds it (a dialog closes)
        }
    }

    fn on_leave(&mut self, _: &Leave, window: &mut Window, cx: &mut Context<Self>) {
        self.close(window, cx);
        cx.propagate(); // the window's own Tab moves the focus on
    }

    fn on_space(&mut self, event: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        if event.keystroke.key == "space" && !self.searchable() {
            cx.stop_propagation();
            self.toggle(window, cx);
        }
    }

    /// A press on the trigger: a plain select opens or closes; a combobox opens (a press inside its open field only
    /// places the caret).
    fn on_press(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.searchable() {
            self.show(window, cx);
        } else {
            self.focus.focus(window, cx);
            self.toggle(window, cx);
        }
    }

    fn hover(&mut self, id: &str, cx: &mut Context<Self>) {
        if self.active.as_deref() != Some(id) {
            self.active = Some(id.to_string());
            cx.notify();
        }
    }

    fn clear(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(query) = self.query.clone() {
            query.update(cx, |q, cx| q.set_value("", window, cx));
            query.read(cx).focus_handle(cx).focus(window, cx);
        }
        self.active = self.pickable(cx).first().cloned();
        cx.notify();
    }
}

impl RenderOnce for Select {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        bind_keys(cx);
        let key = self.id.to_string();
        let state = window.use_keyed_state(self.id.clone(), cx, State::new);
        let searchable = self.options.len() > SEARCH_AT;
        let search = self.search.unwrap_or_else(|| t!("select.search").into_owned().into());
        state.update(cx, |s, cx| {
            s.options = Rc::new(self.options);
            s.selected = self.selected;
            s.search = search;
            s.on_pick = Some(self.on_pick);
            if searchable {
                s.ensure_query(window, cx);
            }
        });
        let s = state.read(cx);
        let (open, focus, bounds) = (s.open, s.focus.clone(), s.trigger.clone());
        let chosen = s.chosen().cloned();
        let query = s.query.clone().filter(|_| searchable);
        let field = query.clone().filter(|_| open);
        let typed = s.typed(cx);
        let p = theme::palette(window);

        let trigger_id = ElementId::from(SharedString::from(format!("{key}-trigger")));
        let lit_id = trigger_id.clone();
        let pointer = motion::pointer(&lit_id, window, cx);
        let lit = pointer.read(cx).hovered || open;
        let filled = self.filled;
        let shrinks = self.shrinks;
        // A combobox is a text field: the field's tone and hairline at the select's height.
        let pill = self.pill && !searchable;
        let field_tone = (filled || searchable) && !pill;
        let bg = motion::color(
            &trigger_id,
            "bg",
            match (field_tone, lit) {
                _ if pill && lit => p.bg_control_hover,
                _ if pill => p.bg_control,
                (true, _) => p.bg_field,
                (false, true) => p.bg_control_hover,
                (false, false) => motion::fade(p.bg_control_hover, 0.),
            },
            window,
            cx,
        );
        let fg = motion::color(
            &trigger_id,
            "fg",
            if lit { p.text } else { p.text_secondary },
            window,
            cx,
        );
        let width = bounds.get().size.width;
        let shown: AnyElement = match field {
            // Open, the field takes the trigger's place; its placeholder is the choice (see `show`), so it stays in view.
            Some(q) => div()
                .flex_1()
                .min_w_0()
                .text_color(p.text)
                .child(Input::new(&q).appearance(false))
                .into_any_element(),
            None => chosen_view(&key, chosen.as_ref(), filled || searchable, p).into_any_element(),
        };
        let row = div()
            .id(trigger_id.clone())
            .test_support()
            .role(Role::ComboBox)
            .aria_label(self.name.clone())
            .aria_expanded(open)
            .track_focus(&focus)
            .key_context(CONTEXT)
            .on_action(window.listener_for(&state, State::on_up))
            .on_action(window.listener_for(&state, State::on_down))
            .on_action(window.listener_for(&state, State::on_confirm))
            .on_action(window.listener_for(&state, State::on_cancel))
            .on_action(window.listener_for(&state, State::on_leave))
            .on_key_down(window.listener_for(&state, State::on_space))
            .on_mouse_down(MouseButton::Left, {
                let state = state.clone();
                move |_, window, cx| {
                    // The press decides where focus goes (the field or the trigger), not the trigger's own focusing.
                    window.prevent_default();
                    state.update(cx, |s, cx| s.on_press(window, cx))
                }
            })
            .relative()
            .flex()
            .flex_none()
            .items_center()
            .gap(px(space::X1_5))
            .px(px(space::X2_5))
            .rounded(px(tokens::RADIUS_CONTROL))
            .bg(bg)
            .cursor(if searchable {
                CursorStyle::IBeam
            } else {
                CursorStyle::PointingHand
            })
            .map(|r| {
                let r = if field_tone {
                    r.border_1()
                        .border_color(if lit { p.text_dim } else { p.border_strong })
                        .shadow(vec![layout::lit_top(p)])
                } else {
                    r
                };
                if pill {
                    return r.h(px(tokens::CONTROL_H_SM)).px(px(space::X3));
                }
                if filled {
                    // Full width of a form; never narrower than a pill, so one in a row's control slot (which sizes to
                    // its content) keeps its shape, closed and open.
                    let r = r.w_full().h(px(tokens::FIELD_H));
                    return if shrinks { r } else { r.min_w(px(layout::PILL_NARROW_W)) };
                }
                // A ghost combobox keeps its closed width while open, so the field doesn't jump.
                r.h(px(tokens::CONTROL_H_SM)).max_w(px(256.)).when(searchable, |r| {
                    r.min_w(px(layout::PILL_NARROW_W))
                        .when(open && width > Pixels::ZERO, |r| {
                            r.w(if field_tone {
                                width - px(2. * layout::HAIRLINE)
                            } else {
                                width
                            })
                        })
                })
            })
            .type_size(Step::Body)
            .text_color(fg)
            .when_some(self.prefix, |r, icon_name| r.child(icon(icon_name, icon::MD)))
            .when_some(self.lead, |r, lead| r.child(div().flex_none().child(lead)))
            .child(shown)
            .when(!typed.is_empty(), |r| {
                let state = state.clone();
                r.child(
                    div()
                        .id(SharedString::from(format!("{key}-clear")))
                        .test_support()
                        .role(Role::Button)
                        .aria_label(t!("select.clear").into_owned())
                        .flex()
                        .flex_none()
                        .items_center()
                        .justify_center()
                        .size(px(space::X5))
                        .rounded_full()
                        .bg(p.bg_control)
                        .cursor_pointer()
                        .child(icon(IconName::Close, icon::XS).text_color(p.text_secondary))
                        .on_mouse_down(MouseButton::Left, move |_, window, cx| {
                            cx.stop_propagation();
                            state.update(cx, |s, cx| s.clear(window, cx));
                        }),
                )
            })
            .when(!pill, |r| {
                r.child(
                    icon(IconName::ChevronDown, icon::XS)
                        .text_color(Rgba { a: 0.7, ..fg.into() })
                        .rotate(radians(if open { PI } else { 0. })),
                )
            })
            // The trigger's box, every frame: the list takes its width and hangs from it.
            .child(
                canvas(
                    {
                        let bounds = bounds.clone();
                        // The canvas fills the box inside the hairline: the trigger is a hairline wider each side.
                        move |b, _, _| bounds.set(if field_tone { b.dilate(px(layout::HAIRLINE)) } else { b })
                    },
                    |_, _, _, _| {},
                )
                .absolute()
                .size_full()
                .top_0()
                .left_0(),
            );
        let row = motion::track(row, &pointer);
        let list = open.then(|| list(&key, &state, &typed, searchable, window, cx));
        div()
            .when(filled, |d| d.w_full())
            .child(row)
            .when_some(list, |d, list| {
                d.child(
                    deferred(
                        Positioner::side(bounds.get())
                            .placement(Placement::Bottom)
                            .align(Align::Start)
                            .offset(px(space::X1_5))
                            .margin(px(space::X2))
                            .occlude()
                            .child(list),
                    )
                    .with_priority(POPUP_PRIORITY),
                )
            })
    }
}

/// The closed trigger's content: the choice's mark, name and right-side detail, or the muted placeholder.
fn chosen_view(key: &str, chosen: Option<&SelectOption>, grow: bool, p: &tokens::Palette) -> Div {
    let Some(c) = chosen else {
        return div()
            .min_w_0()
            .truncate()
            .when(grow, |d| d.flex_1())
            .text_color(p.text_muted)
            .child(t!("select.choose").into_owned());
    };
    div()
        .flex()
        .items_center()
        .gap(px(space::X1_5))
        .min_w_0()
        .when(grow, |d| d.flex_1())
        .children(mark(&format!("{key}-trigger-mark"), &c.mark))
        .child(
            div()
                .min_w_0()
                .truncate()
                .when(grow, |d| d.flex_1())
                .child(c.label.clone()),
        )
        .when_some(c.side.clone(), |d, side| {
            d.child(
                div()
                    .flex_none()
                    .type_step(Step::Small)
                    .text_color(p.text_muted)
                    .child(side),
            )
        })
}

/// The floating list: headings, rows, the empty line and (for a combobox) the footer.
fn list(
    key: &str,
    state: &Entity<State>,
    typed: &str,
    searchable: bool,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let p = theme::palette(window);
    let (options, selected, active, scroll, bounds, reveal) = {
        let s = state.read(cx);
        (
            s.options.clone(),
            s.selected.clone(),
            s.active.clone(),
            s.scroll.clone(),
            s.trigger.get(),
            s.reveal,
        )
    };
    let shown = matching(&options, typed);
    let total = options.len();
    let found = shown.iter().filter(|(o, _)| !o.disabled).count();
    let mut rows: Vec<AnyElement> = Vec::new();
    let mut group: Option<&SharedString> = None;
    let mut reveal_at = None;
    for (o, range) in &shown {
        if o.group.is_some() && o.group.as_ref() != group {
            group = o.group.as_ref();
            rows.push(heading(o.group.clone().unwrap_or_default(), p));
        }
        let lit = active.as_deref() == Some(o.id.as_str());
        if lit {
            reveal_at = Some(rows.len());
        }
        rows.push(option_row(
            key,
            o,
            range.clone(),
            o.id == selected,
            lit,
            state,
            window,
            cx,
        ));
    }
    if reveal && let Some(ix) = reveal_at {
        scroll.scroll_to_item(ix);
    }
    state.update(cx, |s, _| s.reveal = false);
    let width = bounds.size.width;
    let body = div()
        .id(SharedString::from(format!("{key}-rows")))
        .track_scroll(&scroll)
        .max_h(px(320.))
        .flex()
        .flex_col()
        .overflow_y_scroll()
        .children(rows)
        .when(shown.is_empty(), |b| {
            b.child(
                div()
                    .py(px(space::X4))
                    .px(px(space::X2_5))
                    .text_center()
                    .type_step(Step::Small)
                    .text_color(p.text_muted)
                    .child(t!("select.nothing", query = typed.trim()).into_owned()),
            )
        });
    let outside = state.clone();
    let surface = layout::panel(SharedString::from(format!("{key}-list")), p)
        .test_support()
        .role(Role::ListBox)
        .min_w(width)
        .max_w(width.max(px(layout::LIST_W)))
        .flex()
        .flex_col()
        .gap(px(space::X1))
        .child(body)
        .when(searchable, |l| {
            let count = if typed.trim().is_empty() {
                crate::i18n::tn("select.total", total as i64)
            } else {
                t!("select.count", shown = found, total = total).into_owned()
            };
            l.child(
                div()
                    .flex()
                    .gap(px(space::X3))
                    .pt(px(space::X1_5))
                    .px(px(space::X2_5))
                    .border_t_1()
                    .border_color(p.border)
                    .type_step(Step::Label)
                    .text_color(p.text_muted)
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .truncate()
                            .child(t!("select.keys").into_owned()),
                    )
                    .child(div().flex_none().child(count)),
            )
        })
        // A press outside closes it, keeping the old value; a press on the trigger is the trigger's own.
        .on_mouse_down_out(move |event, window, cx| {
            if !bounds.contains(&event.position) {
                outside.update(cx, |s, cx| s.close(window, cx));
            }
        });
    motion::enter(
        surface,
        SharedString::from(format!("{key}-enter")),
        motion::MENU_IN_MS,
        -4.,
    )
}

fn heading(label: SharedString, p: &tokens::Palette) -> AnyElement {
    div()
        .px(px(space::X2_5))
        .pt(px(space::X2))
        .pb(px(space::X0_5))
        .type_step(Step::Label)
        .text_color(p.text_muted)
        .child(label)
        .into_any_element()
}

#[allow(clippy::too_many_arguments)]
fn option_row(
    key: &str,
    o: &SelectOption,
    range: Option<Range<usize>>,
    selected: bool,
    lit: bool,
    state: &Entity<State>,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let p = theme::palette(window);
    let id = ElementId::from(SharedString::from(format!("{key}-option-{}", o.id)));
    let bg = motion::color(
        &id,
        "bg",
        if lit && !o.disabled {
            p.bg_control
        } else {
            motion::fade(p.bg_control, 0.)
        },
        window,
        cx,
    );
    let fg = match (o.disabled, lit || selected) {
        (true, _) => p.text_dim,
        (false, true) => p.text,
        (false, false) => p.text_secondary,
    };
    let highlights = range.map(|r| vec![(r, match_style(p))]).unwrap_or_default();
    let (hover, press, option) = (state.clone(), state.clone(), o.id.clone());
    let option_id = o.id.clone();
    div()
        .id(id.clone())
        .test_support()
        .role(Role::ListBoxOption)
        .aria_label(o.label.clone())
        .aria_selected(selected)
        .flex()
        .flex_none()
        .items_center()
        .gap(px(space::X2))
        .min_h(px(tokens::CONTROL_H)) // a comfortable row: the sidebar's height
        .py(px(space::X1))
        .px(px(space::X2_5))
        .rounded(px(tokens::RADIUS_ITEM))
        .bg(bg)
        .text_color(fg)
        .cursor(if o.disabled {
            CursorStyle::OperationNotAllowed
        } else {
            CursorStyle::PointingHand
        })
        .children(mark(&format!("{id}-mark"), &o.mark))
        .child(
            div()
                .flex_1()
                .min_w_0()
                .flex()
                .flex_col()
                .child(
                    div()
                        .truncate()
                        .child(StyledText::new(o.label.clone()).with_highlights(highlights)),
                )
                .when_some(o.detail.clone(), |d, detail| {
                    d.child(
                        div()
                            .truncate()
                            .type_step(Step::Small)
                            .text_color(p.text_muted)
                            .child(detail),
                    )
                }),
        )
        .when_some(o.side.clone(), |r, side| {
            r.child(
                div()
                    .flex_none()
                    .type_step(Step::Small)
                    .text_color(p.text_muted)
                    .child(side),
            )
        })
        .when(selected, |r| {
            r.child(icon(IconName::Check, icon::MD).text_color(p.accent_text))
        })
        .when(!o.disabled, |r| {
            r.on_mouse_move(move |_, _, cx| hover.update(cx, |s, cx| s.hover(&option_id, cx)))
                // The pick lands on the press, before anything can take the focus from the field.
                .on_mouse_down(MouseButton::Left, move |_, window, cx| {
                    cx.stop_propagation();
                    press.update(cx, |s, cx| s.pick(&option, window, cx));
                })
        })
        .into_any_element()
}

fn mark(key: &str, mark: &Mark) -> Option<AnyElement> {
    match mark {
        Mark::None => None,
        Mark::Face(tone) => Some(
            AgentFace::new(SharedString::from(key.to_string()), *tone)
                .size(16.)
                .into_any_element(),
        ),
        Mark::Icon(name) => Some(icon(*name, icon::MD).into_any_element()),
    }
}

/// How a search marks the part of a text that matched what is typed (a select's options, Settings' results).
pub fn match_style(p: &crate::theme::tokens::Palette) -> HighlightStyle {
    HighlightStyle {
        font_weight: Some(FontWeight::SEMIBOLD),
        color: Some(p.text.into()),
        background_color: Some(p.accent_faint.into()),
        ..Default::default()
    }
}

#[cfg(test)]
mod tests {
    use std::{cell::RefCell, rc::Rc};

    use gpui_kit::{
        AppContext as _, Context, InteractiveElement as _, IntoElement, ParentElement as _, Render, Styled as _,
        TestAppContext, Window, WindowHandle,
        base::Root,
        div,
        prelude::FluentBuilder as _,
        test::{TestSupportExt as _, TestWindowExt},
    };

    use super::{OnPick, Select, SelectOption, matching};
    use crate::screens::home::harness;

    fn options(names: &[&str]) -> Vec<SelectOption> {
        names
            .iter()
            .map(|n| SelectOption {
                id: n.to_lowercase().replace(' ', "-"),
                label: (*n).into(),
                ..Default::default()
            })
            .collect()
    }

    fn names(options: &[SelectOption], q: &str) -> Vec<String> {
        matching(options, q).iter().map(|(o, _)| o.label.to_string()).collect()
    }

    #[test]
    fn the_search_keeps_the_options_whose_name_or_keys_hold_what_is_typed() {
        let mut list = options(&["Atlas", "Zorel web", "São Paulo"]);
        list[0].keys = vec!["Anthropic".into()];
        assert_eq!(names(&list, "  "), ["Atlas", "Zorel web", "São Paulo"]);
        assert_eq!(names(&list, "WEB"), ["Zorel web"]);
        assert_eq!(names(&list, "sao"), ["São Paulo"], "accents fold");
        assert_eq!(names(&list, "anthro"), ["Atlas"], "the extra keys are searched");
        assert!(names(&list, "xyz").is_empty());
    }

    /// Twelve cities: a combobox (more than SEARCH_AT).
    const CITIES: [&str; 12] = [
        "Fortaleza",
        "São Paulo",
        "Manaus",
        "Belém",
        "Cuiabá",
        "Bogotá",
        "Lisboa",
        "Madri",
        "Berlim",
        "Paris",
        "Tóquio",
        "Sydney",
    ];

    /// A select in a window, with a box beside it to press outside; picks are kept, and the value follows them.
    struct Field {
        options: Vec<SelectOption>,
        value: Rc<RefCell<String>>,
        picked: Rc<RefCell<Vec<String>>>,
        filled: bool,
    }

    impl Render for Field {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            let (picked, value) = (self.picked.clone(), self.value.clone());
            let on_pick: OnPick = Rc::new(move |id, _, _| {
                picked.borrow_mut().push(id.to_string());
                *value.borrow_mut() = id.to_string();
            });
            let select = Select::new("t", "Test", self.options.clone(), self.value.borrow().clone(), on_pick)
                .when(self.filled, |s| s.filled());
            div()
                .size_full()
                .flex()
                .justify_between()
                .p(gpui_kit::px(crate::ui::space::X10)) // clear of the window's edge, which the list keeps a margin from
                .child(div().w(gpui_kit::px(crate::ui::layout::LIST_W + 80.)).child(select))
                .child(
                    gpui_kit::div()
                        .id("elsewhere")
                        .test_support()
                        .size(gpui_kit::px(crate::ui::space::X10)),
                )
        }
    }

    struct Open {
        window: WindowHandle<Root>,
        picked: Rc<RefCell<Vec<String>>>,
    }

    fn open(cx: &mut TestAppContext, options: Vec<SelectOption>, value: &str, filled: bool) -> Open {
        harness::globals(cx);
        let picked = Rc::new(RefCell::new(Vec::new()));
        let value = Rc::new(RefCell::new(value.to_string()));
        let window = cx.update(|cx| {
            let (window, _) = gpui_kit::open_window(harness::options(), cx, {
                let picked = picked.clone();
                move |_, cx| {
                    cx.new(move |_| Field {
                        options,
                        value,
                        picked,
                        filled,
                    })
                }
            })
            .expect("the window opens");
            window.downcast::<Root>().expect("the root")
        });
        Open { window, picked }
    }

    fn act(cx: &mut TestAppContext, w: WindowHandle<Root>, f: impl FnOnce(&mut Window, &mut gpui_kit::App)) {
        cx.update_window(w.into(), |_, window, cx| f(window, cx))
            .expect("the window is open");
        cx.run_until_parked();
    }

    /// The options drawn in the open list (none when it is shut).
    fn shown(cx: &mut TestAppContext, w: WindowHandle<Root>, ids: &[&str]) -> Vec<String> {
        harness::frame(cx, w, |window| {
            ids.iter()
                .filter(|id| window.try_find(format!("t-option-{id}")).is_some())
                .map(|id| id.to_string())
                .collect()
        })
    }

    fn is_open(cx: &mut TestAppContext, w: WindowHandle<Root>) -> bool {
        harness::frame(cx, w, |window| window.try_find("t-list".to_string()).is_some())
    }

    const IDS: [&str; 12] = [
        "fortaleza",
        "são-paulo",
        "manaus",
        "belém",
        "cuiabá",
        "bogotá",
        "lisboa",
        "madri",
        "berlim",
        "paris",
        "tóquio",
        "sydney",
    ];

    #[gpui_kit::test]
    async fn typing_in_the_field_filters_the_list_with_accents_folded(cx: &mut TestAppContext) {
        let o = open(cx, options(&CITIES), "fortaleza", false);
        act(cx, o.window, |w, cx| w.click("t-trigger", cx));
        assert_eq!(shown(cx, o.window, &IDS).len(), 12, "a click opens the whole list");
        act(cx, o.window, |w, cx| w.input("sao", cx));
        assert_eq!(shown(cx, o.window, &IDS), ["são-paulo"], "sao finds São Paulo");
        act(cx, o.window, |w, cx| w.click("t-clear", cx));
        assert_eq!(shown(cx, o.window, &IDS).len(), 12, "the × clears what was typed");
        act(cx, o.window, |w, cx| w.input("BOGOTA", cx));
        assert_eq!(shown(cx, o.window, &IDS), ["bogotá"]);
        act(cx, o.window, |w, cx| w.press("enter", cx));
        assert_eq!(*o.picked.borrow(), ["bogotá"], "Enter picks the one left");
        assert!(!is_open(cx, o.window), "a pick closes the list");
    }

    #[gpui_kit::test]
    async fn the_arrows_move_from_the_chosen_option_and_enter_picks(cx: &mut TestAppContext) {
        let o = open(cx, options(&CITIES), "fortaleza", false);
        act(cx, o.window, |w, cx| w.click("t-trigger", cx));
        act(cx, o.window, |w, cx| {
            w.press("down", cx);
            w.press("down", cx);
            w.press("enter", cx);
        });
        assert_eq!(*o.picked.borrow(), ["manaus"], "two down from Fortaleza");
    }

    #[gpui_kit::test]
    async fn escape_and_a_press_outside_close_keeping_the_old_value(cx: &mut TestAppContext) {
        let o = open(cx, options(&CITIES), "fortaleza", false);
        act(cx, o.window, |w, cx| w.click("t-trigger", cx));
        act(cx, o.window, |w, cx| {
            w.input("bog", cx);
            w.press("escape", cx);
        });
        assert!(!is_open(cx, o.window), "Esc closes");
        act(cx, o.window, |w, cx| w.click("t-trigger", cx));
        assert!(is_open(cx, o.window));
        assert_eq!(shown(cx, o.window, &IDS).len(), 12, "it reopens with nothing typed");
        act(cx, o.window, |w, cx| w.click("elsewhere", cx));
        assert!(!is_open(cx, o.window), "a press outside closes");
        assert!(o.picked.borrow().is_empty(), "neither picks anything");
    }

    #[gpui_kit::test]
    async fn a_disabled_option_is_skipped_by_the_keys_and_not_picked(cx: &mut TestAppContext) {
        let mut list = options(&CITIES);
        list[1].disabled = true;
        let o = open(cx, list, "fortaleza", false);
        act(cx, o.window, |w, cx| w.click("t-trigger", cx));
        act(cx, o.window, |w, cx| w.click("t-option-são-paulo", cx));
        assert!(o.picked.borrow().is_empty(), "a disabled option doesn't pick");
        act(cx, o.window, |w, cx| {
            w.press("down", cx);
            w.press("enter", cx);
        });
        assert_eq!(*o.picked.borrow(), ["manaus"], "down skips the disabled one");
    }

    #[gpui_kit::test]
    async fn a_click_on_an_option_picks_it(cx: &mut TestAppContext) {
        let o = open(cx, options(&CITIES), "fortaleza", false);
        act(cx, o.window, |w, cx| w.click("t-trigger", cx));
        act(cx, o.window, |w, cx| w.click("t-option-lisboa", cx));
        assert_eq!(*o.picked.borrow(), ["lisboa"]);
        assert!(!is_open(cx, o.window));
    }

    #[gpui_kit::test]
    async fn eight_options_or_fewer_stay_a_plain_select_with_keys(cx: &mut TestAppContext) {
        let o = open(cx, options(&CITIES[..5]), "fortaleza", false);
        act(cx, o.window, |w, cx| w.click("t-trigger", cx));
        act(cx, o.window, |w, cx| w.input("sao", cx));
        assert_eq!(shown(cx, o.window, &IDS).len(), 5, "no field: typing filters nothing");
        harness::frame(cx, o.window, |w| {
            assert!(w.try_find("t-clear".to_string()).is_none(), "no search clear button");
        });
        act(cx, o.window, |w, cx| {
            w.press("up", cx);
            w.press("enter", cx);
        });
        assert_eq!(*o.picked.borrow(), ["cuiabá"], "up wraps to the last");
    }

    #[gpui_kit::test]
    async fn a_filled_select_s_list_is_as_wide_as_its_trigger(cx: &mut TestAppContext) {
        let o = open(cx, options(&CITIES[..3]), "", true);
        harness::frame(cx, o.window, |w| {
            let trigger = w.find("t-trigger".to_string());
            assert!(trigger.visible());
        });
        act(cx, o.window, |w, cx| w.click("t-trigger", cx));
        harness::frame(cx, o.window, |w| {
            let (trigger, list) = (
                w.find("t-trigger".to_string()).bounds(),
                w.find("t-list".to_string()).bounds(),
            );
            assert_eq!(
                list.size.width, trigger.size.width,
                "the list takes the trigger's width"
            );
            assert_eq!(list.origin.x, trigger.origin.x, "aligned to its left edge");
        });
    }
}
