// Drag to reorder, live (sidebar places, projects, chats): while you drag, the list already shows the new order;
// the dragged row stays in it, lifted, and the others slide to their new places (FLIP: each row remembers where it
// was laid out within its list and eases from there to where it is now). Nothing follows the pointer as a copy.
// Dropping commits the order; letting go elsewhere puts everything back.
// `Sortable` is the same drag for a short list in a form (backup models, a team's members): a grip at each row's start
// (shown on hover or focus) is what is dragged, and Alt+↑/↓ on a focused row moves it one place.
use std::{cell::RefCell, collections::HashMap, rc::Rc, time::Instant};

use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;

use crate::ui::{icon, motion, space};

/// The live order while a drag is on: which group, which row, over which row and on which side of it.
#[derive(Clone, Debug, PartialEq)]
pub struct Preview {
    pub group: String,
    pub dragged: String,
    pub target: String,
    pub after: bool,
}

impl Preview {
    /// `ids` in the order the drag shows now.
    pub fn apply(&self, group: &str, ids: &[String]) -> Vec<String> {
        if self.group != group || !ids.contains(&self.dragged) || self.target == self.dragged {
            return ids.to_vec();
        }
        let mut out: Vec<String> = ids.iter().filter(|id| **id != self.dragged).cloned().collect();
        let at = out
            .iter()
            .position(|id| *id == self.target)
            .map_or(out.len(), |i| i + usize::from(self.after));
        out.insert(at, self.dragged.clone());
        out
    }
}

/// Whether hovering `target` should move the dragged row: only once the pointer is past the target's middle in the
/// direction of travel (below it when the target is below, above it when above). Without this the rows swap back
/// and forth while the pointer rests on a middle that is itself sliding.
pub fn crosses(order: &[String], dragged: &str, target: &str, after: bool) -> bool {
    let (Some(d), Some(t)) = (
        order.iter().position(|id| id == dragged),
        order.iter().position(|id| id == target),
    ) else {
        return true;
    };
    if t > d { after } else { !after }
}

/// Where each row of a list was last laid out (relative to the list), and the slide it is playing.
#[derive(Clone, Default)]
pub struct Flip(Rc<RefCell<HashMap<String, Slot>>>);

#[derive(Clone, Copy, Default)]
struct Slot {
    y: f32,
    from: f32,
    run: u32,
    /// The row's width as last laid out (a ghost is as wide as its row).
    w: f32,
}

impl Flip {
    /// Draws `rows` (keyed) as a column whose rows slide from their last place to their new one. `changed` redraws.
    /// Only while `reordering` (a drag on, or just dropped): any other layout change (the sidebar opening, a section
    /// appearing) moves rows instantly, so nothing looks reordered when it wasn't.
    pub fn list(
        &self,
        group: &str,
        rows: Vec<(String, AnyElement)>,
        gap: f32,
        reordering: bool,
        changed: impl Fn(&mut App) + 'static,
    ) -> Div {
        let keys: Vec<String> = rows.iter().map(|(k, _)| format!("{group}/{k}")).collect();
        let slots = self.0.clone();
        let measure = keys.clone();
        let children = rows.into_iter().zip(&keys).map(|((_, row), key)| {
            let slot = self.0.borrow().get(key).copied().unwrap_or_default();
            // The slide plays inside a wrapper that never moves: the wrapper is what's measured, so a row on its
            // way doesn't read as moved again (which restarted the slide every frame and flung rows away).
            let inner = if slot.run == 0 || slot.from.abs() < 0.5 {
                row
            } else {
                let from = slot.from;
                div()
                    .child(row)
                    .with_animation(
                        SharedString::from(format!("flip-{key}-{}", slot.run)),
                        Animation::new(motion::ms(motion::REORDER_MS)).with_easing(motion::ease_out_cubic),
                        move |el, t| el.relative().top(px(from * (1. - t))),
                    )
                    .into_any_element()
            };
            div().flex_none().child(inner).into_any_element()
        });
        div()
            .flex()
            .flex_col()
            .gap(px(gap))
            .on_children_prepainted(move |bounds, _, cx| {
                let Some(top) = bounds.first().map(|b| f32::from(b.origin.y)) else {
                    return;
                };
                let mut moved = false;
                let mut slots = slots.borrow_mut();
                for (key, b) in measure.iter().zip(&bounds) {
                    let y = f32::from(b.origin.y) - top;
                    let w = f32::from(b.size.width);
                    if let Some(slot) = slots.get_mut(key) {
                        slot.w = w;
                    }
                    match slots.get_mut(key) {
                        Some(slot) if !reordering => slot.y = y,
                        Some(slot) if (slot.y - y).abs() > 0.5 => {
                            *slot = Slot {
                                y,
                                from: slot.y - y,
                                run: slot.run + 1,
                                w,
                            };
                            moved = true;
                        }
                        Some(_) => {}
                        None => {
                            slots.insert(key.clone(), Slot { y, from: 0., run: 0, w });
                        }
                    }
                }
                drop(slots);
                if moved {
                    changed(cx);
                }
            })
            .children(children)
    }
}

