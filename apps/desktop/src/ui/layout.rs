// Layout pieces (the web app's src/ui/layout.tsx): a card is the surface tone with the card radius and a hairline; a row
// sits inside it with the row radius (card radius − inset, concentric).
use gpui_kit::{prelude::FluentBuilder, *};

use crate::theme::{tokens, tokens::Palette};
use crate::ui::button::{Button, Size, Variant};
use crate::ui::space;
use crate::ui::type_scale::{Step, TypeStep};

/// The two content widths. PAGE_W: lists, settings, forms and Home, so moving between them the content doesn't jump.
/// PANEL_W: what needs room (the conversation, Usage's charts, the Routines week). No screen keeps a width of its own.
pub const PAGE_W: f32 = 760.;
pub const PANEL_W: f32 = 920.;
/// The message box's menus (design spec phase 3 §2): the + menu, and the @ list.
pub const MENU_W: f32 = 288.;
/// The file tree sidebar beside the editor in the Files full window.
pub const TREE_W: f32 = 260.;
/// The chat's browser card: as wide as a computer screen's preview (360) and its padding, so the page inside keeps the
/// browser's own 16:10 shape instead of filling the chat.
pub const BROWSER_W: f32 = 384.;
/// The preview's height: the card's inner width at 16:10 (360 × 10 / 16).
pub const PREVIEW_H: f32 = 225.;
pub const LIST_W: f32 = 320.;
/// A side panel that edits what is picked on a canvas (a routine step's fields).
pub const INSPECTOR_W: f32 = 400.;
/// Settings › Phone's QR tile (design spec phase 3 §3.2); its squares keep the QR's quiet zone inside it.
pub const QR_SIZE: f32 = 200.;
/// A hairline: the 1 px line of a divider, an underline or a split's gap (a 2 px ring is two of them).
pub const HAIRLINE: f32 = 1.;
/// A diff's line-number column and its +/- column (ui/diff.rs).
pub const DIFF_NUM_W: f32 = 36.;
pub const DIFF_MARK_W: f32 = 14.;
/// A pill's widest label before it truncates: the web's max-w-60 (the memory chip) and max-w-56 (the git branch).
pub const PILL_W: f32 = 240.;
pub const PILL_NARROW_W: f32 = 224.;

/// A power row (an agent's permissions): what it reaches on the left in a fixed-width lead, so the titles line up
/// across the rows; its title and hint; its control on the right, centred on the row. The control is not on the
/// title's line (that is the settings' SettingRow), so every row of a page centres the same way.
pub fn power_row(
    lead: AnyElement,
    title: String,
    hint: String,
    control: AnyElement,
    warn: bool,
    p: &Palette,
) -> AnyElement {
    div()
        .flex()
        .items_center()
        .gap(px(space::X3_5))
        .px(px(space::X6))
        .py(px(space::X3_5))
        .child(
            div()
                .flex_none()
                .self_start()
                .w(px(space::X8))
                .h(px(space::X8))
                .flex()
                .items_center()
                .justify_center()
                .child(lead),
        )
        .child(
            div()
                .flex()
                .flex_col()
                .flex_1()
                .min_w_0()
                .self_start()
                .pt(px(tokens::HAIRLINE))
                .gap(px(space::X0_5))
                .child(div().font_weight(FontWeight::MEDIUM).child(title))
                .child(
                    div()
                        .max_w(px(360.))
                        .type_size(Step::Small)
                        .text_color(if warn { p.warning } else { p.text_muted })
                        .child(hint),
                ),
        )
        .child(div().flex_none().ml(px(space::X3)).child(control))
        .into_any_element()
}

/// A card of rows on the surface, a hairline between them that starts `left` px in and stops `right` px short, inside
/// `pad` px of card padding. Every list of rows (settings' groups, an agent's tools, the memory card) is this one.
pub fn divided_card(rows: Vec<AnyElement>, p: &Palette, pad: f32, left: f32, right: f32) -> Div {
    let last = rows.len().saturating_sub(1);
    div()
        .flex()
        .flex_col()
        .p(px(pad))
        .rounded(px(tokens::RADIUS_CARD))
        .overflow_hidden()
        .bg(p.bg_surface)
        .border_1()
        .border_color(p.border)
        .shadow(vec![lit_top(p)])
        .children(rows.into_iter().enumerate().map(|(i, r)| {
            div().child(r).when(i < last, |d| {
                d.child(
                    div()
                        .h(px(HAIRLINE))
                        .ml(px(left))
                        .mr(px(right))
                        .bg(crate::screens::settings::divider(p)),
                )
            })
        }))
}

pub fn card(p: &Palette) -> Div {
    div()
        .rounded(px(tokens::RADIUS_CARD))
        .bg(p.bg_surface)
        .border_1()
        .border_color(p.border)
        .p(px(tokens::INSET_CARD))
        .shadow(vec![lit_top(p)])
}

/// A card's top edge catches the light: a 1px inset line in the highlight tone (the prototype's `inset 0 1px 0`
/// hairline), so a card reads lifted from the canvas by its top edge, not by a shadow. Every card uses it.
pub fn lit_top(p: &Palette) -> BoxShadow {
    BoxShadow {
        color: p.top_light.into(),
        offset: Point::new(Pixels::ZERO, px(tokens::HAIRLINE)),
        blur_radius: Pixels::ZERO,
        spread_radius: Pixels::ZERO,
        inset: true,
    }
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
    // The kit's large shadow stays; the top light goes in front of it.
    let mut probe = div().shadow_lg();
    let mut shadows = probe.style().box_shadow.take().unwrap_or_default();
    shadows.insert(0, lit_top(p));
    surface
        .rounded(px(tokens::RADIUS_CARD))
        .p(px(tokens::INSET_CARD))
        .border_1()
        .border_color(p.border_strong)
        .bg(p.bg_float) // the surface tone, opaque (no backdrop blur here): it floats by its line and shadow
        .shadow(shadows)
        // One type size for everything that floats, whatever row opened it (a menu must not inherit its opener's font).
        .type_size(Step::Body)
        .text_color(p.text)
}

