// Block-level edits: Enter, Backspace and Delete at block edges, deleting a range across blocks, pasting blocks, copying
// a fragment, and the toolbar's quote, list and code toggles. Each one keeps the document valid (no empty container,
// see tree::prune) and leaves the caret on the text it was on.
use super::leaf;
use super::tree::{block_at, block_at_mut, leaves, prune, seq_mut};
use super::{Editor, Path, Pos, Selection, span};
use crate::model::{Block, Document, Item, List, Run};

/// What holds a block: the root, a quote, or a list item.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Holder {
    Root,
    Quote,
    Item,
}

fn holder_of(doc: &Document, holder: &[usize]) -> Holder {
    if holder.is_empty() {
        Holder::Root
    } else if matches!(block_at(doc, holder), Some(Block::Quote(_))) {
        Holder::Quote
    } else {
        Holder::Item
    }
}

/// The path of a block's holder and the block's index in it.
fn split(path: &[usize]) -> Option<(&[usize], usize)> {
    let (&index, holder) = path.split_last()?;
    Some((holder, index))
}

/// The number of blocks in a holder.
fn holder_len(doc: &Document, holder: &[usize]) -> usize {
    if holder.is_empty() {
        return doc.blocks.len();
    }
    match block_at(doc, holder) {
        Some(Block::Quote(children)) => children.len(),
        _ => match split(holder).and_then(|(list_path, item)| Some((block_at(doc, list_path)?, item))) {
            Some((Block::List(list), item)) => list.items.get(item).map_or(0, |item| item.blocks.len()),
            _ => 0,
        },
    }
}

/// Puts a block into a holder at `index`; returns its path.
fn insert_block(doc: &mut Document, holder: &[usize], index: usize, block: Block) -> Option<Path> {
    let seq = seq_mut(&mut doc.blocks, holder)?;
    let index = index.min(seq.len());
    seq.insert(index, block);
    let mut path = holder.to_vec();
    path.push(index);
    Some(path)
}

/// Removes the block at `path`, and then the containers the removal left empty.
pub(super) fn remove_block(doc: &mut Document, path: &[usize]) -> Option<Block> {
    let (holder, index) = split(path)?;
    let seq = seq_mut(&mut doc.blocks, holder)?;
    if index >= seq.len() {
        return None;
    }
    let block = seq.remove(index);
    prune(&mut doc.blocks);
    Some(block)
}

/// The text a block contributes when it is joined into another: its runs (a code block's text as one plain run).
fn content(block: Block) -> Vec<Run> {
    match block {
        Block::Paragraph(runs) | Block::Heading { runs, .. } => runs,
        Block::Code { text, .. } => vec![Run::plain(text)],
        _ => Vec::new(),
    }
}

fn is_text(block: &Block) -> bool {
    matches!(block, Block::Paragraph(_) | Block::Heading { .. })
}

/// Enter at the caret (a selection has been removed already).
pub(super) fn enter(e: &mut Editor) -> bool {
    let pos = e.sel.head.clone();
    match block_at(&e.doc, &pos.path) {
        Some(Block::Code { .. }) => code_enter(e, &pos),
        Some(Block::Paragraph(_) | Block::Heading { .. }) => text_enter(e, &pos),
        _ => false,
    }
}

/// Enter in a code block: a line break, or, on an empty last line, the end of the block.
fn code_enter(e: &mut Editor, pos: &Pos) -> bool {
    let Some(Block::Code { text, .. }) = block_at_mut(&mut e.doc, &pos.path) else {
        return false;
    };
    let at = leaf::boundary(text, pos.at);
    if at == text.len() && text.ends_with('\n') {
        text.pop();
        let Some((holder, index)) = split(&pos.path) else {
            return false;
        };
        let Some(path) = insert_block(&mut e.doc, holder, index + 1, Block::Paragraph(Vec::new())) else {
            return false;
        };
        e.sel = Selection::caret(Pos { path, at: 0 });
    } else {
        text.insert(at, '\n');
        e.sel = Selection::caret(Pos {
            path: pos.path.clone(),
            at: at + 1,
        });
    }
    true
}

