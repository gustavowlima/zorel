// The page editor under a window (spec 022, row 8.8): typing, a shortcut that makes a heading, the toolbar's bold, the
// undo and redo keys, and the caret and the layout the canvas reads back from a drawn frame. Nothing reaches an engine:
// the editor is read directly, and the save payload's shape is checked in screens/memory/tests.rs.
use gpui_kit::{Entity, TestAppContext, VisualTestContext};

use super::{RichText, toolbar::Tool};

/// The window's editor, with the palette installed the way the app installs it.
fn open(cx: &mut TestAppContext) -> (Entity<RichText>, &mut VisualTestContext) {
    cx.update(|cx| {
        gpui_kit::init(cx);
        crate::theme::install(cx);
    });
    cx.add_window_view(RichText::new)
}

/// Gives the editor the keyboard and draws a frame, so the canvas registers its input handler and its layout.
fn focus_and_draw(editor: &Entity<RichText>, vcx: &mut VisualTestContext) {
    vcx.update(|window, cx| {
        let focus = editor.read(cx).focus.clone();
        focus.focus(window, cx);
    });
    vcx.update(|window, cx| window.draw(cx).clear(cx));
}

fn set_markdown(editor: &Entity<RichText>, vcx: &mut VisualTestContext, source: &str) {
    vcx.update(|_, cx| editor.update(cx, |editor, cx| editor.set_markdown(source, cx)));
}

fn markdown(editor: &Entity<RichText>, vcx: &mut VisualTestContext) -> String {
    vcx.update(|_, cx| editor.read(cx).markdown())
}

/// The platform's command key for the editor's shortcuts (⌘ on Mac, Ctrl elsewhere).
fn command(keys: &str) -> String {
    let modifier = if cfg!(target_os = "macos") { "cmd" } else { "ctrl" };
    format!("{modifier}-{keys}")
}

#[gpui_kit::test]
async fn typing_goes_into_the_focused_editor_at_the_caret(cx: &mut TestAppContext) {
    let (editor, vcx) = open(cx);
    set_markdown(&editor, vcx, "Hello\n");
    vcx.update(|_, cx| editor.update(cx, |editor, _| editor.editor.line_end(false)));
    focus_and_draw(&editor, vcx);
    vcx.simulate_input(" world");
    vcx.run_until_parked();
    assert_eq!(markdown(&editor, vcx), "Hello world\n");
}

#[gpui_kit::test]
async fn a_hash_and_a_space_make_a_heading_as_the_web_does(cx: &mut TestAppContext) {
    let (editor, vcx) = open(cx);
    focus_and_draw(&editor, vcx);
    vcx.simulate_input("## Plan");
    vcx.run_until_parked();
    assert_eq!(markdown(&editor, vcx), "## Plan\n");
    let heading = vcx.update(|_, cx| editor.read(cx).editor.active().heading);
    assert_eq!(heading, Some(2), "the caret is in the new heading");
}

#[gpui_kit::test]
async fn the_toolbars_bold_wraps_the_selection_and_shows_on(cx: &mut TestAppContext) {
    let (editor, vcx) = open(cx);
    set_markdown(&editor, vcx, "hello\n");
    vcx.update(|_, cx| editor.update(cx, |editor, _| editor.editor.select_all()));
    focus_and_draw(&editor, vcx);
    vcx.update(|window, cx| editor.update(cx, |editor, cx| editor.tool(Tool::Bold, window, cx)));
    vcx.run_until_parked();
    assert_eq!(markdown(&editor, vcx), "**hello**\n");
    let bold = vcx.update(|_, cx| editor.read(cx).editor.active().marks.bold);
    assert!(bold, "the bold button is on where the selection is");
}

#[gpui_kit::test]
async fn the_undo_and_redo_keys_step_through_the_typing(cx: &mut TestAppContext) {
    let (editor, vcx) = open(cx);
    focus_and_draw(&editor, vcx);
    vcx.simulate_input("abc");
    vcx.run_until_parked();
    assert_eq!(markdown(&editor, vcx), "abc\n");
    vcx.simulate_keystrokes(&command("z"));
    vcx.run_until_parked();
    assert_eq!(markdown(&editor, vcx), "", "undo takes the typed run back");
    let redo = if cfg!(target_os = "macos") {
        "cmd-shift-z"
    } else {
        "ctrl-y"
    };
    vcx.simulate_keystrokes(redo);
    vcx.run_until_parked();
    assert_eq!(markdown(&editor, vcx), "abc\n", "redo brings it back");
}

#[gpui_kit::test]
async fn enter_and_backspace_work_across_blocks(cx: &mut TestAppContext) {
    let (editor, vcx) = open(cx);
    focus_and_draw(&editor, vcx);
    vcx.simulate_input("first");
    vcx.simulate_keystrokes("enter");
    vcx.simulate_input("second");
    vcx.run_until_parked();
    assert_eq!(markdown(&editor, vcx), "first\n\nsecond\n");
    vcx.simulate_keystrokes("home");
    vcx.simulate_keystrokes("backspace");
    vcx.run_until_parked();
    assert_eq!(
        markdown(&editor, vcx),
        "firstsecond\n",
        "backspace at the start joins the block before"
    );
}

#[gpui_kit::test]
async fn a_drawn_frame_lays_out_every_text_leaf_and_places_the_caret(cx: &mut TestAppContext) {
    let (editor, vcx) = open(cx);
    set_markdown(&editor, vcx, "# Title\n\nBody text with **bold**.\n\n- one\n- two\n");
    focus_and_draw(&editor, vcx);
    let (leaves, laid_out, caret) = vcx.update(|_, cx| {
        let editor = editor.read(cx);
        (
            editor.drawing.leaves.len(),
            editor.layout.borrow().len(),
            editor.caret(),
        )
    });
    assert_eq!(leaves, 4, "a heading, a paragraph and two items");
    assert_eq!(laid_out, leaves, "the host reports a layout for every leaf");
    let (key, _) = caret.expect("the caret is in a leaf");
    let placed = vcx.update(|_, cx| editor.read(cx).layout.borrow().contains_key(&key));
    assert!(placed, "the caret's leaf was laid out, so the caret is drawn");
}

#[gpui_kit::test]
async fn the_editor_writes_back_the_markdown_it_read(cx: &mut TestAppContext) {
    let (editor, vcx) = open(cx);
    let source = "# Notes\n\n- a **bold** item\n- [a link](https://zorel.dev)\n\n| a | b |\n| - | - |\n| 1 | 2 |\n";
    set_markdown(&editor, vcx, source);
    assert_eq!(
        markdown(&editor, vcx),
        source,
        "a page that is only read is saved as it was written"
    );
}
