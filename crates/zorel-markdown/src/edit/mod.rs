// The page editor's rules, with no window: where the caret is, what typing, Enter, Backspace and the toolbar do to the
// document, the Markdown shortcuts, copy and paste, undo and redo. The native view turns keys, clicks and platform
// text input into these calls, and draws the document they leave behind.
//
// Positions are paths into the document (see tree.rs) plus a byte offset into the leaf's text. Every change that
// the user can undo is one call here; typing one word is one undo step.
mod leaf;
mod shortcut;
mod structure;
mod tree;

use std::ops::Range;

pub use tree::{Path, block_at, block_at_mut, leaves, prune, seq_mut};

use crate::model::{Block, Document, Marks, Run};
use crate::{parse, write};

/// How many undo steps are kept.
const HISTORY: usize = 200;

/// A place in the text: a leaf and a byte offset into that leaf's text (its runs' text, or a code block's text).
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Pos {
    pub path: Path,
    pub at: usize,
}

/// The selected text, from `anchor` to `head`. Equal ends are a caret.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Selection {
    pub anchor: Pos,
    pub head: Pos,
}

impl Selection {
    pub fn caret(pos: Pos) -> Self {
        Self {
            anchor: pos.clone(),
            head: pos,
        }
    }

    pub fn is_caret(&self) -> bool {
        self.anchor == self.head
    }

    /// The ends in reading order.
    pub fn ordered(&self) -> (&Pos, &Pos) {
        if self.anchor <= self.head {
            (&self.anchor, &self.head)
        } else {
            (&self.head, &self.anchor)
        }
    }
}

/// An inline mark the toolbar toggles.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mark {
    Bold,
    Italic,
    Strike,
    Code,
}

/// What the toolbar shows for the caret: the heading level, whether it is in a quote or a list (and which kind), a code
/// block, and the marks the next text would have.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Active {
    pub heading: Option<u8>,
    pub quote: bool,
    pub bullets: bool,
    pub numbers: bool,
    pub code_block: bool,
    pub marks: Marks,
}

#[derive(Clone)]
struct Snapshot {
    doc: Document,
    sel: Selection,
}

/// A page being edited: the document, the selection, undo and redo, and the marks a toggle at the caret sets for the
/// next typed text.
#[derive(Clone)]
pub struct Editor {
    doc: Document,
    sel: Selection,
    undo: Vec<Snapshot>,
    redo: Vec<Snapshot>,
    /// Marks a toggle at a collapsed caret sets: the next typed text takes them until the caret moves.
    pending: Option<Marks>,
    /// The leaf the last typing went into: typing continues the same undo step.
    typing: Option<Path>,
    revision: u64,
}

impl Editor {
    /// Edits `doc`. A document with no text block gets an empty paragraph, so there is always a caret.
    pub fn new(mut doc: Document) -> Self {
        if leaves(&doc).is_empty() {
            doc.blocks.push(Block::Paragraph(Vec::new()));
        }
        let first = leaves(&doc).into_iter().next().unwrap_or_default();
        Self {
            doc,
            sel: Selection::caret(Pos { path: first, at: 0 }),
            undo: Vec::new(),
            redo: Vec::new(),
            pending: None,
            typing: None,
            revision: 0,
        }
    }

    pub fn from_markdown(source: &str) -> Self {
        Self::new(parse(source))
    }

    pub fn document(&self) -> &Document {
        &self.doc
    }

    pub fn selection(&self) -> &Selection {
        &self.sel
    }

    /// Counts the changes made, so a view knows when to read the document again.
    pub fn revision(&self) -> u64 {
        self.revision
    }

    /// The document as Markdown (what is saved).
    pub fn markdown(&self) -> String {
        write(&self.doc)
    }

    pub fn can_undo(&self) -> bool {
        !self.undo.is_empty()
    }

    pub fn can_redo(&self) -> bool {
        !self.redo.is_empty()
    }

    /// Whether `pos` names a text block and an offset inside it, on a character boundary.
    pub fn is_valid(&self, pos: &Pos) -> bool {
        let Some(block) = block_at(&self.doc, &pos.path) else {
            return false;
        };
        match block {
            Block::Paragraph(_) | Block::Heading { .. } | Block::Code { .. } => {
                let text = block.text().unwrap_or_default();
                pos.at <= text.len() && text.is_char_boundary(pos.at)
            }
            _ => false,
        }
    }