/// Enter in a paragraph or heading: an empty heading becomes a paragraph; an empty paragraph in a quote or a one-block
/// item leaves it; in an item at its end, a new item starts; anywhere else the text after the caret is a new paragraph.
fn text_enter(e: &mut Editor, pos: &Pos) -> bool {
    let Some((holder, index)) = split(&pos.path) else {
        return false;
    };
    let (holder, index) = (holder.to_vec(), index);
    let Some(block) = block_at(&e.doc, &pos.path) else {
        return false;
    };
    let empty = leaf::len(block) == 0;
    let heading = matches!(block, Block::Heading { .. });
    let kind = holder_of(&e.doc, &holder);
    let count = holder_len(&e.doc, &holder);
    if heading && empty {
        let Some(block) = block_at_mut(&mut e.doc, &pos.path) else {
            return false;
        };
        let runs = match block {
            Block::Heading { runs, .. } => std::mem::take(runs),
            _ => Vec::new(),
        };
        *block = Block::Paragraph(runs);
        e.sel = Selection::caret(Pos {
            path: pos.path.clone(),
            at: 0,
        });
        return true;
    }
    if empty && (kind == Holder::Quote || (kind == Holder::Item && count == 1)) {
        return match lift_out(&mut e.doc, &pos.path) {
            Some(path) => {
                e.sel = Selection::caret(Pos { path, at: 0 });
                true
            }
            None => false,
        };
    }
    let right = match block_at_mut(&mut e.doc, &pos.path) {
        Some(Block::Paragraph(runs) | Block::Heading { runs, .. }) => {
            let (left, right) = leaf::split_runs(runs, pos.at);
            *runs = left;
            right
        }
        _ => return false,
    };
    if kind == Holder::Item && index + 1 == count {
        // The item is split: the text after the caret starts the next item of the same list.
        let Some((list_path, item)) = split(&holder) else {
            return false;
        };
        let Some(Block::List(list)) = block_at_mut(&mut e.doc, list_path) else {
            return false;
        };
        let task = list.items.get(item).and_then(|it| it.task).map(|_| false);
        list.items.insert(
            item + 1,
            Item {
                task,
                blocks: vec![Block::Paragraph(right)],
            },
        );
        let mut path = list_path.to_vec();
        path.extend([item + 1, 0]);
        e.sel = Selection::caret(Pos { path, at: 0 });
        return true;
    }
    let Some(path) = insert_block(&mut e.doc, &holder, index + 1, Block::Paragraph(right)) else {
        return false;
    };
    e.sel = Selection::caret(Pos { path, at: 0 });
    true
}

/// Moves the block at `path` out of the quote or the one-block list item that holds it, placing it where they were.
/// The container is split around it. Returns the block's new path.
pub(super) fn lift_out(doc: &mut Document, path: &[usize]) -> Option<Path> {
    let (holder, index) = split(path)?;
    match holder_of(doc, holder) {
        Holder::Quote => {
            let (outer, quote_index) = split(holder)?;
            let outer_seq = seq_mut(&mut doc.blocks, outer)?;
            let Some(Block::Quote(children)) = outer_seq.get(quote_index) else {
                return None;
            };
            if index >= children.len() {
                return None;
            }
            let Block::Quote(mut children) = outer_seq.remove(quote_index) else {
                return None;
            };
            let after = children.split_off(index + 1);
            let block = children.pop()?;
            let before = children;
            let mut insert = Vec::new();
            if !before.is_empty() {
                insert.push(Block::Quote(before));
            }
            let at = quote_index + insert.len();
            insert.push(block);
            if !after.is_empty() {
                insert.push(Block::Quote(after));
            }
            outer_seq.splice(quote_index..quote_index, insert);
            let mut out = outer.to_vec();
            out.push(at);
            Some(out)
        }
        Holder::Item => {
            let (list_path, item_index) = split(holder)?;
            let (outer, list_index) = split(list_path)?;
            let outer_seq = seq_mut(&mut doc.blocks, outer)?;
            let Some(Block::List(list)) = outer_seq.get(list_index) else {
                return None;
            };
            if list.items.get(item_index)?.blocks.len() != 1 {
                return None;
            }
            // A list item's only block is the leaf being lifted; the item and its list are split around it.
            let Block::List(List {
                ordered,
                start,
                loose,
                mut items,
            }) = outer_seq.remove(list_index)
            else {
                return None;
            };
            let after = items.split_off(item_index + 1);
            let item = items.pop()?;
            let before = items;
            let block = item.blocks.into_iter().next()?;
            let mut insert = Vec::new();
            if !before.is_empty() {
                insert.push(Block::List(List {
                    ordered,
                    start,
                    loose,
                    items: before,
                }));
            }
            let at = list_index + insert.len();
            insert.push(block);
            if !after.is_empty() {
                let next = start + item_index as u64 + 1;
                insert.push(Block::List(List {
                    ordered,
                    start: next,
                    loose,
                    items: after,
                }));
            }
            outer_seq.splice(list_index..list_index, insert);
            let mut out = outer.to_vec();
            out.push(at);
            Some(out)
        }
        Holder::Root => None,
    }
}

