// The page editor's rules (spec 022, row 8.8), checked through the same calls the native view makes: typing, Enter,
// Backspace and Delete at block edges, the Markdown shortcuts, the toolbar's marks and blocks, copy and paste, undo and
// redo. Each test states the Markdown the page reads as afterwards.
use zorel_markdown::edit::{Editor, Mark, Pos};

/// A position at byte `at` of the block at `path`.
fn at(path: &[usize], at: usize) -> Pos {
    Pos {
        path: path.to_vec(),
        at,
    }
}

fn type_all(editor: &mut Editor, text: &str) {
    for ch in text.chars() {
        editor.type_text(&ch.to_string());
    }
}

#[test]
fn typing_adds_text_at_the_caret() {
    let mut editor = Editor::from_markdown("Hello\n");
    editor.line_end(false);
    editor.type_text(" world");
    assert_eq!(editor.markdown(), "Hello world\n");
}

#[test]
fn a_hash_and_a_space_make_a_heading() {
    let mut editor = Editor::new(Default::default());
    type_all(&mut editor, "## Plan");
    assert_eq!(editor.markdown(), "## Plan\n");
}

#[test]
fn the_heading_trigger_needs_a_space_after_one_to_six_hashes() {
    let mut editor = Editor::new(Default::default());
    type_all(&mut editor, "#######");
    assert_eq!(
        editor.markdown(),
        "#######\n",
        "seven hashes are not a heading, so nothing is escaped"
    );
    let mut editor = Editor::new(Default::default());
    type_all(&mut editor, "#hashtag");
    assert_eq!(
        editor.markdown(),
        "#hashtag\n",
        "a hash that is not a marker stays as it is"
    );
}

#[test]
fn a_dash_and_a_space_make_a_bulleted_list() {
    let mut editor = Editor::new(Default::default());
    type_all(&mut editor, "- one");
    editor.enter();
    type_all(&mut editor, "two");
    assert_eq!(editor.markdown(), "- one\n- two\n");
}

#[test]
fn a_number_and_a_dot_make_a_numbered_list_from_that_number() {
    let mut editor = Editor::new(Default::default());
    type_all(&mut editor, "3. three");
    assert_eq!(editor.markdown(), "3. three\n");
}

#[test]
fn a_greater_than_and_a_space_make_a_quote() {
    let mut editor = Editor::new(Default::default());
    type_all(&mut editor, "> quoted");
    assert_eq!(editor.markdown(), "> quoted\n");
}

#[test]
fn a_fence_with_a_language_makes_a_code_block() {
    let mut editor = Editor::new(Default::default());
    type_all(&mut editor, "```rust ");
    type_all(&mut editor, "let x = 1;");
    assert_eq!(editor.markdown(), "```rust\nlet x = 1;\n```\n");
}

#[test]
fn three_dashes_make_a_rule_and_a_paragraph_after_it() {
    let mut editor = Editor::from_markdown("Before\n");
    editor.line_end(false);
    editor.enter();
    type_all(&mut editor, "---");
    type_all(&mut editor, "after");
    assert_eq!(editor.markdown(), "Before\n\n---\n\nafter\n");
}

#[test]
fn enter_at_the_end_starts_a_new_paragraph() {
    let mut editor = Editor::from_markdown("a\n");
    editor.line_end(false);
    editor.enter();
    type_all(&mut editor, "b");
    assert_eq!(editor.markdown(), "a\n\nb\n");
}

#[test]
fn enter_in_a_list_item_starts_the_next_item() {
    let mut editor = Editor::from_markdown("- a\n");
    editor.line_end(false);
    editor.enter();
    type_all(&mut editor, "b");
    assert_eq!(editor.markdown(), "- a\n- b\n");
}

#[test]
fn enter_on_an_empty_item_leaves_the_list() {
    let mut editor = Editor::from_markdown("- a\n");
    editor.line_end(false);
    editor.enter();
    editor.enter();
    type_all(&mut editor, "x");
    assert_eq!(editor.markdown(), "- a\n\nx\n");
}