    /// The document's text as platform text input sees it: each text block's text, one line per block. Offsets into it
    /// are bytes (`flat_offset` and `pos_at_flat` convert to and from positions).
    pub fn flat_text(&self) -> String {
        self.doc.plain_text()
    }

    /// The byte offset of a position in `flat_text`.
    pub fn flat_offset(&self, pos: &Pos) -> usize {
        let mut offset = 0;
        for path in leaves(&self.doc) {
            let len = block_at(&self.doc, &path).map_or(0, leaf::len);
            if path == pos.path {
                return offset + pos.at.min(len);
            }
            offset += len + 1;
        }
        offset
    }

    /// The position at a byte offset of `flat_text`, moved to a character boundary of its block.
    pub fn pos_at_flat(&self, offset: usize) -> Pos {
        let mut start = 0;
        let mut last = Pos {
            path: Vec::new(),
            at: 0,
        };
        for path in leaves(&self.doc) {
            let block = block_at(&self.doc, &path);
            let len = block.map_or(0, leaf::len);
            let text = block.and_then(Block::text).unwrap_or_default();
            if offset <= start + len {
                let at = leaf::boundary(&text, offset - start);
                return Pos { path, at };
            }
            start += len + 1;
            last = Pos { path, at: len };
        }
        last
    }

    /// The first position of the document (the start of its first text block).
    pub fn start(&self) -> Pos {
        Pos {
            path: leaves(&self.doc).into_iter().next().unwrap_or_default(),
            at: 0,
        }
    }

    /// The last position of the document (the end of its last text block).
    pub fn end(&self) -> Pos {
        let path = leaves(&self.doc).pop().unwrap_or_default();
        let at = block_at(&self.doc, &path).map_or(0, leaf::len);
        Pos { path, at }
    }

    // ---- Caret and selection (no change to the text, so no undo step) ----

    /// Moves the head of the selection to `head`; the anchor stays when `extend` is set. Clears the marks a toggle set.
    pub fn move_to(&mut self, head: Pos, extend: bool) -> bool {
        if !self.is_valid(&head) {
            return false;
        }
        self.pending = None;
        self.typing = None;
        if extend {
            self.sel.head = head;
        } else {
            self.sel = Selection::caret(head);
        }
        true
    }

    /// Selects from `anchor` to `head`.
    pub fn select(&mut self, anchor: Pos, head: Pos) -> bool {
        if !self.is_valid(&anchor) || !self.is_valid(&head) {
            return false;
        }
        self.pending = None;
        self.typing = None;
        self.sel = Selection { anchor, head };
        true
    }

    /// One grapheme left (or the end of the previous text block). With a selection and no `extend`, it collapses to
    /// the start of the selection.
    pub fn left(&mut self, extend: bool) -> bool {
        self.step(false, extend)
    }

    pub fn right(&mut self, extend: bool) -> bool {
        self.step(true, extend)
    }

    fn step(&mut self, forward: bool, extend: bool) -> bool {
        if !extend && !self.sel.is_caret() {
            let (start, end) = self.sel.ordered();
            let target = if forward { end.clone() } else { start.clone() };
            return self.move_to(target, false);
        }
        let head = self.sel.head.clone();
        match self.neighbour(&head, forward) {
            Some(to) => self.move_to(to, extend),
            None => false,
        }
    }

    /// The position one grapheme away from `pos`, or the start or end of the neighbouring text block.
    fn neighbour(&self, pos: &Pos, forward: bool) -> Option<Pos> {
        let block = block_at(&self.doc, &pos.path)?;
        let text = block.text()?;
        if forward && pos.at < text.len() {
            return Some(Pos {
                path: pos.path.clone(),
                at: next_boundary(&text, pos.at),
            });
        }
        if !forward && pos.at > 0 {
            return Some(Pos {
                path: pos.path.clone(),
                at: prev_boundary(&text, pos.at),
            });
        }
        let all = leaves(&self.doc);
        let index = all.iter().position(|path| *path == pos.path)?;
        if forward {
            let path = all.get(index + 1)?.clone();
            Some(Pos { path, at: 0 })
        } else {
            let path = all.get(index.checked_sub(1)?)?.clone();
            let at = block_at(&self.doc, &path).map_or(0, leaf::len);
            Some(Pos { path, at })
        }
    }