/// Backspace at the start of a block: a heading or code block becomes a paragraph; the first block of a quote or of a
/// one-block item is lifted out; anything else joins the block before it.
pub(super) fn backspace_at_start(e: &mut Editor, pos: &Pos) -> bool {
    let Some((holder, index)) = split(&pos.path) else {
        return false;
    };
    let (holder, index) = (holder.to_vec(), index);
    let kind = match block_at(&e.doc, &pos.path) {
        Some(Block::Heading { .. } | Block::Code { .. }) => 1,
        Some(Block::Paragraph(_)) => 2,
        _ => 0,
    };
    match kind {
        1 => {
            let Some(block) = block_at_mut(&mut e.doc, &pos.path) else {
                return false;
            };
            let runs = content(std::mem::replace(block, Block::Rule));
            *block = Block::Paragraph(runs);
            e.sel = Selection::caret(Pos {
                path: pos.path.clone(),
                at: 0,
            });
            true
        }
        2 => {
            let holder_kind = holder_of(&e.doc, &holder);
            let count = holder_len(&e.doc, &holder);
            let lift = (holder_kind == Holder::Quote && index == 0)
                || (holder_kind == Holder::Item && index == 0 && count == 1);
            if lift {
                return match lift_out(&mut e.doc, &pos.path) {
                    Some(path) => {
                        e.sel = Selection::caret(Pos { path, at: 0 });
                        true
                    }
                    None => false,
                };
            }
            join_with_previous(e, &pos.path)
        }
        _ => false,
    }
}

/// Joins the text block at `path` onto the text block before it (a rule or raw block before it goes first).
fn join_with_previous(e: &mut Editor, path: &[usize]) -> bool {
    let Some((holder, index)) = split(path) else {
        return false;
    };
    let holder = holder.to_vec();
    if index > 0
        && let Some(seq) = seq_mut(&mut e.doc.blocks, &holder)
        && matches!(
            seq.get(index - 1),
            Some(Block::Rule | Block::Raw(_) | Block::Table { .. })
        )
    {
        seq.remove(index - 1);
        let mut path = holder.clone();
        path.push(index - 1);
        e.sel = Selection::caret(Pos { path, at: 0 });
        return true;
    }
    let all = leaves(&e.doc);
    let Some(position) = all.iter().position(|p| p == path) else {
        return false;
    };
    let Some(prev_path) = position.checked_sub(1).and_then(|i| all.get(i)).cloned() else {
        return false;
    };
    let prev_len = block_at(&e.doc, &prev_path).map_or(0, leaf::len);
    let Some(block) = remove_block(&mut e.doc, path) else {
        return false;
    };
    let Some(prev) = block_at_mut(&mut e.doc, &prev_path) else {
        return false;
    };
    leaf::insert_runs(prev, prev_len, &content(block));
    e.sel = Selection::caret(Pos {
        path: prev_path,
        at: prev_len,
    });
    true
}

/// Delete at the end of a block: the block after it joins it (a rule or raw block after it goes first).
pub(super) fn join_next(e: &mut Editor, path: &[usize]) -> bool {
    let Some((holder, index)) = split(path) else {
        return false;
    };
    let holder = holder.to_vec();
    if let Some(seq) = seq_mut(&mut e.doc.blocks, &holder)
        && matches!(
            seq.get(index + 1),
            Some(Block::Rule | Block::Raw(_) | Block::Table { .. })
        )
    {
        seq.remove(index + 1);
        return true;
    }
    let all = leaves(&e.doc);
    let Some(position) = all.iter().position(|p| p == path) else {
        return false;
    };
    let Some(next) = all.get(position + 1).cloned() else {
        return false;
    };
    let Some(block) = remove_block(&mut e.doc, &next) else {
        return false;
    };
    let len = block_at(&e.doc, path).map_or(0, leaf::len);
    let Some(current) = block_at_mut(&mut e.doc, path) else {
        return false;
    };
    leaf::insert_runs(current, len, &content(block));
    true
}

