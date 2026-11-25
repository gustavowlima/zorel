// Zorel's icons (prototype `.ic`): one stroke (1.6, set when the SVG loads: assets.rs), three sizes. Every icon in
// the app goes through here so sizes never drift.
use gpui_kit::{assets::IconName, component::Icon, *};

use crate::{assets, net::link::DeviceKind};

/// In rows, buttons and fields.
pub const MD: f32 = 16.;
/// Beside small text (12.5px).
pub const SM: f32 = 15.;
/// Chevrons and chips.
pub const XS: f32 = 13.;

pub fn icon(name: IconName, size: f32) -> Icon {
    sized(Icon::new(name), size)
}

/// A device by what it is: the Designer's phone or computer.
pub fn device(kind: DeviceKind, size: f32) -> Icon {
    let path = match kind {
        DeviceKind::Phone => assets::PHONE,
        DeviceKind::Computer => assets::COMPUTER,
    };
    sized(Icon::empty().path(path), size)
}

/// The pin drawn filled: what is always in context.
pub fn pin_filled(size: f32) -> Icon {
    sized(Icon::empty().path(assets::PIN_FILLED), size)
}

/// A coloured mark (an SVG painted with its own colours, not a tint), `size` px square.
pub fn mark(path: impl Into<ImageSource>, size: f32) -> Img {
    img(path).flex_none().size(dim(size))
}

fn sized(icon: Icon, size: f32) -> Icon {
    icon.size(dim(size))
}

fn dim(size: f32) -> Pixels {
    px(size)
}

/// An icon on a round tile of the control tone, 32px (the lead of a power row, a summary card, a memory row).
pub fn tile(glyph: AnyElement, p: &crate::theme::tokens::Palette) -> AnyElement {
    div()
        .size(px(crate::ui::space::X8))
        .rounded_full()
        .bg(p.bg_control)
        .flex()
        .items_center()
        .justify_center()
        .child(glyph)
        .into_any_element()
}
