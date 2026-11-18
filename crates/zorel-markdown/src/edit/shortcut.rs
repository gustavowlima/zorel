// Markdown shortcuts, the ones the web's editor has (TipTap's StarterKit input rules): a space after "#" (up to six),
// "-", "+" or "*", "1.", ">" or a fence turns the paragraph into that block, and "---" (or "___ " and "*** ") makes a
// rule. The paragraph's text before the caret must be exactly the trigger, as the rules are anchored at its start.
// Inline marks: typing the closing "**", "__", "~~", "*", "_" or "`" of a span that opens after a space (or at the start)
// makes the text between them that mark, and removes the delimiters.
use super::Editor;
use super::leaf;
use super::tree::{block_at, block_at_mut, seq_mut};
use super::{Mark, Pos, Selection, set_mark};
use crate::model::{Block, Document, Item, List, Marks};

/// A block a trigger makes.
enum Trigger {
    Heading(u8),
    Bullets,
    Numbers(u64),
    Quote,
    Fence(String),
    Rule,
}

/// Applies the trigger the text before the caret completes after `typed` was typed at the caret. Returns whether a
/// block changed.
pub(super) fn block_trigger(doc: &mut Document, sel: &mut Selection, typed: &str) -> bool {
    if !sel.is_caret() {
        return false;
    }
    let pos = sel.head.clone();
    let Some(Block::Paragraph(runs)) = block_at(doc, &pos.path) else {
        return false;
    };
    let text = leaf::text_of(runs);
    if !text.is_char_boundary(pos.at) {
        return false;
    }
    let before = &text[..pos.at];
    let Some(trigger) = trigger_for(before, typed) else {
        return false;
    };
    let after = leaf::slice_runs(runs, pos.at, text.len());
    apply(doc, sel, &pos.path, trigger, after)
}

/// The trigger the text before the caret completes, if the last typed text is what completes it.
fn trigger_for(before: &str, typed: &str) -> Option<Trigger> {
    if typed == "-" && before == "---" {
        return Some(Trigger::Rule);
    }
    if typed != " " || !before.ends_with(' ') {
        return None;
    }
    if before == "___ " || before == "*** " {
        return Some(Trigger::Rule);
    }
    let body = &before[..before.len() - 1];
    if (1..=6).contains(&body.len()) && body.bytes().all(|b| b == b'#') {
        return Some(Trigger::Heading(body.len() as u8));
    }
    let indented = body.trim_start_matches([' ', '\t']);
    if indented == "-" || indented == "+" || indented == "*" {
        return Some(Trigger::Bullets);
    }
    if indented == ">" {
        return Some(Trigger::Quote);
    }
    if let Some(digits) = body.strip_suffix('.')
        && !digits.is_empty()
        && digits.bytes().all(|b| b.is_ascii_digit())
    {
        return digits.parse::<u64>().ok().map(Trigger::Numbers);
    }
    for fence in ["```", "~~~"] {
        if let Some(info) = body.strip_prefix(fence)
            && info.bytes().all(|b| b.is_ascii_lowercase())
        {
            return Some(Trigger::Fence(info.to_string()));
        }
    }
    None
}