/// A block's title (small, muted): the one heading every page's blocks use, over a card, a list or fields.
pub fn heading(p: &Palette, title: String) -> Div {
    div()
        .type_size(Step::Small)
        .font_weight(FontWeight::MEDIUM)
        .text_color(p.text_muted)
        .child(title)
}

/// A titled block of a screen (Home's Needs you, the agents by project): the heading, an action on the right, then
/// the body. No caption under the title: what a block is reads from its content.
pub fn section(p: &Palette, title: String, action: Option<AnyElement>, body: impl IntoElement) -> Div {
    block(heading(p, title), action, body)
}

/// A titled block whose title carries a note on its line (the prototype's `.sh`: the title in bold, what it is for after
/// it, both on one baseline), then an optional action on the right and the body.
pub fn section_note(
    p: &Palette,
    title: String,
    note: String,
    action: Option<AnyElement>,
    body: impl IntoElement,
) -> Div {
    let head = div()
        .flex()
        .items_baseline()
        .gap(px(space::X2))
        .px(px(space::X1))
        .child(
            div()
                .type_size(Step::Small)
                .font_weight(FontWeight::SEMIBOLD)
                .text_color(p.text_secondary)
                .child(title),
        )
        .child(div().type_size(Step::Small).text_color(p.text_muted).child(note));
    block(head, action, body)
}

/// A block's head (the title side, the action on the right) over its body.
fn block(head: impl IntoElement, action: Option<AnyElement>, body: impl IntoElement) -> Div {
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
                .child(head)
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

/// A count beside a title, in a neutral pill (the label step on the controls' wash). The state colours stay on dots
/// and outlines (Home's badges), never on a count.
pub fn count_pill(p: &Palette, n: usize) -> Div {
    div()
        .flex()
        .items_center()
        .h(px(space::X5))
        .px(px(space::X2))
        .rounded_full()
        .bg(p.bg_control)
        .type_step(Step::Label)
        .tabular_nums()
        .text_color(p.text_secondary)
        .child(n.to_string())
}

/// A badge: a state's dot and a short label in the label step ("● 2 pendências"). A screen reader hears it as a
/// status with that label (the dot's colour is never the only signal).
pub fn badge(p: &Palette, id: impl Into<ElementId>, dot: Rgba, label: String) -> Stateful<Div> {
    div()
        .id(id)
        .role(Role::Status)
        .aria_label(label.clone())
        .flex()
        .items_center()
        .gap(px(space::X1_5))
        .h(px(tokens::CONTROL_H_XS))
        .px(px(space::X2_5))
        .rounded_full()
        .bg(p.bg_control)
        .type_step(Step::Label)
        .text_color(p.text_secondary)
        .child(div().size(px(space::X1_5)).rounded_full().bg(dot))
        .child(label)
}

/// A line that couldn't load: why, in muted text, and Try again on the right, in a card.
pub fn retry_row(
    p: &Palette,
    id: impl Into<ElementId>,
    message: String,
    on_retry: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
) -> Div {
    card(p).child(
        div()
            .flex()
            .items_center()
            .justify_between()
            .gap(px(space::X3))
            .px(px(space::X2_5))
            .py(px(space::X2))
            .child(div().text_color(p.text_muted).child(message))
            .child(
                Button::new(id, rust_i18n::t!("common.retry").into_owned())
                    .variant(Variant::Secondary)
                    .size(Size::Sm)
                    .on_click(on_retry),
            ),
    )
}

/// A screen's leading block (Home's Pendências, Working now, Today): the lead-size title in the text tone with its
/// count in a pill, an action on the right, then the body. Other pages keep `section`'s small muted heading.
pub fn lead_section(
    p: &Palette,
    title: String,
    count: Option<Div>,
    action: Option<AnyElement>,
    body: impl IntoElement,
) -> Div {
    div()
        .flex()
        .flex_col()
        .gap(px(space::X3))
        .child(
            div()
                .flex()
                .items_center()
                .justify_between()
                .gap(px(space::X3))
                .min_h(px(space::X7))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X2))
                        .child(div().type_step(Step::Lead).text_color(p.text).child(title))
                        .children(count),
                )
                .children(action),
        )
        .child(body)
}

/// The room inside a content card.
pub const CONTENT_PAD: f32 = space::X5;

/// A card that holds rows (a list in a section).
pub fn rows(p: &Palette) -> Div {
    card(p).flex().flex_col().gap(px(space::X0_5))
}

/// A notice at the foot of a panel (the parent is `relative`): a check, what happened, and its one action. Centred.
pub fn toast(p: &Palette, text: String, action: Button) -> Div {
    use crate::ui::icon::{self, icon};
    div()
        .absolute()
        .bottom(px(tokens::TOAST_BOTTOM))
        .left_0()
        .right_0()
        .flex()
        .justify_center()
        .child(
            div()
                .flex()
                .items_center()
                .gap(px(space::X3))
                .pl(px(space::X4))
                .pr(px(space::X2))
                .py(px(space::X2))
                .bg(p.bg_raised)
                .border_1()
                .border_color(p.border_strong)
                .rounded(px(tokens::RADIUS_MENU))
                .child(icon(gpui_kit::assets::IconName::CircleCheck, icon::MD).text_color(p.success))
                .child(div().type_size(Step::Body).text_color(p.text).child(text))
                .child(action.variant(Variant::Link).size(Size::Sm)),
        )
}
