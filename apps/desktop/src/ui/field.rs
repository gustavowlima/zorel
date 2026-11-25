// A text field's frame, one for the whole app (the filled Select's look): the field tone, a strong hairline, the
// control radius, the control height for one line. Inputs and textareas draw without their own chrome
// (`appearance(false)`) inside it, so every field, select and search reads as the same family.
use gpui_kit::{assets::IconName, *};

use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    theme::tokens::{self, Palette},
    ui::{icon::icon, space},
};

/// A field's label, above its control (DESIGN.md › Type roles): small, medium, secondary.
pub fn label(text: impl Into<SharedString>, p: &Palette) -> Div {
    div()
        .type_size(Step::Small)
        .font_weight(FontWeight::MEDIUM)
        .text_color(p.text_secondary)
        .child(text.into())
}

/// A field's or a group's hint, under it (DESIGN.md › Type roles): small, dim.
pub fn hint(text: impl Into<SharedString>, p: &Palette) -> Div {
    div().type_size(Step::Small).text_color(p.text_dim).child(text.into())
}

/// One line: the field height (a filled Select's too), the text centred.
pub fn frame(content: impl IntoElement, p: &Palette) -> Div {
    div()
        .flex()
        .items_center()
        .h(px(tokens::FIELD_H))
        .px(px(space::X2_5))
        .rounded(px(tokens::RADIUS_CONTROL))
        .border_1()
        .border_color(p.border_strong)
        .bg(p.bg_field)
        .shadow(vec![crate::ui::layout::lit_top(p)])
        .type_size(Step::Body)
        .child(div().flex_1().min_w_0().child(content))
}

/// Several lines (a textarea): the same frame, growing with its text from the control height.
pub fn area(content: impl IntoElement, p: &Palette) -> Div {
    div()
        .min_h(px(tokens::FIELD_H))
        .px(px(space::X2_5))
        .py(px(space::X1_5))
        .rounded(px(tokens::RADIUS_ITEM))
        .border_1()
        .border_color(p.border_strong)
        .bg(p.bg_field)
        .shadow(vec![crate::ui::layout::lit_top(p)])
        .type_size(Step::Body)
        .child(content)
}

/// A search: the one-line frame with the magnifier before the text.
pub fn search(content: impl IntoElement, p: &Palette) -> Div {
    frame(
        div()
            .flex()
            .items_center()
            .gap(px(space::X2))
            .child(icon(IconName::Search, 14.).text_color(p.text_dim))
            .child(div().flex_1().min_w_0().child(content)),
        p,
    )
}

/// The search capsule of a screen's top bar (the prototype's): the magnifier, the field, the ⌘F hint. The caller adds
/// its id and any key handling to the returned box.
pub fn top_search(field: &Entity<gpui_kit::component::input::InputState>, p: &Palette) -> Div {
    div()
        .w(px(tokens::TOP_SEARCH_W))
        .h(px(tokens::TOP_SEARCH_H))
        .flex()
        .flex_none()
        .items_center()
        .gap(px(space::X2_5))
        .px(px(space::X3_5))
        .rounded_full()
        .bg(p.bg_control)
        .child(icon(IconName::Search, crate::ui::icon::MD).text_color(p.text_muted))
        .child(
            div()
                .flex_1()
                .min_w_0()
                .child(gpui_kit::component::input::Input::new(field).appearance(false)),
        )
        .child(
            div()
                .px(px(space::X1_5))
                .rounded(px(tokens::RADIUS_TAG))
                .bg(p.bg_hover)
                .type_size(Step::Label)
                .text_color(p.text_muted)
                .child("\u{2318}F"),
        )
}

/// One line in a dense place (a side panel, a popover, a settings row's control): the small control height.
pub fn frame_sm(content: impl IntoElement, p: &Palette) -> Div {
    frame(content, p)
        .h(px(tokens::CONTROL_H_SM))
        .rounded(px(tokens::RADIUS_CONTROL_SM))
}

/// A compact search (a side panel's filter, a picker).
pub fn search_sm(content: impl IntoElement, p: &Palette) -> Div {
    search(content, p)
        .h(px(tokens::CONTROL_H_SM))
        .rounded(px(tokens::RADIUS_CONTROL_SM))
}
