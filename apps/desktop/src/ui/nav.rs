// A navigation row: the sidebar's places, sections' projects and chats (and the screens to come). A leading mark (an
// icon or any element), a label that truncates with an optional detail line under it, a trailing element that a
// hover-only element (+, ⋯) replaces while hovered; open = the control wash. Rail mode shows only the mark, square.
// Hover eases in and out (ui/motion), so every list of places moves the same way.
//
// Trees (spec 022, parity 1.2): the sidebar's rows form `NavTree`s. A tree is one Tab stop, its cursor row (the row it
// last moved to or was pressed on, else the open one); the owner sets that stop on each row's `TreeRow`. Arrows, Home
// and End move focus among its rows, Left and Right fold a folder (or go to its parent or first child), typing jumps
// to a label, Alt with an arrow reorders within the row's group through the same callbacks a drag calls, and the Menu
// key or Shift+F10 opens the row's menu. The focus ring shows for keyboard focus only (focus_visible), as an inset
// ring in the ring token's width, so it moves nothing.

use std::{
    cell::Cell,
    rc::Rc,
    time::{Duration, Instant},
};

use gpui_kit::{assets::IconName, base::StyledExt as _, prelude::FluentBuilder, *};

use crate::ui::icon::{self, icon};
use crate::ui::space;
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    theme::{self, tokens, tokens::Palette},
    ui::motion,
};

type OnClick = Box<dyn Fn(&ClickEvent, &mut Window, &mut App) + 'static>;
/// What a dragged row carries: its group (only rows of the same group take the drop) and its id.
#[derive(Clone)]
pub struct DragRow {
    pub group: SharedString,
    pub id: SharedString,
    pub label: SharedString,
    /// What its ghost shows (ui/reorder::Ghost) and how wide it is.
    pub mark: crate::ui::reorder::DragMark,
    pub width: f32,
}

/// How a row takes part in a live reorder (ui/reorder): its payload, what to do while dragging over it, on a drop.
pub type Reorder = (DragRow, crate::ui::reorder::OnOver, crate::ui::reorder::OnDrop);

#[derive(IntoElement)]
pub struct NavRow {
    id: ElementId,
    label: SharedString,
    leading: Option<AnyElement>,
    icon: Option<IconName>,
    detail: Option<(SharedString, Option<Rgba>)>,
    trailing: Option<AnyElement>,
    on_hover: Option<AnyElement>,
    /// The hover control sits beside the trailing detail instead of over it.
    beside: bool,
    indent: f32,
    rail: bool,
    active: bool,
    emphasis: bool,
    disabled: bool,
    on_click: Option<OnClick>,
    menu: Option<crate::ui::menu::Items>,
    expanded: Option<bool>,
    reorder: Option<Reorder>,
    /// Being dragged: lifted in place while the list reorders around it.
    lifted: bool,
    /// A row in a card list (Home's blocks): the card row's height, roomier than the sidebar's.
    in_card: bool,
    /// The row sits in a card list: its corner follows the card's (concentric), at the height it already has.
    concentric: bool,
    /// The row as an item of a `NavTree`: its focus and place, and its nesting (1 at the top).
    tree: Option<(TreeRow, usize)>,
}