/// Removes the text between two positions, joining the blocks they are in, and leaves the caret at `from`.
pub(super) fn delete_between(e: &mut Editor, from: &Pos, to: &Pos) {
    if from.path == to.path {
        if let Some(block) = block_at_mut(&mut e.doc, &from.path) {
            leaf::delete_text(block, from.at, to.at);
        }
        e.sel = Selection::caret(from.clone());
        return;
    }
    let all = leaves(&e.doc);
    let middle: Vec<Path> = all
        .iter()
        .filter(|p| **p > from.path && **p < to.path)
        .cloned()
        .collect();
    let from_len = block_at(&e.doc, &from.path).map_or(0, leaf::len);
    if let Some(block) = block_at_mut(&mut e.doc, &from.path) {
        leaf::delete_text(block, from.at, from_len);
    }
    if let Some(block) = block_at_mut(&mut e.doc, &to.path) {
        leaf::delete_text(block, 0, to.at);
    }
    let tail = remove_block(&mut e.doc, &to.path).map(content).unwrap_or_default();
    if let Some(block) = block_at_mut(&mut e.doc, &from.path) {
        leaf::insert_runs(block, from.at, &tail);
    }
    for path in middle.iter().rev() {
        remove_block(&mut e.doc, path);
    }
    e.sel = Selection::caret(from.clone());
}

/// Keeps only the text between `from` and `to` in a copy of the document (for the clipboard).
pub(super) fn keep_between(doc: &mut Document, from: &Pos, to: &Pos) {
    let all = leaves(doc);
    let mut outside: Vec<Path> = Vec::new();
    for path in &all {
        if *path < from.path || *path > to.path {
            outside.push(path.clone());
        }
    }
    for (path, start, end) in span(doc, from, to) {
        let len = block_at(doc, &path).map_or(0, leaf::len);
        if let Some(block) = block_at_mut(doc, &path) {
            if end < len {
                leaf::delete_text(block, end, len);
            }
            if start > 0 {
                leaf::delete_text(block, 0, start);
            }
        }
    }
    for path in outside.iter().rev() {
        remove_block(doc, path);
    }
}

/// Pastes blocks at the caret. One paragraph's runs go in as text; anything else splits the block at the caret and
/// goes in between the two halves. The caret ends after the pasted text.
pub(super) fn insert_blocks(e: &mut Editor, blocks: Vec<Block>) -> bool {
    e.delete_selection();
    let pos = e.sel.head.clone();
    let Some(block) = block_at(&e.doc, &pos.path) else {
        return false;
    };
    if let Block::Code { .. } = block {
        let text = blocks.iter().filter_map(Block::text).collect::<Vec<_>>().join("\n");
        if let Some(block) = block_at_mut(&mut e.doc, &pos.path) {
            leaf::insert_text(block, pos.at, &text, &Default::default());
        }
        e.sel = Selection::caret(Pos {
            path: pos.path.clone(),
            at: pos.at + text.len(),
        });
        return true;
    }
    if let [Block::Paragraph(runs)] = blocks.as_slice() {
        let runs = runs.clone();
        let inserted: usize = runs.iter().map(|run| run.text.len()).sum();
        if let Some(block) = block_at_mut(&mut e.doc, &pos.path) {
            leaf::insert_runs(block, pos.at, &runs);
        }
        e.sel = Selection::caret(Pos {
            path: pos.path.clone(),
            at: pos.at + inserted,
        });
        return true;
    }
    let Some((holder, index)) = split(&pos.path) else {
        return false;
    };
    let (holder, index) = (holder.to_vec(), index);
    let (left, right) = match block_at_mut(&mut e.doc, &pos.path) {
        Some(Block::Paragraph(runs) | Block::Heading { runs, .. }) => {
            let (left, right) = leaf::split_runs(runs, pos.at);
            *runs = left.clone();
            (left, right)
        }
        _ => return false,
    };
    let left_empty = left.is_empty();
    let count = blocks.len();
    // The caret lands at the end of the last pasted block when it is text and nothing follows it; otherwise it lands in a
    // paragraph after the paste (the text after the caret, or an empty one after a table or a rule).
    let last_is_text = matches!(
        blocks.last(),
        Some(Block::Paragraph(_) | Block::Heading { .. } | Block::Code { .. })
    );
    let ends_at_text = leaf::text_of(&right).is_empty() && last_is_text;
    let mut insert = blocks;
    if !ends_at_text {
        insert.push(Block::Paragraph(right));
    }
    let Some(seq) = seq_mut(&mut e.doc.blocks, &holder) else {
        return false;
    };
    let start = if left_empty {
        seq.remove(index);
        index
    } else {
        index + 1
    };
    seq.splice(start..start, insert);
    let mut path = holder;
    if ends_at_text {
        path.push(start + count - 1);
        let at = block_at(&e.doc, &path).map_or(0, leaf::len);
        e.sel = Selection::caret(Pos { path, at });
    } else {
        path.push(start + count);
        e.sel = Selection::caret(Pos { path, at: 0 });
    }
    true
}

