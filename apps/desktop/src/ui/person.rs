// A person of a team server (spec 030): their initials in a round avatar, and a row of a checked list of people (Novo
// canal, the channel's members panel). The tokens only; the callers add the click.
use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};

use crate::{
    theme::tokens::{self, Palette},
    ui::{
        face,
        icon::{self, icon},
        space,
        type_scale::{Step, TypeStep},
    },
};

/// A round avatar with the person's initials.
/// `size` is a face size (`face::FACE_M` for rows, `FACE_S` beside a message).
pub fn avatar(p: &Palette, name: &str, size: Pixels) -> Div {
    div()
        .flex()
        .flex_none()
        .items_center()
        .justify_center()
        .size(size)
        .rounded_full()
        .bg(p.bg_control_hover)
        .type_step(Step::Label)
        .font_weight(FontWeight::SEMIBOLD)
        .text_color(p.text)
        .child(zorel_model::people::initials(name))
}

/// A message's author line in a shared channel: the small avatar, the name and when (already formatted).
pub fn byline(p: &Palette, name: &str, when: String) -> Div {
    div()
        .flex()
        .items_center()
        .gap(px(space::X2))
        .child(avatar(p, name, px(face::FACE_S)))
        .child(
            div()
                .type_size(Step::Body)
                .font_weight(FontWeight::SEMIBOLD)
                .child(name.to_string()),
        )
        .child(div().type_size(Step::Small).text_color(p.text_dim).child(when))
}

/// A round box that is checked (the accent with a tick) or empty.
pub fn check_circle(p: &Palette, on: bool) -> Div {
    div()
        .flex()
        .flex_none()
        .items_center()
        .justify_center()
        .size(px(space::X5))
        .rounded_full()
        .when(on, |d| {
            d.bg(p.accent)
                .child(icon(IconName::Check, icon::SM).text_color(p.on_accent))
        })
        .when(!on, |d| d.border_1().border_color(p.border_strong))
}

/// A row of the checked list: the avatar, the name (with a muted line under it when there is one), and the box at the end.
pub fn pick_row(p: &Palette, id: impl Into<ElementId>, name: &str, hint: Option<String>, on: bool) -> Stateful<Div> {
    div()
        .id(id)
        .role(Role::CheckBox)
        .aria_label(name.to_string())
        .aria_toggled(if on { Toggled::True } else { Toggled::False })
        .flex()
        .items_center()
        .gap(px(space::X3))
        .px(px(space::X3))
        .py(px(space::X2))
        .rounded(px(tokens::RADIUS_ROW))
        .cursor_pointer()
        .hover(|s| s.bg(p.bg_hover))
        .child(avatar(p, name, px(face::FACE_M)))
        .child(
            div()
                .flex_1()
                .min_w_0()
                .flex()
                .flex_col()
                .child(
                    div()
                        .type_size(Step::Body)
                        .font_weight(FontWeight::MEDIUM)
                        .truncate()
                        .child(name.to_string()),
                )
                .when_some(hint, |d, h| {
                    d.child(
                        div()
                            .type_size(Step::Small)
                            .text_color(p.text_muted)
                            .truncate()
                            .child(h),
                    )
                }),
        )
        .child(check_circle(p, on))
}