    /// The start of the leaf the caret is in, or the end of it.
    pub fn line_start(&mut self, extend: bool) -> bool {
        let head = self.sel.head.clone();
        self.move_to(Pos { path: head.path, at: 0 }, extend)
    }

    pub fn line_end(&mut self, extend: bool) -> bool {
        let head = self.sel.head.clone();
        let at = block_at(&self.doc, &head.path).map_or(0, leaf::len);
        self.move_to(Pos { path: head.path, at }, extend)
    }

    pub fn select_all(&mut self) -> bool {
        let (start, end) = (self.start(), self.end());
        self.select(start, end)
    }

    // ---- Changes ----

    /// Types `text` at the caret, replacing the selection. A space after a Markdown trigger (`#`, `-`, `1.`, `>`, a fence)
    /// turns the block into what the trigger says.
    pub fn type_text(&mut self, text: &str) -> bool {
        if text.is_empty() {
            return false;
        }
        if text.contains('\n') {
            return self.paste_plain(text);
        }
        let typing = self.sel.is_caret().then(|| self.sel.head.path.clone());
        self.edit(typing, |e| {
            e.delete_selection();
            let pos = e.sel.head.clone();
            let Some(block) = block_at_mut(&mut e.doc, &pos.path) else {
                return false;
            };
            let marks = e.pending.clone().unwrap_or_else(|| match block {
                Block::Paragraph(runs) | Block::Heading { runs, .. } => leaf::marks_at(runs, pos.at),
                _ => Marks::default(),
            });
            leaf::insert_text(block, pos.at, text, &marks);
            e.sel = Selection::caret(Pos {
                path: pos.path.clone(),
                at: pos.at + text.len(),
            });
            shortcut::block_trigger(&mut e.doc, &mut e.sel, text);
            shortcut::inline_trigger(e, text);
            true
        })
    }

    /// Enter: splits the block at the caret, starts a new list item or quote paragraph, or leaves a list, quote or code
    /// block when the line is empty.
    pub fn enter(&mut self) -> bool {
        self.pending = None;
        self.edit(None, |e| {
            e.delete_selection();
            structure::enter(e)
        })
    }

    /// Backspace: deletes the selection, or the grapheme before the caret; at the start of a block it lifts the block
    /// out of its container, turns a heading or code block into a paragraph, or joins it to the block before.
    pub fn backspace(&mut self) -> bool {
        self.pending = None;
        if !self.sel.is_caret() {
            return self.edit(None, |e| e.delete_selection());
        }
        let pos = self.sel.head.clone();
        if pos.at == 0 {
            return self.edit(None, |e| structure::backspace_at_start(e, &pos));
        }
        self.edit(None, |e| {
            let Some(block) = block_at_mut(&mut e.doc, &pos.path) else {
                return false;
            };
            let text = block.text().unwrap_or_default();
            let from = prev_boundary(&text, pos.at);
            leaf::delete_text(block, from, pos.at);
            e.sel = Selection::caret(Pos {
                path: pos.path.clone(),
                at: from,
            });
            true
        })
    }

    /// Delete: deletes the selection, or the grapheme after the caret; at the end of a block it joins the block after.
    pub fn delete_forward(&mut self) -> bool {
        self.pending = None;
        if !self.sel.is_caret() {
            return self.edit(None, |e| e.delete_selection());
        }
        let pos = self.sel.head.clone();
        let len = block_at(&self.doc, &pos.path).map_or(0, leaf::len);
        if pos.at >= len {
            return self.edit(None, |e| structure::join_next(e, &pos.path));
        }
        self.edit(None, |e| {
            let Some(block) = block_at_mut(&mut e.doc, &pos.path) else {
                return false;
            };
            let text = block.text().unwrap_or_default();
            let to = next_boundary(&text, pos.at);
            leaf::delete_text(block, pos.at, to);
            true
        })
    }