#[test]
fn enter_on_an_empty_quote_line_leaves_the_quote() {
    let mut editor = Editor::from_markdown("> a\n");
    editor.line_end(false);
    editor.enter();
    editor.enter();
    type_all(&mut editor, "after");
    assert_eq!(editor.markdown(), "> a\n\nafter\n");
}

#[test]
fn enter_twice_at_the_end_of_a_code_block_leaves_it() {
    let mut editor = Editor::from_markdown("```\nx\n```\n");
    editor.line_end(false);
    editor.enter();
    editor.enter();
    type_all(&mut editor, "y");
    assert_eq!(editor.markdown(), "```\nx\n```\n\ny\n");
}

#[test]
fn enter_in_the_middle_of_a_paragraph_splits_it() {
    let mut editor = Editor::from_markdown("abcd\n");
    editor.move_to(at(&[0], 2), false);
    editor.enter();
    assert_eq!(editor.markdown(), "ab\n\ncd\n");
}

#[test]
fn enter_on_an_empty_heading_makes_a_paragraph() {
    let mut editor = Editor::from_markdown("# \n");
    editor.enter();
    type_all(&mut editor, "text");
    assert_eq!(editor.markdown(), "text\n");
}

#[test]
fn backspace_at_the_start_of_a_paragraph_joins_the_one_before() {
    let mut editor = Editor::from_markdown("a\n\nb\n");
    editor.move_to(at(&[1], 0), false);
    editor.backspace();
    assert_eq!(editor.markdown(), "ab\n");
    assert_eq!(editor.selection().head, at(&[0], 1));
}

#[test]
fn backspace_at_the_start_of_a_heading_makes_a_paragraph() {
    let mut editor = Editor::from_markdown("# Title\n");
    editor.move_to(at(&[0], 0), false);
    editor.backspace();
    assert_eq!(editor.markdown(), "Title\n");
}

#[test]
fn backspace_removes_one_grapheme_cluster() {
    let mut editor = Editor::from_markdown("a\u{1F468}\u{200D}\u{1F469}\n");
    editor.line_end(false);
    editor.backspace();
    assert_eq!(editor.markdown(), "a\n");
}

#[test]
fn delete_joins_the_block_after_at_the_end() {
    let mut editor = Editor::from_markdown("a\n\nb\n");
    editor.line_end(false);
    editor.delete_forward();
    assert_eq!(editor.markdown(), "ab\n");
}

#[test]
fn a_selection_across_blocks_is_removed_and_its_ends_join() {
    let mut editor = Editor::from_markdown("abc\n\ndef\n\nghi\n");
    // "bc", the blank line, "def", the blank line and "g" go; "a" and "hi" join.
    editor.select(at(&[0], 1), at(&[2], 1));
    editor.backspace();
    assert_eq!(editor.markdown(), "ahi\n");
    assert_eq!(editor.selection().head, at(&[0], 1));
}

#[test]
fn bold_on_a_selection_wraps_it_and_toggles_back() {
    let mut editor = Editor::from_markdown("hello\n");
    editor.select(at(&[0], 0), at(&[0], 5));
    editor.toggle_mark(Mark::Bold);
    assert_eq!(editor.markdown(), "**hello**\n");
    editor.toggle_mark(Mark::Bold);
    assert_eq!(editor.markdown(), "hello\n");
}

#[test]
fn bold_at_a_caret_applies_to_the_next_typed_text() {
    let mut editor = Editor::new(Default::default());
    editor.toggle_mark(Mark::Bold);
    type_all(&mut editor, "x");
    assert_eq!(editor.markdown(), "**x**\n");
}

#[test]
fn typing_at_the_end_of_bold_text_continues_the_bold_as_the_web_does() {
    let mut editor = Editor::from_markdown("**hi**\n");
    editor.line_end(false);
    editor.type_text("!");
    assert_eq!(editor.markdown(), "**hi!**\n");
}

