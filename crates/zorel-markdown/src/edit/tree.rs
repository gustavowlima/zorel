// Addresses of blocks. A path is the list of indices from the document's root to a block: a block in the root or in a
// quote takes one index; a block in a list item takes the list's index, the item's index, then its own index. A text
// block (a leaf) is one whose runs or text the editor edits: a paragraph, a heading or a code block.
use crate::model::{Block, Document};

pub type Path = Vec<usize>;

/// The paths of the leaves, in reading order (the order a path comparison gives).
pub fn leaves(doc: &Document) -> Vec<Path> {
    let mut out = Vec::new();
    collect(&doc.blocks, &mut Vec::new(), &mut out);
    out
}

fn collect(blocks: &[Block], prefix: &mut Path, out: &mut Vec<Path>) {
    for (index, block) in blocks.iter().enumerate() {
        prefix.push(index);
        match block {
            Block::Paragraph(_) | Block::Heading { .. } | Block::Code { .. } => out.push(prefix.clone()),
            Block::Quote(children) => collect(children, prefix, out),
            Block::List(list) => {
                for (item_index, item) in list.items.iter().enumerate() {
                    prefix.push(item_index);
                    collect(&item.blocks, prefix, out);
                    prefix.pop();
                }
            }
            Block::Rule | Block::Raw(_) | Block::Table { .. } => {}
        }
        prefix.pop();
    }
}

/// The block at `path` (`None` when the path names no block, e.g. a list item).
pub fn block_at<'a>(doc: &'a Document, path: &[usize]) -> Option<&'a Block> {
    find(&doc.blocks, path)
}

fn find<'a>(blocks: &'a [Block], path: &[usize]) -> Option<&'a Block> {
    let (&first, rest) = path.split_first()?;
    let block = blocks.get(first)?;
    if rest.is_empty() {
        return Some(block);
    }
    match block {
        Block::Quote(children) => find(children, rest),
        Block::List(list) => {
            let (&item, rest) = rest.split_first()?;
            let item = list.items.get(item)?;
            if rest.is_empty() {
                None
            } else {
                find(&item.blocks, rest)
            }
        }
        _ => None,
    }
}

/// The block at `path`, for writing.
pub fn block_at_mut<'a>(doc: &'a mut Document, path: &[usize]) -> Option<&'a mut Block> {
    find_mut(&mut doc.blocks, path)
}

fn find_mut<'a>(blocks: &'a mut [Block], path: &[usize]) -> Option<&'a mut Block> {
    let (&first, rest) = path.split_first()?;
    let block = blocks.get_mut(first)?;
    if rest.is_empty() {
        return Some(block);
    }
    match block {
        Block::Quote(children) => find_mut(children, rest),
        Block::List(list) => {
            let (&item, rest) = rest.split_first()?;
            let item = list.items.get_mut(item)?;
            if rest.is_empty() {
                None
            } else {
                find_mut(&mut item.blocks, rest)
            }
        }
        _ => None,
    }
}

/// The sequence of blocks at a container path: the root for an empty path, a quote's children for a quote's path, a
/// list item's blocks for the path of the list and the item's index.
pub fn seq_mut<'a>(blocks: &'a mut Vec<Block>, prefix: &[usize]) -> Option<&'a mut Vec<Block>> {
    let Some((&first, rest)) = prefix.split_first() else {
        return Some(blocks);
    };
    match blocks.get_mut(first)? {
        Block::Quote(children) => seq_mut(children, rest),
        Block::List(list) => {
            let (&item, rest) = rest.split_first()?;
            seq_mut(&mut list.items.get_mut(item)?.blocks, rest)
        }
        _ => None,
    }
}

/// Removes what holds nothing: empty quotes, empty items and lists with no items, at every depth. Blocks that hold
/// text are never removed.
pub fn prune(blocks: &mut Vec<Block>) {
    for block in blocks.iter_mut() {
        match block {
            Block::Quote(children) => prune(children),
            Block::List(list) => {
                for item in list.items.iter_mut() {
                    prune(&mut item.blocks);
                }
                list.items.retain(|item| !item.blocks.is_empty());
            }
            _ => {}
        }
    }
    blocks.retain(|block| match block {
        Block::Quote(children) => !children.is_empty(),
        Block::List(list) => !list.items.is_empty(),
        _ => true,
    });
}
