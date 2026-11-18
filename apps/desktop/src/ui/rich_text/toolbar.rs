// The format toolbar (the web app markdown-editor.tsx): the heading levels, the marks, the lists and the quote and code
// block, each showing whether the caret is in it. A button's name is its tooltip and what a screen reader says.
use gpui_kit::{
    Context, ElementId, InteractiveElement as _, IntoElement, ParentElement as _, Role, SharedString,
    StatefulInteractiveElement as _, Styled as _, assets::IconName, div, px,
};
use rust_i18n::t;
use zorel_markdown::edit::Active;

use super::RichText;
use crate::{
    theme::tokens::Palette,
    ui::{
        button::{Button, Size, Variant},
        space,
    },
};

/// What a toolbar button does.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tool {
    Heading(u8),
    Bold,
    Italic,
    Code,
    Link,
    Bullets,
    Numbers,
    Quote,
    CodeBlock,
}

impl Tool {
    /// The button's id part (stable across renders).
    fn name(self) -> &'static str {
        match self {
            Tool::Heading(1) => "h1",
            Tool::Heading(2) => "h2",
            Tool::Heading(_) => "h3",
            Tool::Bold => "bold",
            Tool::Italic => "italic",
            Tool::Code => "code",
            Tool::Link => "link",
            Tool::Bullets => "bullets",
            Tool::Numbers => "numbers",
            Tool::Quote => "quote",
            Tool::CodeBlock => "code-block",
        }
    }
}

/// The toolbar row: three groups (headings; marks and link; lists, quote and code block), with a rule between them.
pub fn row(active: &Active, link_open: bool, p: &Palette, cx: &mut Context<RichText>) -> impl IntoElement + use<> {
    let groups: [Vec<(Tool, IconName, String, bool)>; 3] = [
        vec![
            (
                Tool::Heading(1),
                IconName::Heading1,
                t!("pages.tool.h1").into_owned(),
                active.heading == Some(1),
            ),
            (
                Tool::Heading(2),
                IconName::Heading2,
                t!("pages.tool.h2").into_owned(),
                active.heading == Some(2),
            ),
            (
                Tool::Heading(3),
                IconName::Heading3,
                t!("pages.tool.h3").into_owned(),
                active.heading == Some(3),
            ),
        ],
        vec![
            (
                Tool::Bold,
                IconName::Bold,
                t!("pages.tool.bold").into_owned(),
                active.marks.bold,
            ),
            (
                Tool::Italic,
                IconName::Italic,
                t!("pages.tool.italic").into_owned(),
                active.marks.italic,
            ),
            (
                Tool::Code,
                IconName::Code,
                t!("pages.tool.code").into_owned(),
                active.marks.code,
            ),
            (
                Tool::Link,
                IconName::Link,
                t!("pages.tool.link").into_owned(),
                link_open || active.marks.link.is_some(),
            ),
        ],
        vec![
            (
                Tool::Bullets,
                IconName::List,
                t!("pages.tool.bullets").into_owned(),
                active.bullets,
            ),
            (
                Tool::Numbers,
                IconName::ListOrdered,
                t!("pages.tool.numbers").into_owned(),
                active.numbers,
            ),
            (
                Tool::Quote,
                IconName::Quote,
                t!("pages.tool.quote").into_owned(),
                active.quote,
            ),
            (
                Tool::CodeBlock,
                IconName::SquareCode,
                t!("pages.tool.codeBlock").into_owned(),
                active.code_block,
            ),
        ],
    ];
    let mut row = div()
        .id("rich-toolbar")
        .role(Role::Toolbar)
        .aria_label(t!("pages.format").into_owned())
        .flex()
        .flex_wrap()
        .items_center()
        .gap(px(space::X0_5))
        .px(px(space::X1_5))
        .py(px(space::X1))
        .border_b_1()
        .border_color(p.border);
    for (index, group) in groups.into_iter().enumerate() {
        if index > 0 {
            row = row.child(
                div()
                    .w(px(space::X0_5 / 2.))
                    .h(px(space::X4))
                    .mx(px(space::X1))
                    .bg(p.border),
            );
        }
        for (tool, icon, label, on) in group {
            row = row.child(
                Button::icon_only(
                    ElementId::from(SharedString::from(format!("rich-tool-{}", tool.name()))),
                    icon,
                    label,
                )
                .variant(if on { Variant::Secondary } else { Variant::Ghost })
                .size(Size::Xs)
                .on_click(cx.listener(move |this, _, window, cx| this.tool(tool, window, cx))),
            );
        }
    }
    row
}
