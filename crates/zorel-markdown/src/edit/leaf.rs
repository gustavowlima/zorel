// Text inside one leaf: a paragraph or heading (its runs) or a code block (its text). Offsets are byte offsets into the
// leaf's text, and callers pass offsets on character boundaries.
use crate::model::{Block, Marks, Run, normalize};

/// The byte length of a leaf's text (0 for a block that holds no text).
pub fn len(block: &Block) -> usize {
    match block {
        Block::Paragraph(runs) | Block::Heading { runs, .. } => runs.iter().map(|run| run.text.len()).sum(),
        Block::Code { text, .. } => text.len(),
        _ => 0,
    }
}

/// The largest character boundary at or before `at`, so a stale offset cannot split a character.
pub fn boundary(text: &str, at: usize) -> usize {
    text.floor_char_boundary(at)
}

/// Splits runs at a byte offset into the runs before it and from it on. A run cut in two keeps its marks.
pub fn split_runs(runs: &[Run], at: usize) -> (Vec<Run>, Vec<Run>) {
    let (mut left, mut right) = (Vec::new(), Vec::new());
    let mut offset = 0;
    for run in runs {
        let end = offset + run.text.len();
        if end <= at {
            left.push(run.clone());
        } else if offset >= at {
            right.push(run.clone());
        } else {
            let cut = boundary(&run.text, at - offset);
            left.push(Run {
                text: run.text[..cut].to_string(),
                ..run.clone()
            });
            right.push(Run {
                text: run.text[cut..].to_string(),
                ..run.clone()
            });
        }
        offset = end;
    }
    normalize(&mut left);
    normalize(&mut right);
    (left, right)
}

/// The runs between two offsets, as their own runs.
pub fn slice_runs(runs: &[Run], from: usize, to: usize) -> Vec<Run> {
    let (head, _) = split_runs(runs, to);
    split_runs(&head, from).1
}

pub fn text_of(runs: &[Run]) -> String {
    runs.iter().map(|run| run.text.as_str()).collect()
}

/// The marks new text takes at `at`: those of the text before it (or after it, at the start). Links and code do not
/// carry on, as in a word processor.
pub fn marks_at(runs: &[Run], at: usize) -> Marks {
    let before = runs.iter().scan(0, |offset, run| {
        let start = *offset;
        *offset += run.text.len();
        Some((start, *offset, run))
    });
    let mut after = None;
    for (start, end, run) in before {
        if start < at && at <= end && !run.verbatim {
            return run.marks.carried();
        }
        if start == at && end > at && after.is_none() && !run.verbatim {
            after = Some(run.marks.carried());
        }
    }
    after.unwrap_or_default()
}

/// The marks the text around `at` has, as the toolbar shows them (links and code included): those of the text before
/// the caret, or of the text after it at the start of a block.
pub fn marks_for_display(runs: &[Run], at: usize) -> Marks {
    let mut offset = 0;
    let mut first = None;
    for run in runs {
        let (start, end) = (offset, offset + run.text.len());
        offset = end;
        if run.verbatim || run.text.is_empty() {
            continue;
        }
        if start < at && at <= end {
            return run.marks.clone();
        }
        if first.is_none() && start == 0 {
            first = Some(run.marks.clone());
        }
    }
    first.unwrap_or_default()
}

/// Inserts `text` with `marks` at `at`, joining the runs next to it when their marks match.
pub fn insert_text(block: &mut Block, at: usize, text: &str, marks: &Marks) {
    match block {
        Block::Paragraph(runs) | Block::Heading { runs, .. } => {
            let (mut left, right) = split_runs(runs, at);
            left.push(Run::new(text, marks.clone()));
            left.extend(right);
            normalize(&mut left);
            *runs = left;
        }
        Block::Code { text: code, .. } => {
            let at = boundary(code, at);
            code.insert_str(at, text);
        }
        _ => {}
    }
}

/// Inserts runs (keeping their marks and verbatim source) at `at`.
pub fn insert_runs(block: &mut Block, at: usize, new: &[Run]) {
    match block {
        Block::Paragraph(runs) | Block::Heading { runs, .. } => {
            let (mut left, right) = split_runs(runs, at);
            left.extend(new.iter().cloned());
            left.extend(right);
            normalize(&mut left);
            *runs = left;
        }
        Block::Code { text, .. } => {
            let at = boundary(text, at);
            text.insert_str(at, &text_of(new));
        }
        _ => {}
    }
}

/// Removes the text between two offsets.
pub fn delete_text(block: &mut Block, from: usize, to: usize) {
    match block {
        Block::Paragraph(runs) | Block::Heading { runs, .. } => {
            let (head, rest) = split_runs(runs, from);
            let (_, tail) = split_runs(&rest, to.saturating_sub(from));
            let mut kept = head;
            kept.extend(tail);
            normalize(&mut kept);
            *runs = kept;
        }
        Block::Code { text, .. } => {
            let (from, to) = (boundary(text, from), boundary(text, to));
            text.replace_range(from..to.max(from), "");
        }
        _ => {}
    }
}

/// Applies a change to the marks of the text between two offsets. Verbatim source keeps its marks.
pub fn map_marks(runs: &mut Vec<Run>, from: usize, to: usize, change: impl Fn(&mut Marks)) {
    let (head, rest) = split_runs(runs, from);
    let (mut middle, tail) = split_runs(&rest, to.saturating_sub(from));
    for run in middle.iter_mut().filter(|run| !run.verbatim) {
        change(&mut run.marks);
    }
    let mut all = head;
    all.append(&mut middle);
    all.extend(tail);
    normalize(&mut all);
    *runs = all;
}

/// Whether every character between two offsets has the mark `has` tests (true for an empty range).
pub fn all_marked(runs: &[Run], from: usize, to: usize, has: impl Fn(&Marks) -> bool) -> bool {
    let slice = slice_runs(runs, from, to);
    slice.iter().filter(|run| !run.verbatim).all(|run| has(&run.marks))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splitting_keeps_the_marks_of_both_halves() {
        let bold = Marks {
            bold: true,
            ..Marks::default()
        };
        let runs = vec![Run::new("ab", bold.clone()), Run::plain("cd")];
        let (left, right) = split_runs(&runs, 1);
        assert_eq!(left, vec![Run::new("a", bold.clone())]);
        assert_eq!(right, vec![Run::new("b", bold), Run::plain("cd")]);
    }

    #[test]
    fn typed_text_takes_the_marks_before_it() {
        let bold = Marks {
            bold: true,
            ..Marks::default()
        };
        let mut block = Block::Paragraph(vec![Run::new("ab", bold.clone())]);
        insert_text(&mut block, 2, "c", &bold);
        assert_eq!(block, Block::Paragraph(vec![Run::new("abc", bold)]));
    }
}
