// A block of code or a command (markdown fences, a command waiting for approval, a CLI's output): the code tone, a
// hairline and the mono face, its language on a line above the text, a Copy button, and the text selectable (drag,
// double-click, ⌘C). One component so every code surface looks and later highlights the same.
use gpui_kit::{assets::IconName, *};
use rust_i18n::t;

use crate::theme::{tokens, tokens::Palette};
use crate::ui::button::{Button, Size, Variant};
use crate::ui::motion::fade;
use crate::ui::selectable::Selectable;
use crate::ui::space;
use crate::ui::type_scale::{Step, TypeStep};

/// The monospace face used for code.
pub const MONO: &str = "Menlo";

/// A block of code. `id` keeps its elements stable across renders (the caller's domain id, never an index); `lang` is
/// the fence's language, shown above the text when it names one (empty when it does not).
pub fn code_block(id: &str, p: &Palette, lang: &str, text: String) -> Div {
    let copied = text.clone();
    let copy = Button::icon_only(
        SharedString::from(format!("{id}-copy")),
        IconName::Copy,
        t!("common.copy").into_owned(),
    )
    .variant(Variant::Ghost)
    .size(Size::Sm)
    .on_click(move |_, _, cx| cx.write_to_clipboard(ClipboardItem::new_string(copied.clone())));
    div()
        .flex()
        .flex_col()
        .gap(px(space::X1))
        .rounded(px(tokens::RADIUS_CONTROL))
        .bg(p.bg_code)
        .border_1()
        .border_color(p.border)
        .p(px(space::X2_5))
        .font_family(MONO)
        .type_size(Step::Small)
        .child(
            div()
                .flex()
                .items_center()
                .justify_between()
                .gap(px(space::X2))
                .child(if lang.is_empty() {
                    div().into_any_element()
                } else {
                    div()
                        .id(SharedString::from(format!("{id}-lang")))
                        .test_support()
                        .min_w_0()
                        .truncate()
                        .type_size(Step::Label)
                        .text_color(p.text_muted)
                        .child(lang.to_string())
                        .into_any_element()
                })
                .child(
                    div()
                        .id(SharedString::from(format!("{id}-copy-slot")))
                        .test_support()
                        .flex_none()
                        .child(copy),
                ),
        )
        .child(Selectable::new(
            SharedString::from(format!("{id}-text")),
            text,
            Vec::new(),
            fade(p.accent, 0.35),
        ))
}

#[cfg(test)]
mod tests {
    use gpui_kit::{
        AppContext as _, Context, IntoElement, Render, TestAppContext, Window, base::Root, test::TestWindowExt,
    };

    use super::code_block;
    use crate::{screens::home::harness, theme};

    /// One block on its own in a window (the harness's window, as the screens draw in the app).
    struct Snippet {
        lang: &'static str,
        text: &'static str,
    }

    impl Render for Snippet {
        fn render(&mut self, window: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            code_block("snippet", theme::palette(window), self.lang, self.text.to_string())
        }
    }

    /// A fence's language shows above its text, and the Copy button puts the whole text on the clipboard (the text is
    /// selectable too, ui/selectable).
    #[gpui_kit::test]
    async fn a_code_block_names_its_language_and_copies_its_text(cx: &mut TestAppContext) {
        harness::globals(cx);
        let window = cx.update(|cx| {
            let (window, _) = gpui_kit::open_window(harness::options(), cx, |_, cx| {
                cx.new(|_| Snippet {
                    lang: "rust",
                    text: "fn main() {}",
                })
            })
            .expect("the window opens");
            window.downcast::<Root>().expect("the root")
        });
        let (labelled, copyable) = harness::frame(cx, window, |w| {
            (
                w.try_find("snippet-lang".to_string()).is_some(),
                w.try_find("snippet-copy-slot".to_string()).is_some(),
            )
        });
        assert!(labelled, "the fence's language shows above the text");
        assert!(copyable, "the block has a Copy button");

        cx.update_window(window.into(), |_, window, cx| window.click("snippet-copy-slot", cx))
            .expect("the window is open");
        cx.run_until_parked();
        let copied = cx.update(|cx| cx.read_from_clipboard().and_then(|item| item.text()));
        assert_eq!(copied.as_deref(), Some("fn main() {}"), "Copy takes the code as it is");
    }

    /// A block without a language draws no label (the Copy button stays).
    #[gpui_kit::test]
    async fn a_block_without_a_language_has_no_label(cx: &mut TestAppContext) {
        harness::globals(cx);
        let window = cx.update(|cx| {
            let (window, _) = gpui_kit::open_window(harness::options(), cx, |_, cx| {
                cx.new(|_| Snippet {
                    lang: "",
                    text: "plain",
                })
            })
            .expect("the window opens");
            window.downcast::<Root>().expect("the root")
        });
        let (labelled, copyable) = harness::frame(cx, window, |w| {
            (
                w.try_find("snippet-lang".to_string()).is_some(),
                w.try_find("snippet-copy-slot".to_string()).is_some(),
            )
        });
        assert!(!labelled);
        assert!(copyable);
    }
}
