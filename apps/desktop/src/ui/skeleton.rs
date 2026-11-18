// Skeletons (specs/019-native-desktop/motion-map.md): while a screen loads, the shape of what will come, not a
// "Checking…" or a spinner in the middle of the page. Blocks in the controls' tone breathe together (a slow pulse);
// still under reduced motion. Compose: `line`, `circle`, `row` (a face and two lines), `rows` (a card of rows),
// `card`, `tiles`, `chart`.
use gpui_kit::*;

use crate::{
    theme::{self, tokens},
    ui::{motion, space},
};

/// One breath, in and out.
const BREATH_MS: u64 = 1600;

/// A skeleton's frame as a screen reader hears it: a status named "Loading" (the shapes inside say nothing).
fn loading(key: &SharedString) -> Stateful<Div> {
    div()
        .id(SharedString::from(format!("{key}-loading")))
        .role(Role::Status)
        .aria_label(rust_i18n::t!("common.loading").into_owned())
}

/// A block that breathes; `key` makes its animation its own.
fn block(key: SharedString, w: Length, h: f32, radius: f32, window: &Window, cx: &App) -> AnyElement {
    let p = theme::palette(window);
    let shape = div().w(w).h(px(h)).flex_none().rounded(px(radius)).bg(p.bg_control);
    if cx.reduce_motion() {
        return shape.into_any_element();
    }
    shape
        .with_animation(
            ElementId::from(key),
            Animation::new(motion::ms(BREATH_MS)).repeat(),
            |el, t| el.opacity(0.55 + 0.45 * (0.5 - 0.5 * (t * std::f32::consts::TAU).cos())),
        )
        .into_any_element()
}

/// A line of text to come, `share` of the width.
pub fn line(key: impl Into<SharedString>, share: f32, window: &Window, cx: &App) -> AnyElement {
    block(key.into(), relative(share).into(), 10., 999., window, cx)
}

/// A face or an icon to come.
pub fn circle(key: impl Into<SharedString>, d: f32, window: &Window, cx: &App) -> AnyElement {
    block(key.into(), px(d).into(), d, 999., window, cx)
}

/// A row to come: a face, a title and a line under it.
pub fn row(key: impl Into<SharedString>, window: &Window, cx: &App) -> AnyElement {
    let key: SharedString = key.into();
    div()
        .flex()
        .items_center()
        .gap(px(space::X3))
        .px(px(space::X3))
        .py(px(space::X3))
        .child(circle(format!("{key}-face"), 28., window, cx))
        .child(
            div()
                .flex()
                .flex_col()
                .flex_1()
                .gap(px(space::X2))
                .child(line(format!("{key}-title"), 0.35, window, cx))
                .child(line(format!("{key}-hint"), 0.6, window, cx)),
        )
        .into_any_element()
}

/// A card of `n` rows to come (a list in a section).
pub fn rows(key: impl Into<SharedString>, n: usize, window: &Window, cx: &App) -> AnyElement {
    let key: SharedString = key.into();
    let p = theme::palette(window);
    loading(&key)
        .flex()
        .flex_col()
        .p(px(space::X1))
        .rounded(px(tokens::RADIUS_CARD))
        .bg(p.bg_surface)
        .border_1()
        .border_color(p.border)
        .children((0..n).map(|i| row(format!("{key}-{i}"), window, cx)))
        .into_any_element()
}

/// A card to come, `h` tall, with a title line and a body.
pub fn card(key: impl Into<SharedString>, h: f32, window: &Window, cx: &App) -> AnyElement {
    let key: SharedString = key.into();
    let p = theme::palette(window);
    loading(&key)
        .flex()
        .flex_col()
        .gap(px(space::X3))
        .h(px(h))
        .p(px(space::X5))
        .rounded(px(tokens::RADIUS_CARD))
        .bg(p.bg_surface)
        .border_1()
        .border_color(p.border)
        .child(line(format!("{key}-title"), 0.25, window, cx))
        .child(div().flex_1().child(block(
            format!("{key}-body").into(),
            relative(1.).into(),
            (h - 80.).max(10.),
            tokens::RADIUS_CONTROL,
            window,
            cx,
        )))
        .into_any_element()
}

/// `n` stat tiles to come, side by side.
pub fn tiles(key: impl Into<SharedString>, n: usize, window: &Window, cx: &App) -> AnyElement {
    let key: SharedString = key.into();
    let p = theme::palette(window);
    div()
        .flex()
        .gap(px(space::X3))
        .children((0..n).map(|i| {
            div()
                .flex()
                .flex_col()
                .flex_1()
                .gap(px(space::X3))
                .p(px(space::X4))
                .rounded(px(tokens::RADIUS_CARD))
                .bg(p.bg_surface)
                .border_1()
                .border_color(p.border)
                .child(line(format!("{key}-{i}-label"), 0.5, window, cx))
                .child(block(
                    format!("{key}-{i}-value").into(),
                    relative(0.4).into(),
                    20.,
                    6.,
                    window,
                    cx,
                ))
        }))
        .into_any_element()
}
