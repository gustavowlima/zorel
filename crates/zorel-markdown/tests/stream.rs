// The streamed parse (spec 022, FR-007): however the source is cut into pieces, the streamed document is the document of
// the whole source. Every split point of each sample is tried, then one piece per character.
use zorel_markdown::{Stream, parse};

const STREAMED: &[&str] = &[
    "Hello world\n\nSecond paragraph\n",
    "# Title\n\nSome text with **bold** words.\n\n- one\n- two\n\n> quoted\n",
    "- a\n\n- b\n\n  continued\n",
    "- a\n  - b\n  - c\n- d\n",
    "Title\n===\n\n```rust\nfn main() {}\n```\n\n---\n",
    "1. first\n2. second\n\n    indented code\n",
    "para one\npara one, lazy\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\nafter\n",
];

fn streamed(pieces: &[&str]) -> zorel_markdown::Document {
    let mut stream = Stream::new();
    for piece in pieces {
        stream.push(piece);
    }
    stream.document()
}

#[test]
fn every_two_piece_split_reads_like_the_whole_source() {
    for source in STREAMED {
        let whole = parse(source);
        for cut in source
            .char_indices()
            .map(|(i, _)| i)
            .chain(std::iter::once(source.len()))
        {
            let (head, tail) = source.split_at(cut);
            assert_eq!(streamed(&[head, tail]), whole, "split at {cut} of {source:?}");
        }
    }
}

#[test]
fn one_character_at_a_time_reads_like_the_whole_source() {
    for source in STREAMED {
        let pieces: Vec<String> = source.chars().map(String::from).collect();
        let refs: Vec<&str> = pieces.iter().map(String::as_str).collect();
        assert_eq!(streamed(&refs), parse(source), "{source:?}");
    }
}

#[test]
fn a_closed_block_is_not_read_again() {
    let mut stream = Stream::new();
    stream.push("First paragraph.\n\n");
    stream.push("Second");
    let closed_after_two_pieces = stream.document();
    assert_eq!(closed_after_two_pieces.blocks.len(), 2);
    stream.push(" paragraph.\n");
    assert_eq!(stream.document(), parse("First paragraph.\n\nSecond paragraph.\n"));
}

#[test]
fn an_empty_stream_is_an_empty_document() {
    assert_eq!(Stream::new().document(), parse(""));
}
