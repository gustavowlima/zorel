// Right-click on a text area (parity 9.3): Cut, Copy, Paste and Select all, the menu the kit's own Input offers (the
// native menu on macOS and Windows, drawn on Linux). gpui-base's Textarea (the composer, the skill editor, the memory
// facts) has no menu of its own: it calls the handler the app set, so `init` gives every Textarea one as it is made.
// The words are the app's own (desktop.menu.*, the Edit menu's). A test build records what would show (`Shown`) and
// never opens a menu.
use std::rc::Rc;

#[cfg(not(test))]
use gpui_kit::base::input as base_input;
use gpui_kit::{
    base::input::{InputContextMenuCapabilities, NativeMenu as InputMenu, TextareaState},
    *,
};
#[cfg(not(test))]
use rust_i18n::t;

/// What a text area's menu offers.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Command {
    Cut,
    Copy,
    Paste,
    SelectAll,
}

/// One line of the menu: a command, offered or greyed out, or a separator.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Line {
    Command(Command, bool),
    Separator,
}

/// The lines for a field in this state, by the kit's rules: Cut takes a selection out of an editable field, Copy copies
/// a selection (a masked field keeps its value out of the clipboard), Paste needs an editable field, and Select all a
/// field that is not disabled.
pub fn lines(state: InputContextMenuCapabilities) -> Vec<Line> {
    let editable = state.is_editable();
    vec![
        Line::Command(Command::Cut, editable && state.is_copyable()),
        Line::Command(Command::Copy, state.is_copyable()),
        Line::Command(Command::Paste, editable),
        Line::Separator,
        Line::Command(Command::SelectAll, !state.is_disabled()),
    ]
}

#[cfg(not(test))]
impl Command {
    /// The app's words for the command (the Edit menu's).
    fn label(self) -> String {
        match self {
            Command::Cut => t!("desktop.menu.cut").into_owned(),
            Command::Copy => t!("desktop.menu.copy").into_owned(),
            Command::Paste => t!("desktop.menu.paste").into_owned(),
            Command::SelectAll => t!("desktop.menu.selectAll").into_owned(),
        }
    }

    /// The action the text area runs: it reads and writes its own selection.
    fn action(self) -> Box<dyn Action> {
        match self {
            Command::Cut => Box::new(base_input::Cut),
            Command::Copy => Box::new(base_input::Copy),
            Command::Paste => Box::new(base_input::Paste),
            Command::SelectAll => Box::new(base_input::SelectAll),
        }
    }
}

/// The handler gpui-base calls on a right-click: what the input can offer, and where (it has no menu of its own).
type MenuHandler = Rc<dyn Fn(InputMenu, InputContextMenuCapabilities, Point<Pixels>, &mut Window, &mut App)>;

/// What the menus of the tests were asked to show, in order (a test sets it; the app never does).
#[cfg(test)]
#[derive(Clone, Default)]
pub struct Shown(pub Rc<std::cell::RefCell<Vec<Vec<Line>>>>);

#[cfg(test)]
impl Global for Shown {}

/// Shows `lines` at `position` as the kit's menu does. A test build only records them.
fn present(lines: Vec<Line>, position: Point<Pixels>, window: &mut Window, cx: &mut App) {
    #[cfg(test)]
    {
        let _ = (position, window);
        if let Some(shown) = cx.try_global::<Shown>() {
            shown.0.borrow_mut().push(lines);
        }
    }
    #[cfg(not(test))]
    {
        use gpui_kit::component::native_menu::NativeMenu;
        let menu = lines.into_iter().fold(NativeMenu::new(), |menu, line| match line {
            Line::Command(command, enabled) => menu.menu_with_disabled(command.label(), !enabled, command.action()),
            Line::Separator => menu.separator(),
        });
        menu.show(position, window, cx);
    }
}

/// Gives every Textarea the app's menu as it is made (gpui-base asks the app for one; it has none of its own). Called
/// once, before a window opens.
pub fn init(cx: &mut App) {
    cx.observe_new::<TextareaState>(|state, _, _| {
        let menu: MenuHandler =
            Rc::new(|_, capabilities, position, window, cx| present(lines(capabilities), position, window, cx));
        state.on_context_menu(menu);
    })
    .detach();
}

#[cfg(test)]
mod tests {
    use std::{cell::RefCell, rc::Rc};

    use gpui_kit::{
        AppContext as _, Entity, Render, TestAppContext, TestSupportExt as _, Window, WindowHandle,
        base::Root,
        base::input::{InputContextMenuCapabilities, Textarea, TextareaState},
        div,
        prelude::*,
        test::TestWindowExt as _,
    };

    use super::{Command, Line, Shown, init, lines};
    use crate::screens::agents::testing::{frame, host};

