// Layout pieces (apps/web/src/ui/layout.tsx): a card is the surface tone with the card radius and a hairline; a row
// sits inside it with the row radius (card radius − inset, concentric).
use gpui_kit::*;

use crate::theme::{tokens, tokens::Palette};
use crate::ui::space;

/// The width of a page's content column (lists, settings, forms): one for every page, so moving between them the
/// content doesn't jump. Usage (charts) and the chat keep wider columns of their own.
pub const PAGE_W: f32 = 760.;

pub fn card(p: &Palette) -> Div {
    div()
        .rounded(px(tokens::RADIUS_CARD))
        .bg(p.bg_surface)
        .border_1()
        .border_color(p.border)
        .p(px(tokens::INSET_CARD))
}

/// The one floating panel every menu, select, dropdown and popover draws (the context menu's look): `float` on a
/// stateful box that takes the pointer. Open it with the kit's Popover at `appearance(false)` (the kit's own ring and
/// padding would double the border) and let it enter with `motion::enter(.., MENU_IN_MS, ..)`.
pub fn panel(id: impl Into<ElementId>, p: &Palette) -> Stateful<Div> {
    float(div().id(id), p).occlude()
}

/// What floats over the page (menus, selects, popovers; web `rounded-card border-strong p-inset`, on the surface tone): the card
/// radius with the card inset, so the rows inside (row radius) are concentric with it. The kit's popover keeps its
/// shadow and motion; this only sets Zorel's geometry and colours.
pub fn float<S: Styled>(surface: S, p: &Palette) -> S {
    surface
        .rounded(px(tokens::RADIUS_CARD))
        .p(px(tokens::INSET_CARD))
        .border_1()
        .border_color(p.border_strong)
        .bg(p.bg_float) // the surface tone, opaque (no backdrop blur here): it floats by its line and shadow
        .shadow_lg()
        // One type size for everything that floats, whatever row opened it (a menu must not inherit its opener's font).
        .text_sm()
        .text_color(p.text)
}

/// A block's title (small, muted): the one heading every page's blocks use, over a card, a list or fields.
pub fn heading(p: &Palette, title: String) -> Div {
    div()
        .text_sm()
        .font_weight(FontWeight::MEDIUM)
        .text_color(p.text_muted)
        .child(title)
}

/// A titled block of a screen (Home's Needs you, the agents by project): the heading, an action on the right, then
/// the body. No caption under the title: what a block is reads from its content.
pub fn section(p: &Palette, title: String, action: Option<AnyElement>, body: impl IntoElement) -> Div {
    div()
        .flex()
        .flex_col()
        .gap(px(space::X2))
        .child(
            div()
                .flex()
                .items_center()
                .justify_between()
                .gap(px(space::X3))
                .min_h(px(space::X6))
                .child(heading(p, title))
                .children(action),
        )
        .child(body)
}

/// What is open or chosen in a list (a page, a section, a tab, a file): the selection's soft blue and its line.
/// Rows that aren't chosen keep a clear line of the same width, so choosing never shifts anything.
pub fn chosen<S: Styled>(s: S, on: bool, p: &Palette) -> S {
    if on {
        s.border_1().border_color(p.select_line).bg(p.select)
    } else {
        s.border_1().border_color(crate::ui::motion::fade(p.select_line, 0.))
    }
}

/// The room inside a content card.
pub const CONTENT_PAD: f32 = space::X5;

/// A card that holds rows (a list in a section).
pub fn rows(p: &Palette) -> Div {
    card(p).flex().flex_col().gap(px(space::X0_5))
}