    /// Toggles an inline mark: on the selection (on if any of it lacks the mark), or for the next typed text at a caret.
    pub fn toggle_mark(&mut self, mark: Mark) -> bool {
        if self.sel.is_caret() {
            let pos = self.sel.head.clone();
            let Some(block) = block_at(&self.doc, &pos.path) else {
                return false;
            };
            let (Block::Paragraph(runs) | Block::Heading { runs, .. }) = block else {
                return false;
            };
            let mut marks = self.pending.clone().unwrap_or_else(|| leaf::marks_at(runs, pos.at));
            let on = !has_mark(&marks, mark);
            set_mark(&mut marks, mark, on);
            self.pending = Some(marks);
            return true;
        }
        let (from, to) = self.range();
        let on = !self.all_have(&from, &to, mark);
        self.edit(None, |e| {
            let mut changed = false;
            for (path, start, end) in span(&e.doc, &from, &to) {
                if let Some(Block::Paragraph(runs) | Block::Heading { runs, .. }) = block_at_mut(&mut e.doc, &path) {
                    leaf::map_marks(runs, start, end, |m| set_mark(m, mark, on));
                    changed = true;
                }
            }
            changed
        })
    }

    /// Sets (or removes, with `None`) the link on the selection. A caret has no text to link.
    pub fn set_link(&mut self, url: Option<&str>) -> bool {
        if self.sel.is_caret() {
            return false;
        }
        let (from, to) = self.range();
        let link = url.filter(|u| !u.trim().is_empty()).map(|u| crate::model::Link {
            url: u.trim().to_string(),
            title: String::new(),
        });
        self.edit(None, |e| {
            let mut changed = false;
            for (path, start, end) in span(&e.doc, &from, &to) {
                if let Some(Block::Paragraph(runs) | Block::Heading { runs, .. }) = block_at_mut(&mut e.doc, &path) {
                    leaf::map_marks(runs, start, end, |m| m.link = link.clone());
                    changed = true;
                }
            }
            changed
        })
    }

    /// Makes the blocks of the selection a heading of `level` (1 to 6), or a paragraph again when they already are.
    pub fn set_heading(&mut self, level: u8) -> bool {
        let level = level.clamp(1, 6);
        let anchor = self.sel.anchor.path.clone();
        let is_level =
            matches!(block_at(&self.doc, &anchor), Some(Block::Heading { level: current, .. }) if *current == level);
        let (from, to) = self.range();
        self.edit(None, |e| {
            let mut changed = false;
            for path in leaves_between(&e.doc, &from.path, &to.path) {
                let Some(block) = block_at_mut(&mut e.doc, &path) else {
                    continue;
                };
                let next = match block {
                    Block::Paragraph(runs) if !is_level => Some(Block::Heading {
                        level,
                        runs: std::mem::take(runs),
                    }),
                    Block::Heading { runs, .. } if !is_level => Some(Block::Heading {
                        level,
                        runs: std::mem::take(runs),
                    }),
                    Block::Heading { runs, .. } => Some(Block::Paragraph(std::mem::take(runs))),
                    _ => None,
                };
                if let Some(next) = next {
                    *block = next;
                    changed = true;
                }
            }
            changed
        })
    }

    /// Wraps the blocks of the selection in a quote, or unwraps the quote the caret is in.
    pub fn toggle_quote(&mut self) -> bool {
        self.edit(None, structure::toggle_quote)
    }

    /// Makes the blocks of the selection a bulleted or numbered list, or turns the list the caret is in back into
    /// paragraphs (or changes its kind).
    pub fn toggle_list(&mut self, ordered: bool) -> bool {
        self.edit(None, |e| structure::toggle_list(e, ordered))
    }

    /// Makes the paragraphs of the selection a fenced code block, or a code block back into paragraphs.
    pub fn toggle_code_block(&mut self) -> bool {
        self.edit(None, structure::toggle_code_block)
    }