impl NavRow {
    pub fn new(id: impl Into<ElementId>, label: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            leading: None,
            icon: None,
            detail: None,
            trailing: None,
            on_hover: None,
            beside: false,
            indent: 0.,
            rail: false,
            in_card: false,
            concentric: false,
            active: false,
            emphasis: false,
            disabled: false,
            on_click: None,
            menu: None,
            expanded: None,
            reorder: None,
            lifted: false,
            tree: None,
        }
    }

    pub fn icon(mut self, icon: IconName) -> Self {
        self.icon = Some(icon);
        self
    }

    pub fn leading(mut self, element: impl IntoElement) -> Self {
        self.leading = Some(element.into_any_element());
        self
    }

    /// A second line under the label (a chat's live status), in a tone when given.
    pub fn detail(mut self, text: impl Into<SharedString>, tone: Option<Rgba>) -> Self {
        self.detail = Some((text.into(), tone));
        self
    }

    pub fn trailing(mut self, element: impl IntoElement) -> Self {
        self.trailing = Some(element.into_any_element());
        self
    }

    /// Shown instead of `trailing` while the row is hovered (+, ⋯).
    pub fn on_hover_trailing(mut self, element: impl IntoElement) -> Self {
        self.on_hover = Some(element.into_any_element());
        self
    }

    /// Keeps the trailing detail on hover: the control appears beside it (a model name stays readable).
    pub fn hover_beside(mut self) -> Self {
        self.beside = true;
        self
    }

    pub fn indent(mut self, px: f32) -> Self {
        self.indent = px;
        self
    }

    /// The folded sidebar: only the mark, in a 40px square.
    pub fn rail(mut self, rail: bool) -> Self {
        self.rail = rail;
        self
    }

    /// A row in a card list that keeps its height: only its corner follows the card's.
    pub fn concentric(mut self) -> Self {
        self.concentric = true;
        self
    }

    /// A row in a card list: the card row's height.
    pub fn in_card(mut self) -> Self {
        self.in_card = true;
        self
    }

    pub fn active(mut self, active: bool) -> Self {
        self.active = active;
        self
    }

    /// Medium weight without being open (a chat that waits for you).
    pub fn emphasis(mut self, emphasis: bool) -> Self {
        self.emphasis = emphasis;
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    /// A row that opens and closes what's under it (a project): screen readers hear its state.
    pub fn expanded(mut self, expanded: bool) -> Self {
        self.expanded = Some(expanded);
        self
    }

    /// Drag to reorder within the row's group, live (ui/reorder); a grip shows on hover at the row's start.
    pub fn reorder(mut self, reorder: Reorder) -> Self {
        self.reorder = Some(reorder);
        self
    }

    /// The row being dragged: its place stays open while its ghost follows the pointer.
    pub fn lifted(mut self, lifted: bool) -> Self {
        self.lifted = lifted;
        self
    }

    /// The row's actions on right-click, and on the Menu key (ui/menu).
    pub fn menu(mut self, menu: crate::ui::menu::Items) -> Self {
        self.menu = Some(menu);
        self
    }

    /// The row is an item of a `NavTree` at `level` (1 at the top): it takes focus, and its Tab stop comes from `row`.
    pub fn tree(mut self, row: &TreeRow, level: usize) -> Self {
        self.tree = Some((row.clone(), level));
        self
    }

    pub fn on_click(mut self, handler: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Self {
        self.on_click = Some(Box::new(handler));
        self
    }
}

/// A nav item's mark takes its text colour: secondary at rest, full when open or hovered.
fn fg_color(lit: bool, p: &Palette) -> Rgba {
    if lit { p.text } else { p.text_secondary }
}

impl RenderOnce for NavRow {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let p = theme::palette(window);
        let pointer = motion::pointer(&self.id, window, cx);
        let hovered = pointer.read(cx).hovered && !self.disabled;
        // Open is the selection (the island's 8% fill with its hairline rim); hover is the 5% wash. Each eases.
        let wash = match (self.active, hovered) {
            (true, _) => p.select,
            (false, true) => p.bg_hover,
            (false, false) => motion::fade(p.bg_hover, 0.),
        };
        let bg = motion::color(&self.id, "wash", wash, window, cx);
        let lit = self.active || hovered;
        let fg = motion::color(
            &self.id,
            "text",
            if lit { p.text } else { p.text_secondary },
            window,
            cx,
        );
        let mark_color = fg_color(lit, p);
        let mark: Option<AnyElement> = self.leading.or_else(|| {
            self.icon
                .map(|i| icon(i, icon::MD).text_color(mark_color).into_any_element())
        });
        let tall = self.detail.is_some();
        // The hover-only controls (+, ⋯) stay mounted and fade in and out over the trailing detail: a menu opened
        // from them stays open when the pointer leaves the row.
        let shown = gpui_kit::base::transition(
            ElementId::from(format!("{}-reveal", self.id)),
            if hovered { 1. } else { 0. },
            gpui_kit::base::Transition::new(motion::ms(motion::HOVER_MS)),
            window,
            cx,
        );
        let (rest, on_hover) = (self.trailing, self.on_hover);
        let overlaid = rest.is_some() && !self.beside;
        // The detail only gives way when something takes its place on hover.
        let rest_shown = if on_hover.is_some() && !self.beside {
            1. - shown
        } else {
            1.
        };
        let trailing = (rest.is_some() || on_hover.is_some()).then(|| {
            div()
                .relative()
                .flex()
                .items_center()
                .gap(px(space::X1))
                .when_some(rest, |s, t| s.child(div().opacity(rest_shown).child(t)))
                .when_some(on_hover, |s, h| {
                    let h = div().flex().items_center().opacity(shown).child(h);
                    if overlaid {
                        s.child(h.absolute().right_0().top_0().bottom_0())
                    } else {
                        s.child(h)
                    }
                })
        });
        let (trailing, corner) = if self.rail { (None, trailing) } else { (trailing, None) };
        // Screen readers: a button named by its label, the detail as its description, selected when open.
        let label = self.label.clone();
        let description = self.detail.as_ref().map(|(d, _)| d.clone());
        let key = self.id.clone();
        // A grip on hover (or while dragged) at the row's start, its middle on the row's edge.
        let grip = (self.reorder.is_some() && !self.rail).then(|| {
            let shown = gpui_kit::base::transition(
                ElementId::from(format!("{}-grip", self.id)),
                if hovered || self.lifted { 1. } else { 0. },
                gpui_kit::base::Transition::new(motion::ms(motion::HOVER_MS)),
                window,
                cx,
            );
            div()
                .absolute()
                .top_0()
                .bottom_0()
                .left(px(-icon::XS / 2.))
                .flex()
                .items_center()
                .opacity(shown)
                .child(icon(IconName::GripVertical, icon::XS).text_color(p.text_dim))
        });
        // A tree's row: its Tab stop is the tree's cursor, and it records where it was painted (for the Menu key's
        // anchor, the reveal and the pointer's hit test). Other rows keep the button role and no focus.
        let (tracked, painted, level) = match &self.tree {
            Some((row, level)) => (Some(row.tracked()), Some(row.place.clone()), Some(*level)),
            None => (None, None, None),
        };
        let row = div()
            .id(self.id)
            .test_support()
            .role(if tracked.is_some() {
                Role::TreeItem
            } else {
                Role::Button
            })
            .aria_label(label)
            .when_some(description, |r, d| r.aria_description(d))
            .aria_selected(self.active)
            .when_some(self.expanded, |r, e| r.aria_expanded(e))
            .when_some(level, |r, l| r.aria_level(l))
            .flex()
            .flex_none()
            .items_center()
            .relative()
            // A row in a card follows the card's corner (concentric); a one-line sidebar row is a pill, but a taller one
            // (a second line of status) would turn into a capsule, so it takes the item corner too.
            .rounded(px(if self.in_card || self.concentric || self.detail.is_some() {
                tokens::RADIUS_ITEM
            } else {
                tokens::RADIUS_ROW
            }))
            .bg(bg)
            // The open row wears the hairline rim; the others keep a transparent border for the same inner metrics.
            .border_1()
            .border_color(if self.active {
                p.border.into()
            } else {
                gpui_kit::transparent_black()
            })
            // Its ghost follows the pointer: the row's own place stays open (it keeps its size).
            .when(self.lifted, |r| r.opacity(0.))
            .text_color(fg)
            .children(grip)
            .when(self.disabled, |r| r.opacity(0.45))
            .when(self.active || self.emphasis, |r| r.font_weight(FontWeight::MEDIUM))
            .map(|r| {
                if self.rail {
                    r.size(px(tokens::CONTROL_H)).justify_center() // the rail's square, as every rail item
                } else {
                    r.gap(px(space::X2_25))
                        .h(px(match (self.in_card, tall) {
                            (true, _) => tokens::ROW_H,
                            (false, true) => tokens::NAV_H_TALL,
                            (false, false) => tokens::NAV_H,
                        }))
                        .pl(px(space::X3 + self.indent))
                        .pr(px(space::X2))
                }
            })
            .when_some(mark, |r, m| r.child(m))
            .when(!self.rail, |r| {
                r.child(
                    div()
                        .flex()
                        .flex_col()
                        .flex_1()
                        .min_w_0()
                        .child(div().truncate().child(self.label))
                        .when_some(self.detail, |c, (text, tone)| {
                            c.child(
                                div()
                                    .type_size(Step::Small)
                                    .truncate()
                                    .text_color(tone.unwrap_or(p.text_muted))
                                    .child(text),
                            )
                        }),
                )
                .when_some(trailing, |r, t| {
                    r.child(div().flex_none().flex().items_center().gap(px(space::X0_5)).child(t))
                })
            })
            // On the rail what the row shows on the right (a count) sits on the square's top-right corner.
            .when(self.rail, |r| {
                r.when_some(corner, |r, t| {
                    r.child(div().absolute().top(px(-2.)).right(px(-2.)).child(t))
                })
            })
            .when(!self.disabled, |r| {
                r.when_some(self.on_click, |r, handler| r.on_click(handler))
            })
            .when_some(tracked, |r, handle| r.track_focus(&handle).focus_visible(focus_ring(p)))
            .when_some(painted.clone(), |r, cell| r.child(record_place(cell)));
        let row = match self.reorder {
            Some((this_row, on_over, on_drop)) => {
                let over_row = this_row.clone();
                row.on_drag(this_row, |row, _, _, cx| {
                    cx.new(|_| crate::ui::reorder::Ghost(row.clone()))
                })
                .on_drag_move::<DragRow>(move |event, window, cx| {
                    if !event.bounds.contains(&event.event.position) {
                        return;
                    }
                    let dragged = event.drag(cx).clone();
                    if dragged.group != over_row.group || dragged.id == over_row.id {
                        return;
                    }
                    let after = event.event.position.y > event.bounds.center().y;
                    on_over(&dragged, &over_row, after, window, cx);
                })
                .on_drop(move |dragged: &DragRow, window, cx| on_drop(dragged, window, cx))
            }
            None => row,
        };
        let row = motion::track(row, &pointer);
        match self.menu {
            Some(items) => crate::ui::menu::on_right_click(&key, row, items, painted, window, cx),
            None => row.into_any_element(),
        }
    }
}

