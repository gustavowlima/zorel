// A memory an agent wants to keep, where it was learned (the chat) and in Needs you: what it is (a fact or a
// procedure), whose it will be (you, a project, an agent's notes), and the decision. In the chat it is one line under
// the reply it came from; once decided it stays as a receipt ("Kept · Undo"), a discarded one goes.
use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;

use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    net::types::{Memory, MemoryKind, MemoryState},
    state::store::Store,
    theme::{tokens, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        icon::{self, icon},
        space,
    },
};

/// "A fact" / "A procedure".
pub fn kind_label(m: &Memory) -> String {
    match m.kind {
        MemoryKind::Skill => t!("memoryChip.skill"),
        _ => t!("memoryChip.fact"),
    }
    .into_owned()
}

/// Whose it will be: "about you", "for the project zero", "in Tech Leader's notes", "for every agent".
pub fn scope_label(scope: &str, store: &Store) -> String {
    if scope == "user" {
        return t!("memoryChip.aboutYou").into_owned();
    }
    if let Some(id) = scope.strip_prefix("agent:") {
        return t!("memoryChip.notesOf", name = store.agent_name(Some(id))).into_owned();
    }
    if scope.starts_with("project:") {
        let name = crate::screens::memory::facts::owner_name(scope, store);
        return t!("memoryChip.inProject", name = name).into_owned();
    }
    t!("memoryChip.everyone").into_owned()
}

/// What to do with it.
pub type Decide = std::rc::Rc<dyn Fn(String, &'static str, &mut Window, &mut App) + 'static>;

/// The chat's line: the mark, "Wants to keep · a fact about you", the text (two lines at most), and Discard / Keep;
/// kept, it reads "Kept" with Undo.
pub fn chip(m: &Memory, store: &Store, decide: Decide, p: &Palette) -> AnyElement {
    let pending = matches!(m.state, MemoryState::Pending);
    let (label, tone) = if pending {
        (t!("memoryChip.wants"), p.warning)
    } else {
        (t!("memoryChip.kept"), p.success)
    };
    let what = format!("{} {}", kind_label(m).to_lowercase(), scope_label(&m.scope, store));
    let text = if m.title.trim().is_empty() {
        m.text.clone()
    } else {
        m.title.clone()
    };
    let id = m.id.clone();
    let button = |key: &str, label: String, variant: Variant, state: &'static str| {
        let (decide, id) = (decide.clone(), id.clone());
        Button::new(SharedString::from(format!("mem-{key}-{id}")), label)
            .variant(variant)
            .size(Size::Sm)
            .on_click(move |_, window, cx| decide(id.clone(), state, window, cx))
    };
    div()
        .flex()
        .items_center()
        .gap(px(space::X3))
        .px(px(space::X3))
        .py(px(space::X2_5))
        .rounded(px(tokens::RADIUS_CARD))
        .border_1()
        .border_color(p.border)
        .bg(p.bg_surface)
        .child(icon(IconName::Brain, icon::MD).text_color(tone))
        .child(
            div()
                .flex_1()
                .min_w_0()
                .flex()
                .flex_col()
                .gap(px(space::X0_5))
                .child(
                    div()
                        .flex()
                        .items_baseline()
                        .gap(px(space::X1_5))
                        .type_size(Step::Body)
                        .child(
                            div()
                                .flex_none()
                                .font_weight(FontWeight::MEDIUM)
                                .text_color(p.text)
                                .child(label.into_owned()),
                        )
                        .child(div().min_w_0().truncate().text_color(p.text_muted).child(what)),
                )
                .child(
                    div()
                        .type_size(Step::Body)
                        .text_color(p.text_secondary)
                        .line_clamp(2)
                        .child(text),
                ),
        )
        .map(|row| {
            if pending {
                row.child(button(
                    "discard",
                    t!("inbox.discard").into_owned(),
                    Variant::Ghost,
                    "forgotten",
                ))
                .when(m.replaces.is_none(), |r| {
                    r.child(button(
                        "keep",
                        t!("inbox.keep").into_owned(),
                        Variant::Primary,
                        "active",
                    ))
                })
            } else {
                row.child(button(
                    "undo",
                    t!("memoryChip.undo").into_owned(),
                    Variant::Ghost,
                    "forgotten",
                ))
            }
        })
        .into_any_element()
}