    /// Pastes Markdown: a single paragraph's runs go in at the caret; other blocks go in after the caret's block.
    pub fn paste_markdown(&mut self, markdown: &str) -> bool {
        let fragment = parse(markdown);
        if fragment.blocks.is_empty() {
            return false;
        }
        self.pending = None;
        self.edit(None, |e| structure::insert_blocks(e, fragment.blocks))
    }

    /// Pastes text with no Markdown reading: each line is a paragraph.
    pub fn paste_plain(&mut self, text: &str) -> bool {
        if text.is_empty() {
            return false;
        }
        self.pending = None;
        let blocks = text
            .split('\n')
            .map(|line| Block::Paragraph(vec![Run::plain(line)]))
            .collect();
        self.edit(None, |e| structure::insert_blocks(e, blocks))
    }

    /// The selection as Markdown (what copy puts on the clipboard), or `None` for a caret.
    pub fn copy_markdown(&self) -> Option<String> {
        if self.sel.is_caret() {
            return None;
        }
        let (from, to) = self.range();
        let mut fragment = self.doc.clone();
        structure::keep_between(&mut fragment, &from, &to);
        Some(write(&fragment))
    }

    /// Cut: the selection as Markdown, removed from the document.
    pub fn cut_markdown(&mut self) -> Option<String> {
        let text = self.copy_markdown()?;
        self.edit(None, |e| e.delete_selection());
        Some(text)
    }

    /// Replaces the text between two positions (platform text input commits and composition use this). The caret ends
    /// after the new text.
    pub fn replace_range(&mut self, range: Range<Pos>, text: &str) -> bool {
        if !self.is_valid(&range.start) || !self.is_valid(&range.end) {
            return false;
        }
        self.sel = Selection {
            anchor: range.start,
            head: range.end,
        };
        self.type_text(text)
    }

    pub fn undo(&mut self) -> bool {
        let Some(previous) = self.undo.pop() else { return false };
        let current = Snapshot {
            doc: std::mem::replace(&mut self.doc, previous.doc),
            sel: self.sel.clone(),
        };
        self.redo.push(current);
        self.sel = previous.sel;
        self.reset_history_state();
        true
    }

    pub fn redo(&mut self) -> bool {
        let Some(next) = self.redo.pop() else { return false };
        let current = Snapshot {
            doc: std::mem::replace(&mut self.doc, next.doc),
            sel: self.sel.clone(),
        };
        self.undo.push(current);
        self.sel = next.sel;
        self.reset_history_state();
        true
    }

    fn reset_history_state(&mut self) {
        self.pending = None;
        self.typing = None;
        self.revision += 1;
    }

    /// What the toolbar shows for the caret.
    pub fn active(&self) -> Active {
        let pos = &self.sel.head;
        let mut chain = Vec::new();
        collect_chain(&self.doc.blocks, &pos.path, &mut chain);
        let mut active = Active::default();
        let block = block_at(&self.doc, &pos.path);
        if let Some(Block::Heading { level, .. }) = block {
            active.heading = Some(*level);
        }
        active.code_block = matches!(block, Some(Block::Code { .. }));
        active.quote = chain.iter().any(|b| matches!(b, Block::Quote(_)));
        if let Some(Block::List(list)) = chain.iter().rev().find(|b| matches!(b, Block::List(_))).copied() {
            active.bullets = !list.ordered;
            active.numbers = list.ordered;
        }
        if let Some(Block::Paragraph(runs) | Block::Heading { runs, .. }) = block {
            active.marks = leaf::marks_for_display(runs, pos.at);
        }
        active
    }

    // ---- Helpers shared with structure.rs and shortcut.rs ----

    /// Runs `change` as one undo step. Typing that continues the same leaf joins the step before it.
    pub(super) fn edit(&mut self, typing: Option<Path>, change: impl FnOnce(&mut Self) -> bool) -> bool {
        let continuing = typing.is_some() && typing == self.typing;
        let before = (!continuing).then(|| Snapshot {
            doc: self.doc.clone(),
            sel: self.sel.clone(),
        });
        if !change(self) {
            return false;
        }
        if let Some(before) = before {
            self.undo.push(before);
            if self.undo.len() > HISTORY {
                self.undo.remove(0);
            }
        }
        self.redo.clear();
        self.typing = typing;
        self.revision += 1;
        true
    }