/// The keyboard focus ring: an inset 2px ring in the focus tone (the prototype's `--color-zd-focus`), drawn as a shadow
/// so no layout moves. Applied by `focus_visible`, so it shows for keyboard focus only.
pub fn focus_ring(p: &Palette) -> impl FnOnce(StyleRefinement) -> StyleRefinement + use<> {
    let focus = p.focus;
    move |style| {
        style.shadow(vec![BoxShadow {
            color: focus.into(),
            offset: Point::default(),
            blur_radius: Pixels::ZERO,
            spread_radius: px(tokens::RING_W),
            inset: true,
        }])
    }
}

/// An absolute canvas over a row (the row is positioned) that writes the row's painted bounds to `cell`.
fn record_place(cell: Rc<Cell<Bounds<Pixels>>>) -> impl IntoElement {
    canvas(move |bounds, _, _| cell.set(bounds), |_, _, _, _| {})
        .absolute()
        .size_full()
        .top_0()
        .left_0()
}

/// What a tree's owner keeps for one of its rows across frames: the row's focus handle, where it was last painted, and
/// whether it is the tree's Tab stop. The owner sets the stop before the rows draw (`set_stop`), and each row tracks
/// its handle with that stop.
#[derive(Clone)]
pub struct TreeRow {
    focus: FocusHandle,
    place: Rc<Cell<Bounds<Pixels>>>,
    stop: Rc<Cell<bool>>,
}