#[test]
fn italic_and_strike_and_code_toggle_on_a_selection() {
    let mut editor = Editor::from_markdown("abc\n");
    editor.select(at(&[0], 0), at(&[0], 3));
    editor.toggle_mark(Mark::Italic);
    editor.toggle_mark(Mark::Strike);
    editor.toggle_mark(Mark::Code);
    assert_eq!(editor.markdown(), "~~*`abc`*~~\n");
}

#[test]
fn a_link_on_a_selection_is_written_as_a_link() {
    let mut editor = Editor::from_markdown("see docs\n");
    editor.select(at(&[0], 4), at(&[0], 8));
    editor.set_link(Some("https://zorel.dev"));
    assert_eq!(editor.markdown(), "see [docs](https://zorel.dev)\n");
    editor.set_link(None);
    assert_eq!(editor.markdown(), "see docs\n");
}

#[test]
fn heading_and_quote_and_list_toggles_change_the_block() {
    let mut editor = Editor::from_markdown("a\n");
    editor.set_heading(2);
    assert_eq!(editor.markdown(), "## a\n");
    editor.set_heading(2);
    assert_eq!(editor.markdown(), "a\n");
    editor.toggle_quote();
    assert_eq!(editor.markdown(), "> a\n");
    editor.toggle_quote();
    editor.toggle_list(true);
    assert_eq!(editor.markdown(), "1. a\n");
    editor.toggle_list(true);
    assert_eq!(editor.markdown(), "a\n");
}

#[test]
fn a_range_of_paragraphs_becomes_one_list_and_one_code_block() {
    let mut editor = Editor::from_markdown("a\n\nb\n");
    editor.select(at(&[0], 0), at(&[1], 1));
    editor.toggle_list(false);
    assert_eq!(editor.markdown(), "- a\n- b\n");

    let mut editor = Editor::from_markdown("a\n\nb\n");
    editor.select(at(&[0], 0), at(&[1], 1));
    editor.toggle_code_block();
    assert_eq!(editor.markdown(), "```\na\nb\n```\n");
}

#[test]
fn copy_keeps_the_marks_of_the_selection() {
    let mut editor = Editor::from_markdown("one **two** three\n");
    editor.select(at(&[0], 4), at(&[0], 7));
    assert_eq!(editor.copy_markdown().as_deref(), Some("**two**\n"));
    assert_eq!(editor.markdown(), "one **two** three\n", "copy leaves the text alone");
}

#[test]
fn cut_removes_the_selection_and_returns_it() {
    let mut editor = Editor::from_markdown("abc\n");
    editor.select(at(&[0], 1), at(&[0], 2));
    assert_eq!(editor.cut_markdown().as_deref(), Some("b\n"));
    assert_eq!(editor.markdown(), "ac\n");
}

#[test]
fn pasted_markdown_with_marks_goes_in_as_runs() {
    let mut editor = Editor::from_markdown("x\n");
    editor.line_end(false);
    editor.paste_markdown("**y**");
    assert_eq!(editor.markdown(), "x**y**\n");
}

#[test]
fn pasted_blocks_go_in_after_the_caret_text() {
    let mut editor = Editor::from_markdown("a\n");
    editor.line_end(false);
    editor.paste_markdown("- one\n- two\n");
    assert_eq!(editor.markdown(), "a\n\n- one\n- two\n");
}

#[test]
fn pasted_plain_text_keeps_its_markdown_characters() {
    let mut editor = Editor::new(Default::default());
    editor.paste_plain("*not bold*\nsecond");
    assert_eq!(editor.markdown(), "\\*not bold\\*\n\nsecond\n");
}

#[test]
fn typing_one_word_is_one_undo_step() {
    let mut editor = Editor::from_markdown("a\n");
    editor.line_end(false);
    type_all(&mut editor, "bcd");
    assert!(editor.undo());
    assert_eq!(editor.markdown(), "a\n");
    assert!(editor.redo());
    assert_eq!(editor.markdown(), "abcd\n");
}