/// Replaces the paragraph at `path` with what the trigger makes, keeping the text after the caret, and moves the
/// caret into it.
fn apply(
    doc: &mut Document,
    sel: &mut Selection,
    path: &[usize],
    trigger: Trigger,
    after: Vec<crate::model::Run>,
) -> bool {
    let Some((&index, holder)) = path.split_last() else {
        return false;
    };
    let Some(seq) = seq_mut(&mut doc.blocks, holder) else {
        return false;
    };
    if index >= seq.len() {
        return false;
    }
    let base = path.to_vec();
    let (blocks, caret) = match trigger {
        Trigger::Heading(level) => (vec![Block::Heading { level, runs: after }], base.clone()),
        Trigger::Bullets | Trigger::Numbers(_) => {
            let (ordered, start) = match trigger {
                Trigger::Numbers(start) => (true, start),
                _ => (false, 1),
            };
            let item = Item {
                task: None,
                blocks: vec![Block::Paragraph(after)],
            };
            let list = List {
                ordered,
                start,
                loose: false,
                items: vec![item],
            };
            let mut caret = base.clone();
            caret.extend([0, 0]);
            (vec![Block::List(list)], caret)
        }
        Trigger::Quote => {
            let mut caret = base.clone();
            caret.push(0);
            (vec![Block::Quote(vec![Block::Paragraph(after)])], caret)
        }
        Trigger::Fence(info) => (
            vec![Block::Code {
                info,
                text: leaf::text_of(&after),
            }],
            base.clone(),
        ),
        Trigger::Rule => {
            let mut next = holder.to_vec();
            next.push(index + 1);
            (vec![Block::Rule, Block::Paragraph(after)], next)
        }
    };
    seq.splice(index..=index, blocks);
    *sel = Selection::caret(Pos { path: caret, at: 0 });
    true
}

/// The inline delimiters and the mark each makes, longest first so that "**" wins over "*".
const INLINE: [(&str, Mark); 6] = [
    ("**", Mark::Bold),
    ("__", Mark::Bold),
    ("~~", Mark::Strike),
    ("*", Mark::Italic),
    ("_", Mark::Italic),
    ("`", Mark::Code),
];

/// Applies an inline mark when the text typed at the caret closes a span of it. Returns whether text changed.
pub(super) fn inline_trigger(editor: &mut Editor, typed: &str) -> bool {
    if !editor.sel.is_caret() || !typed.ends_with(['*', '_', '~', '`']) {
        return false;
    }
    let pos = editor.sel.head.clone();
    let doc = &mut editor.doc;
    let text = match block_at(doc, &pos.path) {
        Some(Block::Paragraph(runs) | Block::Heading { runs, .. }) => leaf::text_of(runs),
        _ => return false,
    };
    if !text.is_char_boundary(pos.at) {
        return false;
    }
    let before = &text[..pos.at];
    for (delimiter, mark) in INLINE {
        let Some(open) = span_opening(before, delimiter) else {
            continue;
        };
        let close = before.len() - delimiter.len();
        let content_end = close - delimiter.len();
        let Some(block) = block_at_mut(doc, &pos.path) else {
            return false;
        };
        leaf::delete_text(block, close, pos.at);
        leaf::delete_text(block, open, open + delimiter.len());
        match block {
            Block::Paragraph(runs) | Block::Heading { runs, .. } => {
                leaf::map_marks(runs, open, content_end, |marks| set_mark(marks, mark, true));
            }
            _ => {}
        }
        // The text after the closing marker is not the mark: the next typed text starts without it.
        let block = block_at(doc, &pos.path);
        let mut after = match block {
            Some(Block::Paragraph(runs) | Block::Heading { runs, .. }) => leaf::marks_at(runs, content_end),
            _ => Marks::default(),
        };
        set_mark(&mut after, mark, false);
        editor.pending = Some(after);
        editor.sel = Selection::caret(Pos {
            path: pos.path.clone(),
            at: content_end,
        });
        return true;
    }
    false
}

/// The offset of the opening `delimiter` of a span that `before` closes with a `delimiter` at its end, when the span's
/// text is not empty, does not start or end with a space, holds no `delimiter` character, and opens after a space or at
/// the start of the text.
fn span_opening(before: &str, delimiter: &str) -> Option<usize> {
    let body = before.strip_suffix(delimiter)?;
    let open = body.rfind(delimiter)?;
    let content = &body[open + delimiter.len()..];
    let marker = delimiter.chars().next()?;
    if content.is_empty()
        || content.starts_with(char::is_whitespace)
        || content.ends_with(char::is_whitespace)
        || content.contains(marker)
    {
        return None;
    }
    if open > 0 && !body[..open].ends_with(char::is_whitespace) {
        return None;
    }
    Some(open)
}