/// Unwraps the quote the caret is in, or wraps the blocks of the selection in a quote. The quote the caret is in is the
/// holder of its leaf (a quote's paragraph has the quote as its holder).
pub(super) fn toggle_quote(e: &mut Editor) -> bool {
    let (from, to) = e.range();
    let Some((holder, lo)) = split(&from.path) else {
        return false;
    };
    let holder = holder.to_vec();
    let in_quote = !holder.is_empty() && matches!(block_at(&e.doc, &holder), Some(Block::Quote(_)));
    let hi = if split(&to.path).is_some_and(|(h, _)| h == holder.as_slice()) {
        to.path[holder.len()]
    } else {
        lo
    };
    let (lo, hi) = (lo.min(hi), lo.max(hi));
    keep_selection_on_leaves(e, |doc| {
        if in_quote {
            let Some((outer, index)) = split(&holder) else {
                return false;
            };
            let Some(seq) = seq_mut(&mut doc.blocks, outer) else {
                return false;
            };
            let Block::Quote(children) = seq.remove(index) else {
                return false;
            };
            seq.splice(index..index, children);
            return true;
        }
        let Some(seq) = seq_mut(&mut doc.blocks, &holder) else {
            return false;
        };
        let blocks: Vec<Block> = seq.drain(lo..=hi).collect();
        seq.insert(lo, Block::Quote(blocks));
        true
    })
}

/// Makes the blocks of the selection a list of `ordered` kind, or turns a list of that kind back into paragraphs. A
/// list next to the new one of the same kind is joined to it.
pub(super) fn toggle_list(e: &mut Editor, ordered: bool) -> bool {
    let (from, to) = e.range();
    let Some((holder, lo)) = split(&from.path) else {
        return false;
    };
    let holder = holder.to_vec();
    // In a list item, the list around the caret is the one that changes: its item is its block, not the range.
    if holder.len() >= 2 && matches!(block_at(&e.doc, &holder[..holder.len() - 1]), Some(Block::List(_))) {
        let list_path = holder[..holder.len() - 1].to_vec();
        return keep_selection_on_leaves(e, |doc| change_list(doc, &list_path, ordered));
    }
    let hi = if split(&to.path).is_some_and(|(h, _)| h == holder.as_slice()) {
        to.path[holder.len()]
    } else {
        lo
    };
    let (lo, hi) = (lo.min(hi), lo.max(hi));
    keep_selection_on_leaves(e, |doc| {
        let Some(seq) = seq_mut(&mut doc.blocks, &holder) else {
            return false;
        };
        // A single list at the range: the same kind unwraps it, the other kind changes it.
        let same_kind = matches!(seq.get(lo), Some(Block::List(list)) if list.ordered == ordered);
        let other_kind = matches!(seq.get(lo), Some(Block::List(list)) if list.ordered != ordered);
        if lo == hi && same_kind {
            let Block::List(list) = seq.remove(lo) else {
                return false;
            };
            let blocks: Vec<Block> = list.items.into_iter().flat_map(|item| item.blocks).collect();
            seq.splice(lo..lo, blocks);
            return true;
        }
        if lo == hi && other_kind {
            if let Some(Block::List(list)) = seq.get_mut(lo) {
                list.ordered = ordered;
                list.start = 1;
            }
            return true;
        }
        let items: Vec<Item> = seq
            .drain(lo..=hi)
            .map(|block| Item {
                task: None,
                blocks: vec![block],
            })
            .collect();
        let mut at = lo;
        let mut list = List {
            ordered,
            start: 1,
            loose: false,
            items,
        };
        if at > 0
            && let Some(Block::List(prev)) = seq.get_mut(at - 1)
            && prev.ordered == ordered
        {
            prev.items.append(&mut list.items);
            at -= 1;
            list.items = Vec::new();
        }
        if !list.items.is_empty() {
            seq.insert(at, Block::List(list));
        }
        true
    })
}