    #[test]
    fn an_editable_field_with_a_selection_offers_all_four_commands() {
        assert_eq!(
            lines(InputContextMenuCapabilities::new().selection(true)),
            vec![
                Line::Command(Command::Cut, true),
                Line::Command(Command::Copy, true),
                Line::Command(Command::Paste, true),
                Line::Separator,
                Line::Command(Command::SelectAll, true),
            ]
        );
    }

    #[test]
    fn a_read_only_field_copies_and_selects_but_does_not_cut_or_paste() {
        let lines = lines(InputContextMenuCapabilities::new().readonly(true).selection(true));
        assert_eq!(lines[0], Line::Command(Command::Cut, false));
        assert_eq!(lines[1], Line::Command(Command::Copy, true));
        assert_eq!(lines[2], Line::Command(Command::Paste, false));
        assert_eq!(lines[4], Line::Command(Command::SelectAll, true));
    }

    #[test]
    fn a_masked_field_keeps_its_value_out_of_the_clipboard_but_still_takes_text() {
        let lines = lines(InputContextMenuCapabilities::new().masked(true).selection(true));
        assert_eq!(lines[0], Line::Command(Command::Cut, false));
        assert_eq!(lines[1], Line::Command(Command::Copy, false));
        assert_eq!(lines[2], Line::Command(Command::Paste, true));
    }

    #[test]
    fn a_disabled_field_takes_no_text_and_selects_nothing() {
        let lines = lines(InputContextMenuCapabilities::new().disabled(true).selection(true));
        assert_eq!(lines[0], Line::Command(Command::Cut, false));
        assert_eq!(lines[2], Line::Command(Command::Paste, false));
        assert_eq!(lines[4], Line::Command(Command::SelectAll, false));
    }

    /// A field whose text area is the only thing drawn: the target of the right-click.
    struct Field(Entity<TextareaState>);

    impl Render for Field {
        fn render(&mut self, _: &mut Window, _: &mut gpui_kit::Context<Self>) -> impl IntoElement {
            div().id("field").test_support().child(Textarea::new(&self.0))
        }
    }

    /// A window with one text area, its menu installed by `init` as the app does, and the area's state.
    fn field(cx: &mut TestAppContext) -> (WindowHandle<Root>, Entity<TextareaState>) {
        cx.update(|cx| {
            init(cx);
            cx.set_global(Shown::default());
        });
        let slot: Rc<RefCell<Option<Entity<TextareaState>>>> = Rc::default();
        let keep = slot.clone();
        let window = host(cx, move |window, cx| {
            let state = cx.new(|cx| TextareaState::new(window, cx));
            *keep.borrow_mut() = Some(state.clone());
            cx.new(|_| Field(state))
        });
        let state = slot.borrow().clone().expect("the text area is made");
        (window, state)
    }

    /// The menus the test window was asked to show, in order.
    fn shown(cx: &mut TestAppContext) -> Vec<Vec<Line>> {
        cx.update(|cx| cx.global::<Shown>().0.borrow().clone())
    }

    #[gpui_kit::test]
    async fn a_right_click_on_a_text_area_offers_the_edit_commands_it_can_take(cx: &mut TestAppContext) {
        let (window, _) = field(cx);
        cx.update_window(window.into(), |_, window, cx| window.right_click("field", cx))
            .expect("the window is open");
        frame(cx, window);
        // An empty editable field: nothing to cut or copy, paste and select all are offered.
        assert_eq!(shown(cx), vec![lines(InputContextMenuCapabilities::new())]);
        assert_eq!(shown(cx)[0][0], Line::Command(Command::Cut, false));
        assert_eq!(shown(cx)[0][2], Line::Command(Command::Paste, true));
    }

    #[gpui_kit::test]
    async fn a_selection_in_the_text_area_is_what_the_menu_offers_cut_and_copy_for(cx: &mut TestAppContext) {
        let (window, state) = field(cx);
        // Select all is the platform's key (⌘A on macOS; on macOS Ctrl+A moves to the line's start).
        let select_all = if cfg!(target_os = "macos") { "cmd-a" } else { "ctrl-a" };
        cx.update_window(window.into(), move |_, window, cx| {
            window.click("field", cx);
            window.input("abc", cx);
            window.press(select_all, cx);
        })
        .expect("the window is open");
        frame(cx, window);
        // The menu reads the area's own capabilities (`InputBaseState::context_menu_capabilities`), so the selection
        // it reports is the one the menu offers Cut and Copy for.
        let capabilities = cx.update(|cx| state.read(cx).context_menu_capabilities());
        assert!(capabilities.has_selection(), "Select all selected the typed text");
        let menu = lines(capabilities);
        assert_eq!(menu[0], Line::Command(Command::Cut, true));
        assert_eq!(menu[1], Line::Command(Command::Copy, true));
    }
}
