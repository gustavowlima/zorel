// Streamed Markdown (spec 022, FR-007): text arrives in pieces, and only the open blocks are read again. A top-level
// block is final once a blank line separates it from the block after it: a paragraph line or a table row that follows
// directly can still change what the block is (a lone `|` becomes a table row when its cells arrive), so the first
// block that is not followed by a blank line, and everything after it, stays open. The closed blocks are never read
// again. Reading the open blocks again gives the same blocks as reading the whole source (tests/stream.rs checks every
// split of a corpus).
//
// Known limit: a link reference definition that appears after its use is only seen by the block it sits in, so a
// streamed reference link to a later definition reads as its text. Pages are read whole, so the editor is unaffected.
use crate::model::{Block, Document};
use crate::parse::{has_blank_line, read};

#[derive(Clone, Debug, Default)]
pub struct Stream {
    /// The document read so far: the closed blocks, then the open ones (the newest is last).
    blocks: Vec<Block>,
    /// How many of `blocks` are closed. They are never read again and never change.
    closed: usize,
    /// The source of the open blocks and what follows them.
    tail: String,
}

impl Stream {
    pub fn new() -> Self {
        Self::default()
    }

    /// Appends the next piece of the source and reads the open blocks again. The closed blocks stay where they are.
    pub fn push(&mut self, delta: &str) {
        self.tail.push_str(delta);
        let mut read_blocks = read(&self.tail);
        self.blocks.truncate(self.closed);
        if read_blocks.is_empty() {
            self.tail.clear();
            return;
        }
        let mut first_open = 0;
        while first_open + 1 < read_blocks.len()
            && has_blank_line(&self.tail[read_blocks[first_open].1..read_blocks[first_open + 1].0])
        {
            first_open += 1;
        }
        let start = read_blocks[first_open].0;
        let open = read_blocks.split_off(first_open);
        self.blocks.extend(read_blocks.into_iter().map(|(_, _, block)| block));
        self.closed = self.blocks.len();
        self.tail.drain(..start);
        self.blocks.extend(open.into_iter().map(|(_, _, block)| block));
    }

    /// The document read so far: the closed blocks, then the open ones. Drawing it borrows; nothing is copied.
    pub fn blocks(&self) -> &[Block] {
        &self.blocks
    }

    /// How many of `blocks()` come first and can no longer change.
    #[cfg(test)]
    fn closed_len(&self) -> usize {
        self.closed
    }

    /// The document read so far, as a copy.
    pub fn document(&self) -> Document {
        Document {
            blocks: self.blocks.clone(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Stream;
    use crate::{
        model::Block,
        parse::{bytes_read, parse},
    };

    #[test]
    fn a_block_closes_once_a_blank_line_and_another_block_follow_it() {
        let mut stream = Stream::new();
        stream.push("First paragraph.\n\n");
        assert_eq!(stream.closed_len(), 0, "nothing follows it yet, so it may still grow");
        stream.push("Second");
        assert_eq!(stream.closed_len(), 1);
        assert!(matches!(&stream.blocks()[0], Block::Paragraph(_)));
        assert_eq!(stream.blocks().len(), 2);
    }

    #[test]
    fn the_open_block_is_read_again_and_the_closed_ones_are_not() {
        let closed_text = "word ".repeat(400);
        let mut stream = Stream::new();
        stream.push(&format!("{closed_text}\n\nNext"));
        assert_eq!(stream.closed_len(), 1);
        let before = bytes_read();
        for _ in 0..40 {
            stream.push(" word");
        }
        // Each push reads the open paragraph ("Next" and the words after it), never the 2000 closed bytes.
        let read = bytes_read() - before;
        assert!(
            read < 40 * 300,
            "{read} bytes read over 40 pushes: a closed block was read again"
        );
        assert_eq!(stream.closed_len(), 1);
        assert_eq!(
            stream.blocks(),
            parse(&format!("{closed_text}\n\nNext{}", " word".repeat(40))).blocks
        );
    }

    #[test]
    fn a_table_streams_row_by_row_and_reads_like_the_whole_source() {
        let source = "| a | b |\n| - | - |\n| 1 | **2** |\n| 3 | 4 |\n\nafter\n";
        let mut stream = Stream::new();
        for ch in source.chars() {
            stream.push(&ch.to_string());
        }
        assert_eq!(stream.document(), parse(source));
    }
}