/// Turns the list at `list_path` back into its items' blocks when it already is of `ordered` kind, or changes its kind.
fn change_list(doc: &mut Document, list_path: &[usize], ordered: bool) -> bool {
    let Some((outer, index)) = split(list_path) else {
        return false;
    };
    let Some(seq) = seq_mut(&mut doc.blocks, outer) else {
        return false;
    };
    match seq.get(index) {
        Some(Block::List(list)) if list.ordered == ordered => {
            let Block::List(list) = seq.remove(index) else {
                return false;
            };
            let blocks: Vec<Block> = list.items.into_iter().flat_map(|item| item.blocks).collect();
            seq.splice(index..index, blocks);
            true
        }
        Some(Block::List(_)) => {
            if let Some(Block::List(list)) = seq.get_mut(index) {
                list.ordered = ordered;
                list.start = 1;
            }
            true
        }
        _ => false,
    }
}

/// Makes the text blocks of the selection one code block, or turns a code block back into one paragraph per line.
pub(super) fn toggle_code_block(e: &mut Editor) -> bool {
    let (from, to) = e.range();
    let Some((holder, lo)) = split(&from.path) else {
        return false;
    };
    let holder = holder.to_vec();
    let hi = if split(&to.path).is_some_and(|(h, _)| h == holder.as_slice()) {
        to.path[holder.len()]
    } else {
        lo
    };
    let (lo, hi) = (lo.min(hi), lo.max(hi));
    let Some(seq) = seq_mut(&mut e.doc.blocks, &holder) else {
        return false;
    };
    let Some(first) = seq.get(lo) else { return false };
    if let Block::Code { text, .. } = first {
        let lines: Vec<Block> = text
            .split('\n')
            .map(|line| Block::Paragraph(vec![Run::plain(line)]))
            .collect();
        seq.splice(lo..=lo, lines);
    } else if is_text(first) {
        // Only text blocks join a code block: a range that holds anything else stops at the caret's block.
        let hi = if seq[lo..=hi].iter().all(is_text) { hi } else { lo };
        let text = seq[lo..=hi]
            .iter()
            .filter_map(Block::text)
            .collect::<Vec<_>>()
            .join("\n");
        seq.drain(lo..=hi);
        seq.insert(
            lo,
            Block::Code {
                info: String::new(),
                text,
            },
        );
    } else {
        return false;
    }
    let mut path = holder;
    path.push(lo);
    e.sel = Selection::caret(Pos { path, at: 0 });
    true
}

/// Runs a change that keeps the leaves in the same order (a quote, a list), and keeps the selection on the same
/// leaves: the ends move with the leaves they were on, not with the paths.
fn keep_selection_on_leaves(e: &mut Editor, change: impl FnOnce(&mut Document) -> bool) -> bool {
    let (from, to) = e.range();
    let forward = e.sel.anchor <= e.sel.head;
    let before = leaves(&e.doc);
    let (Some(a), Some(b)) = (
        before.iter().position(|p| *p == from.path),
        before.iter().position(|p| *p == to.path),
    ) else {
        return false;
    };
    if !change(&mut e.doc) {
        return false;
    }
    let after = leaves(&e.doc);
    if after.len() != before.len() {
        e.sel = Selection::caret(Pos {
            path: after.first().cloned().unwrap_or_default(),
            at: 0,
        });
        return true;
    }
    let clamp = |doc: &Document, path: &Path, at: usize| {
        let len = block_at(doc, path).map_or(0, leaf::len);
        Pos {
            path: path.clone(),
            at: at.min(len),
        }
    };
    let start = clamp(&e.doc, &after[a], from.at);
    let end = clamp(&e.doc, &after[b], to.at);
    e.sel = if forward {
        Selection {
            anchor: start,
            head: end,
        }
    } else {
        Selection {
            anchor: end,
            head: start,
        }
    };
    true
}