impl TreeRow {
    pub fn new(cx: &App) -> Self {
        Self {
            focus: cx.focus_handle(),
            place: Rc::new(Cell::new(Bounds::default())),
            stop: Rc::new(Cell::new(false)),
        }
    }

    /// Whether this row is its tree's Tab stop (it lands the next Tab into the tree).
    pub fn set_stop(&self, stop: bool) {
        self.stop.set(stop);
    }

    /// The handle the row tracks: a Tab stop only while it is the tree's stop.
    pub fn tracked(&self) -> FocusHandle {
        self.focus.clone().tab_stop(self.stop.get())
    }

    /// Where the row was painted last (window coordinates; empty before its first paint).
    pub fn place(&self) -> Bounds<Pixels> {
        self.place.get()
    }

    /// The canvas that records this row's place when it is painted (for a row that isn't a `NavRow`, such as a
    /// section's head). Put it inside the row, which must be positioned.
    pub fn record_place(&self) -> impl IntoElement {
        record_place(self.place.clone())
    }

    /// Where the row is painted, as the menu's anchor reads it (ui/menu's `on_right_click`).
    pub fn place_cell(&self) -> Rc<Cell<Bounds<Pixels>>> {
        self.place.clone()
    }
}

/// Opens (true) or closes (false) a folder: what Right and Left do, and the owner's state holds the answer.
pub type FoldFn = Rc<dyn Fn(bool, &mut Window, &mut App)>;

/// The folder half of a tree row: whether it is open, and how to open or close it.
#[derive(Clone)]
pub struct Folder {
    pub open: bool,
    pub set: FoldFn,
}

/// A row of a tree as its keys see it, in visual order.
#[derive(Clone)]
pub struct TreeItem {
    pub id: ElementId,
    pub label: SharedString,
    pub row: TreeRow,
    /// The folder this row hangs from (Left goes there).
    pub parent: Option<ElementId>,
    /// Some for a folder.
    pub folder: Option<Folder>,
    /// The row reorders within its group: the callbacks a drag over another row of the group calls.
    pub reorder: Option<Reorder>,
    /// The scroll list the row lives in, when it scrolls: a row that moves out of view is brought into it.
    pub scroll: Option<ScrollHandle>,
}

type OnCursor = Rc<dyn Fn(&ElementId, &mut Window, &mut App)>;

/// A tree of rows (spec 022, parity 1.2): one Tab stop, the cursor, and its keys. The owner passes the items in visual
/// order and the cursor it resolved (`resolve_stop`); `on_cursor` hears each row the tree moves focus to, by key or by
/// press, so the owner keeps the cursor for the next Tab into the tree.
#[derive(IntoElement)]
pub struct NavTree {
    id: ElementId,
    label: SharedString,
    items: Vec<TreeItem>,
    cursor: Option<ElementId>,
    on_cursor: OnCursor,
    style: StyleRefinement,
    children: Vec<AnyElement>,
}

