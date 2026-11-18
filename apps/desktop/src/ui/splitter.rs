// A panel's draggable edge: a hairline that lights on hover, a wider grip to drag (the left-right resize cursor), and
// a splitter for the keyboard (focusable; the value and its limits are read by assistive technology). The caller
// places it (absolute, straddling the edge: `.left(px(-space::X1))`), and handles the press, the drag and the keys.
// Users: the chat's side panel (its left edge) and the Files full window's sidebar (its right edge).
use gpui_kit::*;

use crate::theme::tokens::Palette;
use crate::ui::{motion, space};

/// The grip, `space::X2` wide, its hairline in the middle; the caller adds the position and the handlers.
pub fn edge(
    id: impl Into<ElementId>,
    label: String,
    (value, min, max): (f32, f32, f32),
    focus: &FocusHandle,
    p: &Palette,
) -> Stateful<Div> {
    div()
        .id(id)
        .role(Role::Splitter)
        .aria_label(label)
        .aria_numeric_value(f64::from(value))
        .aria_min_numeric_value(f64::from(min))
        .aria_max_numeric_value(f64::from(max))
        .track_focus(focus)
        .absolute()
        .top_0()
        .bottom_0()
        .w(px(space::X2))
        .cursor(CursorStyle::ResizeLeftRight)
        .child(
            div()
                .absolute()
                .top_0()
                .bottom_0()
                .left(px(space::X1))
                .w_px()
                .bg(p.border),
        )
        .hover(|s| s.bg(motion::fade(p.accent, 0.25)))
        .focus_visible(|s| s.bg(motion::fade(p.accent, 0.4)))
}