impl Flip {
    /// How wide the row `key` of `group` was last laid out (0 before its first layout).
    fn width(&self, group: &str, key: &str) -> f32 {
        self.0.borrow().get(&format!("{group}/{key}")).map_or(0., |s| s.w)
    }
}

/// One row of a `Sortable` list: its id, what its ghost shows, the row itself (drawn after the grip).
pub struct SortRow {
    pub id: String,
    pub label: SharedString,
    pub mark: DragMark,
    pub row: AnyElement,
}

/// A short list in a form, reordered by dragging a row's grip (live, as the sidebar) or with Alt+↑/↓ on a focused row.
/// Its owner keeps one and hands it to `list` on each draw; a new order comes back through `commit`.
#[derive(Default)]
pub struct Sortable {
    preview: Option<Preview>,
    flip: Flip,
    /// The order drawn last (the drag's direction test reads it).
    shown: Rc<RefCell<Vec<String>>>,
    /// When an order was last committed: the rows slide to it for a moment.
    moved: Option<Instant>,
    /// Whether every grip stays shown (a list made to be reordered); off, a grip shows on hover or focus.
    always_grip: bool,
}

impl Sortable {
    /// Keeps every row's grip visible and active, not only on hover or focus.
    pub fn always_grip(mut self, on: bool) -> Self {
        self.always_grip = on;
        self
    }