impl NavTree {
    pub fn new(
        id: impl Into<ElementId>,
        label: impl Into<SharedString>,
        items: Vec<TreeItem>,
        cursor: Option<ElementId>,
        on_cursor: impl Fn(&ElementId, &mut Window, &mut App) + 'static,
    ) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            items,
            cursor,
            on_cursor: Rc::new(on_cursor),
            style: StyleRefinement::default(),
            children: Vec::new(),
        }
    }
}

impl ParentElement for NavTree {
    fn extend(&mut self, elements: impl IntoIterator<Item = AnyElement>) {
        self.children.extend(elements);
    }
}

impl Styled for NavTree {
    fn style(&mut self) -> &mut StyleRefinement {
        &mut self.style
    }
}

impl RenderOnce for NavTree {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let typed = window.use_keyed_state((self.id.clone(), "type-ahead"), cx, |_, _| TypeAhead::default());
        let items = Rc::new(self.items);
        let (keys_items, keys_cursor, keys_on) = (items.clone(), self.cursor.clone(), self.on_cursor.clone());
        let (press_items, press_on) = (items, self.on_cursor);
        div()
            .id(self.id)
            .role(Role::Tree)
            .aria_label(self.label)
            .on_key_down(move |event, window, cx| {
                let walk = Walk {
                    items: &keys_items,
                    cursor: keys_cursor.as_ref(),
                    on_cursor: &keys_on,
                    typed: &typed,
                };
                if walk.key(event, window, cx) {
                    cx.stop_propagation();
                }
            })
            .on_mouse_down(MouseButton::Left, move |event, window, cx| {
                if let Some(item) = press_items
                    .iter()
                    .find(|item| item.row.place().contains(&event.position))
                {
                    press_on(&item.id, window, cx);
                }
            })
            .children(self.children)
            .refine_style(&self.style)
    }
}

/// One tree's keys, applied on the window: the items, the cursor, and what the tree has typed.
struct Walk<'a> {
    items: &'a [TreeItem],
    cursor: Option<&'a ElementId>,
    on_cursor: &'a OnCursor,
    typed: &'a Entity<TypeAhead>,
}

impl Walk<'_> {
    /// The row focus is on, else the cursor's row.
    fn here(&self, window: &Window) -> Option<usize> {
        self.items
            .iter()
            .position(|item| item.row.focus.is_focused(window))
            .or_else(|| {
                self.cursor
                    .and_then(|cursor| self.items.iter().position(|item| &item.id == cursor))
            })
    }

    /// Handles a key; true when the tree used it (so it stops there).
    fn key(&self, event: &KeyDownEvent, window: &mut Window, cx: &mut App) -> bool {
        let modifiers = event.keystroke.modifiers;
        let shapes: Vec<Shape> = self.items.iter().map(Shape::of).collect();
        let here = self.here(window);
        if let Some(step) = nav_key(event.keystroke.key.as_str(), modifiers.alt) {
            if !modifiers.control && !modifiers.platform && !modifiers.shift {
                if let Some(act) = act(&shapes, here, step) {
                    self.apply(act, window, cx);
                }
                return true;
            }
            return false;
        }
        // Typed text (not Space, which activates): the label that starts with what was typed in the last second.
        let plain = !modifiers.control && !modifiers.alt && !modifiers.platform && !modifiers.function;
        let text = event
            .keystroke
            .key_char
            .as_deref()
            .filter(|t| plain && t.chars().count() == 1 && !t.trim().is_empty());
        let Some(text) = text else { return false };
        let Some(c) = text.chars().next() else { return false };
        let query = self.typed.update(cx, |typed, _| typed.type_char(c, Instant::now()));
        if let Some(act) = type_index(&shapes, here, &query).map(Act::Focus) {
            self.apply(act, window, cx);
        }
        true
    }

    fn apply(&self, act: Act, window: &mut Window, cx: &mut App) {
        match act {
            Act::Focus(i) => self.focus(i, window, cx),
            Act::Fold { row, open } => {
                if let Some(folder) = &self.items[row].folder {
                    (folder.set)(open, window, cx);
                }
            }
            Act::Reorder { row, target, after } => {
                let (Some(dragged), Some(over)) = (&self.items[row].reorder, &self.items[target].reorder) else {
                    return;
                };
                // The same two callbacks a drag makes: over the target (on the side it lands), then the drop.
                let (payload, on_over, on_drop) = dragged;
                on_over(payload, &over.0, after, window, cx);
                on_drop(payload, window, cx);
            }
        }
    }

    /// Moves focus to a row: it takes the cursor, and a list it scrolls in brings it into view.
    fn focus(&self, i: usize, window: &mut Window, cx: &mut App) {
        let item = &self.items[i];
        item.row.focus.focus(window, cx);
        (self.on_cursor)(&item.id, window, cx);
        if let Some(list) = &item.scroll {
            reveal(list, item.row.place());
        }
    }
}