    /// The selection's ends in reading order (the caret, when there is none).
    pub(super) fn range(&self) -> (Pos, Pos) {
        let (start, end) = self.sel.ordered();
        (start.clone(), end.clone())
    }

    /// Removes the selected text and leaves the caret at its start. Returns whether anything was selected.
    pub(super) fn delete_selection(&mut self) -> bool {
        if self.sel.is_caret() {
            return false;
        }
        let (from, to) = self.range();
        structure::delete_between(self, &from, &to);
        true
    }

    fn all_have(&self, from: &Pos, to: &Pos, mark: Mark) -> bool {
        span(&self.doc, from, to)
            .into_iter()
            .all(|(path, start, end)| match block_at(&self.doc, &path) {
                Some(Block::Paragraph(runs) | Block::Heading { runs, .. }) => {
                    leaf::all_marked(runs, start, end, |m| has_mark(m, mark))
                }
                _ => true,
            })
    }
}

fn has_mark(marks: &Marks, mark: Mark) -> bool {
    match mark {
        Mark::Bold => marks.bold,
        Mark::Italic => marks.italic,
        Mark::Strike => marks.strike,
        Mark::Code => marks.code,
    }
}

pub(super) fn set_mark(marks: &mut Marks, mark: Mark, on: bool) {
    match mark {
        Mark::Bold => marks.bold = on,
        Mark::Italic => marks.italic = on,
        Mark::Strike => marks.strike = on,
        Mark::Code => marks.code = on,
    }
}

/// The leaves from `from` to `to` (both included), each with the byte range of the selection inside it.
pub(super) fn span(doc: &Document, from: &Pos, to: &Pos) -> Vec<(Path, usize, usize)> {
    let all = leaves(doc);
    let mut out = Vec::new();
    for path in all.iter().filter(|path| **path >= from.path && **path <= to.path) {
        let len = block_at(doc, path).map_or(0, leaf::len);
        let start = if *path == from.path { from.at } else { 0 };
        let end = if *path == to.path { to.at } else { len };
        out.push((path.clone(), start.min(end), end));
    }
    out
}

/// The leaves whose paths lie between two paths, both included.
pub(super) fn leaves_between(doc: &Document, from: &Path, to: &Path) -> Vec<Path> {
    leaves(doc)
        .into_iter()
        .filter(|path| path >= from && path <= to)
        .collect()
}

/// The blocks from the root to `path`, outermost first (containers included, list items left out).
fn collect_chain<'a>(blocks: &'a [Block], path: &[usize], out: &mut Vec<&'a Block>) {
    let Some((&first, rest)) = path.split_first() else {
        return;
    };
    let Some(block) = blocks.get(first) else { return };
    out.push(block);
    match block {
        Block::Quote(children) => collect_chain(children, rest, out),
        Block::List(list) => {
            if let Some((&item, rest)) = rest.split_first()
                && let Some(item) = list.items.get(item)
            {
                collect_chain(&item.blocks, rest, out);
            }
        }
        _ => {}
    }
}

/// The byte offset of the grapheme boundary after `at` (or the end of the text).
pub(super) fn next_boundary(text: &str, at: usize) -> usize {
    use unicode_segmentation::UnicodeSegmentation;
    text.grapheme_indices(true)
        .map(|(index, _)| index)
        .find(|index| *index > at)
        .unwrap_or(text.len())
}

/// The byte offset of the grapheme boundary before `at` (or the start of the text).
pub(super) fn prev_boundary(text: &str, at: usize) -> usize {
    use unicode_segmentation::UnicodeSegmentation;
    text.grapheme_indices(true)
        .map(|(index, _)| index)
        .take_while(|index| *index < at)
        .last()
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn boundaries_step_over_whole_graphemes() {
        // 'a', a family emoji (three code points, 11 bytes) and 'b'.
        let text = "a\u{1F468}\u{200D}\u{1F469}b";
        assert_eq!(next_boundary(text, 0), 1);
        assert_eq!(next_boundary(text, 1), text.len() - 1);
        assert_eq!(prev_boundary(text, text.len() - 1), 1);
        assert_eq!(prev_boundary(text, 0), 0);
    }
}
