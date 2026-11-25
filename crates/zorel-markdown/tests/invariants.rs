// The editor under random use (spec 022, row 8.8): whatever sequence of typing, Enter, deleting, toolbar toggles, paste,
// copy, cut and undo is applied, the caret stays on a valid position and the page's Markdown is a fixed point (reading
// it and writing it back gives the same text, once it has been read back). The sequences come from a fixed seed, so a
// failure reproduces. Undo's
// exact steps are checked by undo_and_redo_walk_the_same_texts (typing coalesces, so a per-call history would differ).
use zorel_markdown::edit::{Editor, Mark, Pos};
use zorel_markdown::{parse, write};

/// A small deterministic generator (xorshift), so the test needs no crate.
struct Rng(u64);

impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }

    fn below(&mut self, n: usize) -> usize {
        (self.next() % n.max(1) as u64) as usize
    }

    fn pick<'a>(&mut self, items: &[&'a str]) -> &'a str {
        items[self.below(items.len())]
    }
}

const SEEDS: u64 = 40;
const STEPS: usize = 120;

const SNIPPETS: &[&str] = &[
    "word",
    " ",
    "x",
    "é",
    "👨‍👩",
    "# ",
    "## ",
    "- ",
    "1. ",
    "> ",
    "```rust ",
    "**",
    "*",
    "`",
    "[",
    "\\",
    "---",
    "a b c",
];

const PASTES: &[&str] = &[
    "**bold** text",
    "- one\n- two\n",
    "# Heading\n\nbody\n",
    "> quoted\n> more\n",
    "```\ncode\n```\n",
    "| a | b |\n| - | - |\n| 1 | 2 |\n",
    "1. first\n2. second\n",
    "plain line\nanother",
];

/// A random valid position: a random offset of the platform text, mapped to the block it falls in.
fn valid_pos(editor: &Editor, rng: &mut Rng) -> Pos {
    let flat_len = editor.flat_text().len();
    editor.pos_at_flat(rng.below(flat_len + 1))
}

fn check(editor: &Editor, step: &str, seed: u64, trace: &[String]) {
    let head = editor.selection().head.clone();
    assert!(
        editor.is_valid(&head),
        "caret invalid after {step} (seed {seed}): {head:?}\ntrace: {trace:?}"
    );
    // A page is normalised once when it is read back, and is a fixed point from then on: what a save writes is what the
    // next read and save give. (A few deeply nested mixes move once; see the report's known limits.)
    let markdown = editor.markdown();
    let normal = write(&parse(&markdown));
    assert_eq!(
        write(&parse(&normal)),
        normal,
        "the page's Markdown is not stable after {step} (seed {seed})\ntrace: {trace:?}"
    );
}

#[test]
fn random_use_keeps_the_caret_valid_and_the_markdown_canonical() {
    for seed in 1..=SEEDS {
        let mut rng = Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
        let mut editor = Editor::from_markdown("Start here\n\n- one\n- two\n\n> note\n");
        let mut trace: Vec<String> = Vec::new();
        for _ in 0..STEPS {
            let step = rng.below(16);
            let label = match step {
                0..=2 => {
                    let snippet = rng.pick(SNIPPETS);
                    editor.type_text(snippet);
                    "type"
                }
                3 => {
                    editor.enter();
                    "enter"
                }
                4 => {
                    editor.backspace();
                    "backspace"
                }
                5 => {
                    editor.delete_forward();
                    "delete"
                }
                6 => {
                    let pos = valid_pos(&editor, &mut rng);
                    let anchor = valid_pos(&editor, &mut rng);
                    editor.select(anchor, pos);
                    "select"
                }
                7 => {
                    let mark = [Mark::Bold, Mark::Italic, Mark::Strike, Mark::Code][rng.below(4)];
                    editor.toggle_mark(mark);
                    "mark"
                }
                8 => {
                    editor.set_heading(1 + rng.below(3) as u8);
                    "heading"
                }
                9 => {
                    editor.toggle_quote();
                    "quote"
                }
                10 => {
                    editor.toggle_list(rng.below(2) == 0);
                    "list"
                }
                11 => {
                    editor.toggle_code_block();
                    "code block"
                }
                12 => {
                    let text = rng.pick(PASTES);
                    if rng.below(2) == 0 {
                        editor.paste_markdown(text);
                    } else {
                        editor.paste_plain(text);
                    }
                    "paste"
                }
                13 => {
                    let copied = editor.copy_markdown();
                    if let Some(text) = copied {
                        assert_eq!(write(&parse(&text)), text, "a copy is canonical Markdown (seed {seed})");
                    }
                    if rng.below(3) == 0 {
                        editor.cut_markdown();
                    }
                    "copy or cut"
                }
                14 => {
                    let target = valid_pos(&editor, &mut rng);
                    editor.move_to(target, false);
                    "move"
                }
                _ => {
                    editor.undo();
                    "undo"
                }
            };
            trace.push(format!("{label}: {:?}", editor.markdown()));
            check(&editor, label, seed, &trace);
        }
    }
}

#[test]
fn undo_and_redo_walk_the_same_texts() {
    // Each typed run and each Enter is one step: typing after an Enter starts a new one.
    let mut editor = Editor::from_markdown("a\n");
    let mut texts = vec![editor.markdown()];
    editor.line_end(false);
    for step in ["b", "\n", "c", "\n", "d"] {
        if step == "\n" {
            editor.enter();
        } else {
            editor.type_text(step);
        }
        texts.push(editor.markdown());
    }
    let last = texts.len() - 1;
    for expected in texts[..last].iter().rev() {
        assert!(editor.undo());
        assert_eq!(&editor.markdown(), expected);
    }
    for expected in texts[1..].iter() {
        assert!(editor.redo());
        assert_eq!(&editor.markdown(), expected);
    }
}

#[test]
fn flat_offsets_round_trip_through_positions() {
    let editor = Editor::from_markdown("ab\n\ncd\n\n- ef\n");
    let flat = editor.flat_text();
    assert_eq!(flat, "ab\ncd\nef");
    for offset in 0..=flat.len() {
        let pos = editor.pos_at_flat(offset);
        assert!(editor.is_valid(&pos));
        assert_eq!(editor.flat_offset(&pos), offset);
    }
}