/// Scrolls `list` the least it takes to show a row painted at `row` (window coordinates). A row not painted yet (no
/// size) is left alone.
fn reveal(list: &ScrollHandle, row: Bounds<Pixels>) {
    if row.size.height <= Pixels::ZERO {
        return;
    }
    let view = list.bounds();
    let mut offset = list.offset();
    if row.top() < view.top() {
        offset.y += view.top() - row.top();
    } else if row.bottom() > view.bottom() {
        offset.y -= row.bottom() - view.bottom();
    }
    let max = list.max_offset();
    offset.y = offset.y.max(-max.y).min(Pixels::ZERO);
    list.set_offset(offset);
}

/// The keys a tree answers: arrows, Home and End; Alt with an arrow reorders.
fn nav_key(key: &str, alt: bool) -> Option<Move> {
    Some(match (key, alt) {
        ("up", false) => Move::Up,
        ("down", false) => Move::Down,
        ("up", true) => Move::MoveUp,
        ("down", true) => Move::MoveDown,
        ("left", false) => Move::Left,
        ("right", false) => Move::Right,
        ("home", false) => Move::Home,
        ("end", false) => Move::End,
        _ => return None,
    })
}

/// What the tree's keys see of one row: enough to move, fold, reorder and type-ahead, without a window.
#[derive(Clone, Debug, PartialEq)]
pub struct Shape {
    pub id: ElementId,
    pub label: String,
    pub parent: Option<ElementId>,
    /// Some(open) for a folder.
    pub folder: Option<bool>,
    /// The group a row reorders within (None: it doesn't reorder).
    pub group: Option<SharedString>,
}

impl Shape {
    fn of(item: &TreeItem) -> Self {
        Self {
            id: item.id.clone(),
            label: item.label.to_string(),
            parent: item.parent.clone(),
            folder: item.folder.as_ref().map(|folder| folder.open),
            group: item.reorder.as_ref().map(|reorder| reorder.0.group.clone()),
        }
    }
}

/// A key's movement in a tree.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Move {
    Up,
    Down,
    Home,
    End,
    Left,
    Right,
    MoveUp,
    MoveDown,
}

/// What a key does in a tree.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Act {
    /// Focus moves to this row.
    Focus(usize),
    /// A folder opens or closes.
    Fold { row: usize, open: bool },
    /// The row moves to the `after` side of `target`, as a drag over it and a drop does.
    Reorder { row: usize, target: usize, after: bool },
}

/// What a movement does with focus on `here` (None: nowhere in the tree). Up and Down stop at the ends, Home and End
/// jump to them. Left closes an open folder or goes to the parent; Right opens a closed folder or goes to the first
/// child. Alt with an arrow reorders the row one step within its group, when there is a neighbour there.
pub fn act(shapes: &[Shape], here: Option<usize>, step: Move) -> Option<Act> {
    let here = here.filter(|&i| i < shapes.len());
    match step {
        Move::Up | Move::Down | Move::Home | Move::End => step_to(shapes.len(), here, step).map(Act::Focus),
        Move::Left => {
            let i = here?;
            match shapes[i].folder {
                Some(true) => Some(Act::Fold { row: i, open: false }),
                _ => parent_of(shapes, i).map(Act::Focus),
            }
        }
        Move::Right => {
            let i = here?;
            match shapes[i].folder {
                Some(false) => Some(Act::Fold { row: i, open: true }),
                _ => first_child_of(shapes, i).map(Act::Focus),
            }
        }
        Move::MoveUp | Move::MoveDown => {
            let row = here?;
            let after = step == Move::MoveDown;
            let target = neighbour_in_group(shapes, row, after)?;
            Some(Act::Reorder { row, target, after })
        }
    }
}

fn step_to(len: usize, here: Option<usize>, step: Move) -> Option<usize> {
    match step {
        Move::Home => (len > 0).then_some(0),
        Move::End => len.checked_sub(1),
        Move::Down => match here {
            Some(i) => (i + 1 < len).then_some(i + 1),
            None => (len > 0).then_some(0),
        },
        Move::Up => match here {
            Some(i) => i.checked_sub(1),
            None => len.checked_sub(1),
        },
        _ => None,
    }
}

fn parent_of(shapes: &[Shape], i: usize) -> Option<usize> {
    let parent = shapes[i].parent.as_ref()?;
    shapes.iter().position(|shape| &shape.id == parent)
}