    /// Draws `rows` (in their order now) as a sortable list. `this` finds the owner's `Sortable`; `commit` gets the
    /// ids in their new order after a drop or a key.
    #[allow(clippy::too_many_arguments)]
    pub fn list<T: 'static>(
        &mut self,
        group: &str,
        rows: Vec<SortRow>,
        gap: f32,
        this: fn(&mut T) -> &mut Sortable,
        commit: fn(&mut T, Vec<String>, &mut Context<T>),
        window: &mut Window,
        cx: &mut Context<T>,
    ) -> Div {
        // A drag let go outside any row: everything goes back.
        if self.preview.is_some() && !cx.has_active_drag() {
            self.preview = None;
        }
        // Element ids read `<base>-row-<id>` (tests press them); a drag's group is this owner's own.
        let base = group.to_string();
        let group = format!("{base}-{}", cx.entity_id());
        let natural: Vec<String> = rows.iter().map(|r| r.id.clone()).collect();
        let order = match &self.preview {
            Some(preview) => preview.apply(&group, &natural),
            None => natural.clone(),
        };
        *self.shown.borrow_mut() = order.clone();
        let reordering = self.preview.is_some()
            || self
                .moved
                .is_some_and(|at| at.elapsed() < std::time::Duration::from_millis(motion::REORDER_MS + 200));
        let dragged = self.preview.as_ref().map(|p| p.dragged.clone());
        let p = crate::theme::palette(window);
        let view = cx.entity().downgrade();
        let mut by_id: HashMap<String, SortRow> = rows.into_iter().map(|r| (r.id.clone(), r)).collect();
        let drawn: Vec<(String, AnyElement)> = order
            .iter()
            .filter_map(|id| by_id.remove(id))
            .map(|row| {
                let id = row.id.clone();
                let payload = DragRow {
                    group: group.clone().into(),
                    id: id.clone().into(),
                    label: row.label.clone(),
                    mark: row.mark,
                    width: self.flip.width(&group, &id),
                };
                let key = ElementId::from(SharedString::from(format!("{base}-row-{id}")));
                let pointer = motion::pointer(&key, window, cx);
                let focus = window
                    .use_keyed_state(
                        ElementId::from(SharedString::from(format!("{base}-grip-focus-{id}"))),
                        cx,
                        |_, cx| cx.focus_handle().tab_stop(true),
                    )
                    .read(cx)
                    .clone();
                let lifted = dragged.as_deref() == Some(id.as_str());
                let shown = gpui_kit::base::transition(
                    ElementId::from(SharedString::from(format!("{base}-grip-shown-{id}"))),
                    if self.always_grip || pointer.read(cx).hovered || lifted || focus.is_focused(window) {
                        1.
                    } else {
                        0.
                    },
                    gpui_kit::base::Transition::new(motion::ms(motion::HOVER_MS)),
                    window,
                    cx,
                );
                let grip = div()
                    .id(SharedString::from(format!("{base}-row-{id}-grip")))
                    .test_support()
                    .role(Role::Button)
                    .aria_label(t!("common.dragToReorder", name = row.label.clone()).into_owned())
                    .track_focus(&focus)
                    .focus_visible(crate::ui::nav::focus_ring(p))
                    .flex_none()
                    .flex()
                    .items_center()
                    .justify_center()
                    .size(px(icon::MD))
                    .rounded(px(crate::theme::tokens::RADIUS_ROW))
                    .cursor_grab()
                    .opacity(shown)
                    .child(icon::icon(IconName::GripVertical, icon::XS).text_color(p.text_dim))
                    .on_drag(payload.clone(), |row, _, _, cx| cx.new(|_| Ghost(row.clone())));
                let (over, dropped, keyed) = (view.clone(), view.clone(), view.clone());
                let over_row = payload;
                let (key_id, key_order) = (id.clone(), natural.clone());
                let element = div()
                    .id(key)
                    .test_support()
                    .flex()
                    .items_center()
                    .gap(px(space::X1))
                    // Its ghost follows the pointer: the row's own place stays open (it keeps its size).
                    .when(lifted, |r| r.opacity(0.))
                    .child(grip)
                    .child(div().flex_1().min_w_0().child(row.row))
                    .on_drag_move::<DragRow>(move |event, _, cx| {
                        if !event.bounds.contains(&event.event.position) {
                            return;
                        }
                        let dragged = event.drag(cx).clone();
                        if dragged.group != over_row.group || dragged.id == over_row.id {
                            return;
                        }
                        let after = event.event.position.y > event.bounds.center().y;
                        let preview = Preview {
                            group: dragged.group.to_string(),
                            dragged: dragged.id.to_string(),
                            target: over_row.id.to_string(),
                            after,
                        };
                        let _ = over.update(cx, |owner, cx| {
                            let s = this(owner);
                            if !crosses(&s.shown.borrow(), &dragged.id, &over_row.id, after) {
                                return;
                            }
                            if s.preview.as_ref() != Some(&preview) {
                                s.preview = Some(preview);
                                cx.notify();
                            }
                        });
                    })
                    .on_drop(move |_: &DragRow, _, cx| {
                        let _ = dropped.update(cx, |owner, cx| {
                            let s = this(owner);
                            if s.preview.take().is_none() {
                                return;
                            }
                            let order = s.shown.borrow().clone();
                            s.moved = Some(Instant::now());
                            commit(owner, order, cx);
                            cx.notify();
                        });
                    })
                    // Alt+↑/↓ anywhere in the row (its grip, its controls) moves it one place.
                    .on_key_down(move |event, _, cx| {
                        let m = event.keystroke.modifiers;
                        let up = match event.keystroke.key.as_str() {
                            "up" => true,
                            "down" => false,
                            _ => return,
                        };
                        if !m.alt || m.control || m.platform || m.shift {
                            return;
                        }
                        let Some(at) = key_order.iter().position(|x| *x == key_id) else {
                            return;
                        };
                        let Some(next) = zorel_model::agents::move_member(&key_order, at, up) else {
                            return;
                        };
                        cx.stop_propagation();
                        let _ = keyed.update(cx, |owner, cx| {
                            this(owner).moved = Some(Instant::now());
                            commit(owner, next, cx);
                            cx.notify();
                        });
                    });
                (id, motion::track(element, &pointer).into_any_element())
            })
            .collect();
        let view = cx.entity().downgrade();
        self.flip.list(&group, drawn, gap, reordering, move |cx| {
            let _ = view.update(cx, |_, cx| cx.notify());
        })
    }
}

