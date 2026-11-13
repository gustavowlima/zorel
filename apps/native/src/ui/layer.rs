// A full-window layer (the browser taken full screen, an image opened from a message): it covers the whole window
// on the canvas tone, above everything, and its first row is the window's own title strip: draggable, clear of the
// macOS window buttons, holding the layer's title on the left and its actions on the right. Escape closes it.
use gpui_kit::{prelude::FluentBuilder, *};

use crate::{theme, ui::space};

/// The room the macOS window buttons take at the strip's start (none elsewhere).
const LIGHTS: f32 = if cfg!(target_os = "macos") {
    crate::app::TRAFFIC_LIGHTS_W
} else {
    0.
};

/// `body` over the whole window, under a strip with `title` and `actions`; `on_close` runs on Escape.
pub fn full(
    id: impl Into<ElementId>,
    title: Option<AnyElement>,
    actions: Vec<AnyElement>,
    body: AnyElement,
    on_close: impl Fn(&mut Window, &mut App) + 'static,
    window: &Window,
) -> AnyElement {
    let p = theme::palette(window);
    let size = window.viewport_size();
    deferred(
        anchored().position(point(px(0.), px(0.))).child(
            div()
                .id(id)
                .occlude()
                .w(size.width)
                .h(size.height)
                .flex()
                .flex_col()
                .bg(p.bg_canvas)
                .text_color(p.text)
                .on_key_down(move |e: &KeyDownEvent, window, cx| {
                    if e.keystroke.key == "escape" {
                        on_close(window, cx);
                    }
                })
                .child(
                    div()
                        .window_control_area(WindowControlArea::Drag)
                        .flex()
                        .flex_none()
                        .items_center()
                        .gap(px(space::X2))
                        .h(px(crate::ui::header::HEIGHT))
                        .pl(px(LIGHTS + space::X3))
                        .pr(px(space::X3))
                        .border_b_1()
                        .border_color(p.border)
                        .child(
                            div()
                                .flex_1()
                                .min_w_0()
                                .truncate()
                                .font_weight(FontWeight::MEDIUM)
                                .children(title),
                        )
                        .when(!actions.is_empty(), |s| s.children(actions)),
                )
                .child(div().flex_1().min_h_0().flex().flex_col().child(body)),
        ),
    )
    .with_priority(2)
    .into_any_element()
}