#[test]
fn undo_goes_back_past_a_structural_change() {
    // A structural change is one undo step; typing, which coalesces, is another.
    let mut editor = Editor::from_markdown("a\n");
    editor.line_end(false);
    editor.enter();
    type_all(&mut editor, "b");
    editor.undo();
    editor.undo();
    assert_eq!(editor.markdown(), "a\n");
    assert!(!editor.can_undo());
}

#[test]
fn a_new_change_clears_redo() {
    let mut editor = Editor::from_markdown("a\n");
    editor.line_end(false);
    type_all(&mut editor, "b");
    editor.undo();
    type_all(&mut editor, "c");
    assert!(!editor.can_redo());
    assert_eq!(editor.markdown(), "ac\n");
}

#[test]
fn the_toolbar_reads_the_block_and_marks_at_the_caret() {
    let mut editor = Editor::from_markdown("## **Title** here\n\n- item\n");
    editor.move_to(at(&[0], 2), false);
    let active = editor.active();
    assert_eq!(active.heading, Some(2));
    assert!(active.marks.bold);
    editor.move_to(at(&[1, 0, 0], 1), false);
    let active = editor.active();
    assert!(active.bullets && !active.numbers && active.heading.is_none());
}

#[test]
fn the_caret_steps_over_blocks_and_stays_on_valid_positions() {
    let mut editor = Editor::from_markdown("ab\n\ncd\n");
    editor.move_to(at(&[0], 2), false);
    editor.right(false);
    assert_eq!(editor.selection().head, at(&[1], 0));
    editor.left(false);
    assert_eq!(editor.selection().head, at(&[0], 2));
    assert!(
        !editor.move_to(at(&[0], 9), false),
        "an offset past the text is refused"
    );
}

#[test]
fn an_empty_document_always_has_a_caret() {
    let editor = Editor::from_markdown("");
    assert!(editor.is_valid(&editor.selection().head.clone()));
    assert_eq!(editor.markdown(), "");
}

#[test]
fn a_rule_and_a_table_are_kept_when_text_is_typed_around_them() {
    let mut editor = Editor::from_markdown("a\n\n| x | y |\n| - | - |\n| 1 | 2 |\n\nb\n");
    editor.move_to(at(&[2], 1), false);
    editor.type_text("!");
    assert_eq!(editor.markdown(), "a\n\n| x | y |\n| - | - |\n| 1 | 2 |\n\nb!\n");
}

#[test]
fn typing_a_closing_marker_makes_the_span_it_closes_a_mark() {
    let mut editor = Editor::new(Default::default());
    type_all(&mut editor, "**bold** and *it* and ~~gone~~ and `code`");
    assert_eq!(editor.markdown(), "**bold** and *it* and ~~gone~~ and `code`\n");
    assert_eq!(editor.document().plain_text(), "bold and it and gone and code");
}

#[test]
fn the_inline_rule_needs_a_space_or_the_start_before_the_opening_marker() {
    let mut editor = Editor::new(Default::default());
    type_all(&mut editor, "2*3*4");
    assert_eq!(editor.markdown(), "2\\*3\\*4\n", "a star inside a word is text");
    let mut editor = Editor::new(Default::default());
    type_all(&mut editor, "a * b *");
    assert_eq!(
        editor.markdown(),
        "a \\* b \\*\n",
        "spaces inside the span keep it text"
    );
}

#[test]
fn a_plain_paste_at_the_start_of_a_document_leaves_the_caret_before_the_text_after_it() {
    for mark in [Mark::Bold, Mark::Italic, Mark::Strike, Mark::Code] {
        let mut editor = Editor::from_markdown("Start here\n\n- one\n\n> note\n");
        editor.toggle_mark(mark);
        editor.paste_plain("plain line\nanother");
        assert_eq!(
            editor.markdown(),
            "plain line\n\nanother\n\nStart here\n\n- one\n\n> note\n",
            "{mark:?}"
        );
        assert!(
            editor.is_valid(&editor.selection().head.clone()),
            "{mark:?}: {:?}",
            editor.selection()
        );
        // The caret sits before the text that followed the caret ("Start here"), after the pasted lines.
        assert_eq!(editor.selection().head, at(&[2], 0), "{mark:?}");
    }
}