/// What a dragged row carries (a NavRow's drag payload): its group and id.
pub use crate::ui::nav::DragRow;

/// Called while dragging over a row (dragged, target, the pointer is past the target's middle).
pub type OnOver = Rc<dyn Fn(&DragRow, &DragRow, bool, &mut Window, &mut App) + 'static>;
/// Called when a dragged row is dropped on a row of its group.
pub type OnDrop = Rc<dyn Fn(&DragRow, &mut Window, &mut App) + 'static>;

/// What follows the pointer while a row is dragged: the row itself, lifted (its mark, its name, its width), while its
/// place in the list stays open and the others slide around it.
pub struct Ghost(pub DragRow);

impl Render for Ghost {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl Ghost {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, _: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = crate::theme::palette(window);
        let row = &self.0;
        let mark: Option<AnyElement> = match row.mark {
            DragMark::Face(tone) => Some(
                crate::ui::face::AgentFace::new(SharedString::from(format!("ghost-face-{}", row.id)), tone)
                    .size(crate::ui::face::FACE_S)
                    .into_any_element(),
            ),
            DragMark::Icon(name) => Some(
                crate::ui::icon::icon(name, crate::ui::icon::MD)
                    .text_color(p.text)
                    .into_any_element(),
            ),
            DragMark::None => None,
        };
        div()
            .flex()
            .items_center()
            .gap(px(crate::ui::space::X2_5))
            .w(px(row.width))
            .h(px(crate::theme::tokens::CONTROL_H))
            .px(px(crate::ui::space::X2_5))
            .rounded(px(crate::theme::tokens::RADIUS_ROW))
            // Exactly the row's size and type, washed and lifted by a soft shadow: no border, no entrance, so it
            // doesn't look like it grows when the drag starts.
            .bg(p.bg_surface)
            .shadow_md()
            .text_color(p.text)
            .children(mark)
            .child(div().flex_1().min_w_0().truncate().child(row.label.clone()))
    }
}

/// What a dragged row shows before its name.
#[derive(Clone, Copy)]
pub enum DragMark {
    Face(usize),
    Icon(gpui_kit::assets::IconName),
    None,
}

#[cfg(test)]
mod tests {
    use super::Preview;

    #[test]
    fn rows_swap_only_past_the_middle_in_the_direction_of_travel() {
        let order: Vec<String> = ["a", "b", "c"].iter().map(|s| s.to_string()).collect();
        // Dragging a down over b: only its lower half moves it.
        assert!(!super::crosses(&order, "a", "b", false));
        assert!(super::crosses(&order, "a", "b", true));
        // Dragging c up over b: only its upper half.
        assert!(super::crosses(&order, "c", "b", false));
        assert!(!super::crosses(&order, "c", "b", true));
    }

    #[test]
    fn the_preview_moves_the_dragged_row() {
        let ids: Vec<String> = ["a", "b", "c"].iter().map(|s| s.to_string()).collect();
        let p = |target: &str, after: bool| Preview {
            group: "g".into(),
            dragged: "a".into(),
            target: target.into(),
            after,
        };
        assert_eq!(p("c", false).apply("g", &ids), ["b", "a", "c"]);
        assert_eq!(p("c", true).apply("g", &ids), ["b", "c", "a"]);
        assert_eq!(p("c", true).apply("other", &ids), ["a", "b", "c"]);
    }
}
