// "Quit Zorel?" (row 1.11; the web's quit dialog): Quit stops the agents and routines (shell/quit.rs), Cancel keeps
// everything running, and Don't ask again is kept in the prefs. It is a Zorel sheet (ui/dialog.rs), opened by
// shell/quit.rs `request` in the main window.
use std::rc::Rc;

use gpui_kit::{component::WindowExt as _, *};
use rust_i18n::t;

use crate::{
    shell::quit::quit_now,
    state::prefs::Prefs,
    ui::{
        button::{Button, Variant},
        dialog::{Sheet, Width, sheet},
        switch,
    },
};

/// The question on screen, as a weak handle: its sheet holds the only strong one, so the handle is empty once the sheet
/// is gone. Holding ⌘Q repeats the action; without this each repeat would stack another question.
#[derive(Default)]
struct Asked(Option<WeakEntity<DontAsk>>);

impl Global for Asked {}

/// Opens the question in `window`, unless it is already on screen.
pub fn open(window: &mut Window, cx: &mut App) {
    if cx
        .try_global::<Asked>()
        .and_then(|asked| asked.0.as_ref())
        .is_some_and(|dont_ask| dont_ask.upgrade().is_some())
    {
        return;
    }
    let dont_ask = cx.new(|_| DontAsk::default());
    cx.set_global(Asked(Some(dont_ask.downgrade())));
    window.open_dialog(cx, move |dialog, window, _| {
        let quit_dont_ask = dont_ask.clone();
        sheet(
            dialog,
            window,
            Width::Sm,
            Sheet {
                title: t!("desktop.quit.title").into_owned(),
                description: Some(t!("desktop.quit.body").into_owned()),
                body: Some(dont_ask.clone().into_any_element()),
                actions: vec![
                    Button::new("quit-cancel", t!("common.cancel").into_owned())
                        .on_click(|_, window, cx| window.close_dialog(cx))
                        .into_any_element(),
                    Button::new("quit-now", t!("desktop.quit.quit").into_owned())
                        .variant(Variant::Primary)
                        .on_click(move |_, _, cx| {
                            if quit_dont_ask.read(cx).on {
                                Prefs::update(cx, |prefs| prefs.dont_ask_quit = true);
                            }
                            quit_now(cx);
                        })
                        .into_any_element(),
                ],
            },
        )
    });
}

/// The "Don't ask again" switch's state: an entity, so the switch redraws when it is turned.
#[derive(Default)]
struct DontAsk {
    on: bool,
}

impl Render for DontAsk {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl DontAsk {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let view = cx.entity().downgrade();
        switch::switch(
            "quit-dont-ask",
            t!("desktop.quit.dontAsk").into_owned(),
            self.on,
            Rc::new(move |on, _, cx| {
                let _ = view.update(cx, |this, cx| {
                    this.on = on;
                    cx.notify();
                });
            }),
            window,
            cx,
        )
    }
}

#[cfg(test)]
mod tests {
    use gpui_kit::{
        AnyWindowHandle, AppContext as _, Empty, TestAppContext, component::WindowExt as _, test::TestWindowExt as _,
    };

    use super::open;
    use crate::{screens::agents::testing::host, state::prefs::Prefs};

    /// A window showing the question (after a frame has drawn it).
    fn asked(cx: &mut TestAppContext) -> AnyWindowHandle {
        cx.update(|cx| {
            gpui_kit::init(cx);
            crate::theme::install(cx);
            cx.set_global(Prefs::default());
        });
        let window: AnyWindowHandle = host(cx, |_, cx| cx.new(|_| Empty)).into();
        cx.update_window(window, |_, window, cx| open(window, cx))
            .expect("the window is open");
        cx.update_window(window, |_, window, cx| window.draw(cx).clear(cx))
            .expect("the window is open");
        window
    }

    /// Presses a control of the question on screen.
    fn press(cx: &mut TestAppContext, window: AnyWindowHandle, id: &str) {
        let id = id.to_string();
        cx.update_window(window, move |_, window, cx| window.click(id, cx))
            .expect("the window is open");
    }

    fn dont_ask_saved(cx: &mut TestAppContext) -> bool {
        cx.update(|cx| Prefs::get(cx).dont_ask_quit)
    }

    #[gpui_kit::test]
    fn quit_without_the_tick_asks_again_next_time(cx: &mut TestAppContext) {
        let window = asked(cx);
        press(cx, window, "quit-now");
        assert!(!dont_ask_saved(cx), "a quit without Don't ask again keeps the question");
    }

    #[gpui_kit::test]
    fn a_repeated_quit_while_the_question_is_open_stacks_no_second_one(cx: &mut TestAppContext) {
        // Holding ⌘Q repeats the action: the second and third asks must not open more sheets.
        let window = asked(cx);
        cx.update_window(window, |_, window, cx| open(window, cx))
            .expect("the window is open");
        cx.update_window(window, |_, window, cx| open(window, cx))
            .expect("the window is open");
        cx.update_window(window, |_, window, cx| window.draw(cx).clear(cx))
            .expect("the window is open");
        press(cx, window, "quit-cancel");
        let still_open = cx
            .update_window(window, |_, window, cx| window.has_active_dialog(cx))
            .expect("the window is open");
        assert!(
            !still_open,
            "one question: Cancel closes it and no other is left under it"
        );
    }

    #[gpui_kit::test]
    fn after_cancel_the_question_opens_again(cx: &mut TestAppContext) {
        let window = asked(cx);
        press(cx, window, "quit-cancel");
        cx.update_window(window, |_, window, cx| window.draw(cx).clear(cx))
            .expect("the window is open");
        cx.update_window(window, |_, window, cx| open(window, cx))
            .expect("the window is open");
        let open_again = cx
            .update_window(window, |_, window, cx| window.has_active_dialog(cx))
            .expect("the window is open");
        assert!(open_again, "a closed question is not kept by the guard");
    }

    #[gpui_kit::test]
    fn quit_with_don_t_ask_again_ticked_saves_the_choice(cx: &mut TestAppContext) {
        let window = asked(cx);
        press(cx, window, "quit-dont-ask");
        press(cx, window, "quit-now");
        assert!(dont_ask_saved(cx), "Don't ask again is kept in the prefs");
    }
}