/// The row right after `i`, when it hangs from `i` (an open folder's first child).
fn first_child_of(shapes: &[Shape], i: usize) -> Option<usize> {
    let next = i + 1;
    (shapes.get(next)?.parent.as_ref() == Some(&shapes[i].id)).then_some(next)
}

/// The row next to `i` in its own group (the one a drag would land it beside), above or below.
fn neighbour_in_group(shapes: &[Shape], i: usize, after: bool) -> Option<usize> {
    let group = shapes[i].group.as_ref()?;
    let same: Vec<usize> = shapes
        .iter()
        .enumerate()
        .filter(|(_, shape)| shape.group.as_ref() == Some(group))
        .map(|(j, _)| j)
        .collect();
    let at = same.iter().position(|&j| j == i)?;
    if after {
        same.get(at + 1).copied()
    } else {
        at.checked_sub(1).map(|prev| same[prev])
    }
}

/// The row a typed query lands on: the first from `here` on (wrapping) whose label starts with it, ignoring case. A
/// query of one character repeated goes on past `here`, so typing "c" again finds the next label that starts with c.
pub fn type_index(shapes: &[Shape], here: Option<usize>, query: &str) -> Option<usize> {
    let len = shapes.len();
    if len == 0 {
        return None;
    }
    let query = query.to_lowercase();
    let first = query.chars().next()?;
    let repeated = query.chars().count() > 1 && query.chars().all(|c| c == first);
    let needle = if repeated { first.to_string() } else { query };
    let start = match here {
        Some(i) if repeated => i + 1,
        Some(i) => i,
        None => 0,
    };
    (0..len)
        .map(|k| (start + k) % len)
        .find(|&j| shapes[j].label.to_lowercase().starts_with(&needle))
}

/// The row a tree's Tab stop lands on: the cursor while the tree lists it, else the open row, else its first row.
pub fn resolve_stop(listed: &[ElementId], cursor: Option<&ElementId>, open: Option<&ElementId>) -> Option<ElementId> {
    let lists = |id: &&ElementId| listed.contains(id);
    cursor.filter(lists).or(open.filter(lists)).or(listed.first()).cloned()
}

/// What a tree has typed lately: a jump continues while each key comes within a second of the last.
#[derive(Default)]
struct TypeAhead {
    query: String,
    at: Option<Instant>,
}

/// How long a pause ends a type-ahead query.
const TYPE_AHEAD: Duration = Duration::from_secs(1);

impl TypeAhead {
    /// Adds `c` to the query (a new one after a pause) and returns it.
    fn type_char(&mut self, c: char, now: Instant) -> String {
        if self.at.is_none_or(|at| now.duration_since(at) > TYPE_AHEAD) {
            self.query.clear();
        }
        self.query.push(c);
        self.at = Some(now);
        self.query.clone()
    }
}

#[cfg(test)]
mod tests {
    use gpui_kit::ElementId;

    use super::{Act, Move, Shape, act, neighbour_in_group, resolve_stop, type_index};

    fn shape(id: &str, label: &str, parent: Option<&str>, folder: Option<bool>, group: Option<&str>) -> Shape {
        Shape {
            id: ElementId::from(id.to_string()),
            label: label.to_string(),
            parent: parent.map(|p| ElementId::from(p.to_string())),
            folder,
            group: group.map(|g| g.to_string().into()),
        }
    }

    /// Places, then a folder "Projects" open with "Atlas" (open, with two chats) and "Bloom", then "Chats".
    fn tree() -> Vec<Shape> {
        vec![
            shape("nav-home", "Home", None, None, Some("places")),
            shape("nav-inbox", "Pending", None, None, Some("places")),
            shape("section-projects", "Projects", None, Some(true), None),
            shape(
                "project-atlas",
                "Atlas",
                Some("section-projects"),
                Some(true),
                Some("projects"),
            ),
            shape("chat-a1", "Alpha", Some("project-atlas"), None, Some("atlas")),
            shape("chat-a2", "Atomic", Some("project-atlas"), None, Some("atlas")),
            shape(
                "project-bloom",
                "Bloom",
                Some("section-projects"),
                Some(false),
                Some("projects"),
            ),
            shape("section-chats", "Chats", None, Some(true), None),
            shape("chat-x", "Xray", Some("section-chats"), None, Some("chats")),
        ]
    }

    #[test]
    fn arrows_stop_at_the_ends_and_home_and_end_jump_to_them() {
        let t = tree();
        assert_eq!(act(&t, Some(1), Move::Down), Some(Act::Focus(2)));
        assert_eq!(act(&t, Some(0), Move::Up), None, "the first row has nothing above");
        assert_eq!(act(&t, Some(8), Move::Down), None, "the last row has nothing below");
        assert_eq!(act(&t, Some(4), Move::Home), Some(Act::Focus(0)));
        assert_eq!(act(&t, Some(4), Move::End), Some(Act::Focus(8)));
        assert_eq!(
            act(&t, None, Move::Down),
            Some(Act::Focus(0)),
            "from nowhere, Down starts at the top"
        );
        assert_eq!(
            act(&t, None, Move::Up),
            Some(Act::Focus(8)),
            "from nowhere, Up starts at the bottom"
        );
    }

    #[test]
    fn right_opens_a_closed_folder_then_goes_to_its_first_child() {
        let t = tree();
        assert_eq!(act(&t, Some(6), Move::Right), Some(Act::Fold { row: 6, open: true }));
        assert_eq!(
            act(&t, Some(2), Move::Right),
            Some(Act::Focus(3)),
            "an open folder's first child"
        );
        assert_eq!(act(&t, Some(4), Move::Right), None, "a chat has no children");
    }

    #[test]
    fn left_closes_an_open_folder_or_goes_to_the_parent() {
        let t = tree();
        assert_eq!(act(&t, Some(3), Move::Left), Some(Act::Fold { row: 3, open: false }));
        assert_eq!(
            act(&t, Some(4), Move::Left),
            Some(Act::Focus(3)),
            "a chat goes to its project"
        );
        assert_eq!(
            act(&t, Some(6), Move::Left),
            Some(Act::Focus(2)),
            "a closed folder goes to its section"
        );
        assert_eq!(act(&t, Some(0), Move::Left), None, "a top-level row has no parent");
    }

    #[test]
    fn alt_arrows_reorder_within_the_group_only() {
        let t = tree();
        assert_eq!(
            act(&t, Some(4), Move::MoveDown),
            Some(Act::Reorder {
                row: 4,
                target: 5,
                after: true
            }),
            "a chat moves below the chat after it in its project"
        );
        assert_eq!(
            act(&t, Some(5), Move::MoveUp),
            Some(Act::Reorder {
                row: 5,
                target: 4,
                after: false
            })
        );
        assert_eq!(
            act(&t, Some(5), Move::MoveDown),
            None,
            "the last chat of its project has no neighbour below"
        );
        assert_eq!(
            act(&t, Some(3), Move::MoveDown),
            Some(Act::Reorder {
                row: 3,
                target: 6,
                after: true
            }),
            "projects reorder among projects, past the chats of the first"
        );
        assert_eq!(
            act(&t, Some(0), Move::MoveUp),
            None,
            "a place above none: no neighbour in its group"
        );
        assert_eq!(neighbour_in_group(&t, 2, true), None, "a section doesn't reorder");
    }

    #[test]
    fn typing_jumps_to_the_next_label_that_starts_with_it() {
        let t = tree();
        assert_eq!(
            type_index(&t, Some(0), "x"),
            Some(8),
            "any row can be jumped to by its first letter"
        );
        assert_eq!(
            type_index(&t, None, "al"),
            Some(4),
            "the first label that starts with the query: Alpha"
        );
        assert_eq!(
            type_index(&t, Some(4), "at"),
            Some(5),
            "a longer query keeps the row that matches"
        );
        assert_eq!(type_index(&t, Some(4), "zz"), None);
        assert_eq!(
            type_index(&t, Some(4), "a"),
            Some(4),
            "the current row still starts with a"
        );
    }

    #[test]
    fn a_repeated_letter_moves_on_to_the_next_match() {
        let t = tree();
        // "Alpha" is the cursor; "aa" repeats one letter, so it goes past Alpha to Atomic, then wraps to Atlas.
        assert_eq!(type_index(&t, Some(4), "aa"), Some(5));
        assert_eq!(type_index(&t, Some(5), "aa"), Some(3), "wraps back to the first match");
    }

    #[test]
    fn the_stop_is_the_cursor_while_listed_then_the_open_row_then_the_first() {
        let listed: Vec<ElementId> = ["nav-home", "nav-inbox", "nav-agents"]
            .iter()
            .map(|s| ElementId::from(*s))
            .collect();
        let (inbox, agents, gone) = (
            ElementId::from("nav-inbox"),
            ElementId::from("nav-agents"),
            ElementId::from("nav-gone"),
        );
        assert_eq!(resolve_stop(&listed, Some(&inbox), Some(&agents)), Some(inbox.clone()));
        assert_eq!(
            resolve_stop(&listed, Some(&gone), Some(&agents)),
            Some(agents.clone()),
            "a cursor that is hidden"
        );
        assert_eq!(
            resolve_stop(&listed, None, Some(&gone)),
            Some(listed[0].clone()),
            "no open row listed"
        );
        assert_eq!(resolve_stop(&[], Some(&inbox), None), None, "an empty tree has no stop");
    }
}
