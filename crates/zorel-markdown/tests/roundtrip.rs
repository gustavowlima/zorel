// Markdown round trips (spec 022, row 8.8): reading a page and writing it back keeps what it says, and the canonical
// text is a fixed point. Every sample in CORPUS is checked both ways: `parse(write(parse(s))) == parse(s)` (the same
// document) and `write(parse(write(d))) == write(d)` (the same text).
use zorel_markdown::{Block, Document, Item, List, Run, parse, write};

const CORPUS: &[&str] = &[
    "Hello world\n\nSecond paragraph\n",
    "# H1\n\n## H2\n\n### H3\n\n###### H6\n",
    "**bold** and *italic* and ~~strike~~ and `code`\n",
    "[Zorel](https://zorel.dev \"Title\") and <https://x.io>\n",
    "- a\n- b\n- c\n",
    "1. one\n2. two\n3. three\n",
    "3. x\n4. y\n",
    "- a\n  - b\n  - c\n- d\n",
    "- a\n\n- b\n",
    "- [ ] todo\n- [x] done\n",
    "> quote line\n> more\n\nafter\n",
    "> - a\n> - b\n",
    "```rust\nfn main() {}\n```\n",
    "- item\n\n  ```js\n  let x = 1;\n  ```\n",
    "before\n\n---\n\nafter\n",
    "| a | b |\n| - | - |\n| 1 | 2 |\n\nafter\n",
    "See ![logo](logo.png) here\n",
    "A <b>bold</b> word\n",
    "line one  \nline two\n",
    "\\*not emphasis\\* and \\# not heading and 1\\. not list\n",
    "a_b_c and 2 * 3 * 4 and <tag> & entity &amp;\n",
    "\\- not a list\n",
    "# C\\#\n",
    "Text[^1]\n\n[^1]: note\n",
    "1. first\n   - sub\n   - sub2\n2. second\n",
    "> ```\n> code\n> ```\n",
    "````\n```\nx\n```\n````\n",
    "Title\n===\n",
    "* a\n* b\n",
    "***bold italic*** and `` a`b ``\n",
    "[`code link`](https://a.b/c)\n",
    "- a\n  > quoted\n",
    "para\n\n    indented code\n",
];

fn read_back(source: &str) -> (Document, String) {
    let first = parse(source);
    let text = write(&first);
    (first, text)
}

#[test]
fn every_sample_keeps_its_document_and_its_text() {
    for source in CORPUS {
        let (first, text) = read_back(source);
        let again = parse(&text);
        assert_eq!(again, first, "the document changed through {text:?} (from {source:?})");
        assert_eq!(write(&again), text, "the text is not a fixed point for {source:?}");
    }
}

#[test]
fn the_canonical_form_of_common_markdown() {
    let cases = [
        ("- a\n- b\n", "- a\n- b\n"),
        ("* a\n* b\n", "- a\n- b\n"),
        ("1. one\n2. two\n", "1. one\n2. two\n"),
        ("3. x\n4. y\n", "3. x\n4. y\n"),
        ("**bold** *it*\n", "**bold** *it*\n"),
        ("__bold__ _it_\n", "**bold** *it*\n"),
        ("~~x~~\n", "~~x~~\n"),
        ("Title\n===\n", "# Title\n"),
        ("##  H2 \n", "## H2\n"),
        ("```rust\nfn main() {}\n```\n", "```rust\nfn main() {}\n```\n"),
        ("    indented\n", "```\nindented\n```\n"),
        ("before\n\n***\n\nafter\n", "before\n\n---\n\nafter\n"),
        ("- a\n  ***\n", "- a\n  ***\n"),
        ("[t](<a b>)\n", "[t](<a b>)\n"),
        ("", ""),
    ];
    for (source, canonical) in cases {
        assert_eq!(write(&parse(source)), canonical, "canonical text of {source:?}");
    }
}

#[test]
fn a_loose_list_stays_loose_and_a_tight_one_stays_tight() {
    let loose = parse("- a\n\n- b\n");
    let tight = parse("- a\n- b\n");
    assert!(matches!(&loose.blocks[0], Block::List(List { loose: true, .. })));
    assert!(matches!(&tight.blocks[0], Block::List(List { loose: false, .. })));
    assert_eq!(write(&loose), "- a\n\n- b\n");
    assert_eq!(write(&tight), "- a\n- b\n");
}

#[test]
fn a_nested_tight_list_is_written_without_blank_lines() {
    let doc = parse("- a\n  - b\n  - c\n- d\n");
    assert_eq!(write(&doc), "- a\n  - b\n  - c\n- d\n");
    let Block::List(list) = &doc.blocks[0] else {
        panic!("a list")
    };
    assert!(!list.loose, "nested items under a tight item are still tight");
    assert_eq!(list.items.len(), 2);
}

#[test]
fn an_unmodelled_block_keeps_its_source() {
    let doc = parse("<div>\nhi\n</div>\n\nafter\n");
    assert!(matches!(&doc.blocks[0], Block::Raw(raw) if raw.starts_with("<div>") && raw.contains("hi")));
    assert_eq!(write(&doc), "<div>\nhi\n</div>\n\nafter\n");
}

#[test]
fn a_table_is_read_into_cells_and_written_as_it_was() {
    let source = "| a | b |\n| - | - |\n| 1 | 2 |\n\nafter\n";
    let doc = parse(source);
    assert!(matches!(&doc.blocks[0], Block::Table { rows, .. } if rows.len() == 1));
    assert_eq!(write(&doc), source);
}

#[test]
fn an_image_is_kept_as_written_inside_its_paragraph() {
    let doc = parse("See ![logo](logo.png) here\n");
    let Block::Paragraph(runs) = &doc.blocks[0] else {
        panic!("a paragraph")
    };
    assert!(runs.iter().any(|run| run.verbatim && run.text == "![logo](logo.png)"));
    assert_eq!(write(&doc), "See ![logo](logo.png) here\n");
}

#[test]
fn an_image_reads_its_alt_text_and_writes_its_source() {
    // The alt text is what a reader sees; the source is what is written back, with its marks in the alt text too.
    let source = "A ![the *logo*](logo.png \"Title\") and ![](empty.png) end\n";
    let doc = parse(source);
    let Block::Paragraph(runs) = &doc.blocks[0] else {
        panic!("a paragraph")
    };
    let images: Vec<(&str, Option<&str>)> = runs
        .iter()
        .filter(|run| run.verbatim)
        .map(|run| (run.text.as_str(), run.alt.as_deref()))
        .collect();
    assert_eq!(
        images,
        [
            ("![the *logo*](logo.png \"Title\")", Some("the logo")),
            ("![](empty.png)", Some("")),
        ]
    );
    assert!(runs.iter().all(|run| run.verbatim || run.alt.is_none()));
    assert_eq!(write(&doc), source);
}

#[test]
fn text_that_looks_like_markdown_is_escaped_and_reads_back_as_text() {
    let doc = Document {
        blocks: vec![Block::Paragraph(vec![Run::plain(
            "*star* _under_ [x] <tag> a & b ~t~ # h",
        )])],
    };
    let text = write(&doc);
    assert_eq!(parse(&text), doc, "{text:?}");
}

#[test]
fn text_at_a_line_start_that_would_become_a_block_is_escaped() {
    let doc = Document {
        blocks: vec![Block::Paragraph(vec![Run::plain("# no\n- no\n> no\n1. no\n=== no")])],
    };
    let text = write(&doc);
    assert_eq!(parse(&text), doc, "{text:?}");
    assert!(!text.starts_with('#') && !text.contains("\n- no"), "{text:?}");
}

#[test]
fn a_hard_break_inside_a_marked_run_survives() {
    let doc = Document {
        blocks: vec![Block::Paragraph(vec![Run::plain("a\nb")])],
    };
    assert_eq!(parse(&write(&doc)), doc);
}

#[test]
fn a_link_with_a_code_span_keeps_the_link() {
    let doc = parse("[`code link`](https://a.b/c)\n");
    let Block::Paragraph(runs) = &doc.blocks[0] else {
        panic!("a paragraph")
    };
    assert_eq!(runs.len(), 1);
    assert!(runs[0].marks.code && runs[0].marks.link.is_some());
    assert_eq!(write(&doc), "[`code link`](https://a.b/c)\n");
}

#[test]
fn a_code_block_fence_is_longer_than_a_fence_inside_it() {
    let doc = Document {
        blocks: vec![Block::Code {
            info: String::new(),
            text: "```\nx".into(),
        }],
    };
    let text = write(&doc);
    assert_eq!(parse(&text), doc, "{text:?}");
}

#[test]
fn a_task_item_keeps_its_checkbox() {
    let doc = parse("- [ ] todo\n- [x] done\n");
    let Block::List(List { items, .. }) = &doc.blocks[0] else {
        panic!("a list")
    };
    assert_eq!(items[0].task, Some(false));
    assert_eq!(items[1].task, Some(true));
}

#[test]
fn a_hand_built_document_round_trips() {
    let doc = Document {
        blocks: vec![
            Block::Heading {
                level: 2,
                runs: vec![Run::plain("Plan")],
            },
            Block::List(List {
                ordered: true,
                start: 1,
                loose: false,
                items: vec![
                    Item {
                        task: None,
                        blocks: vec![Block::Paragraph(vec![Run::plain("first")])],
                    },
                    Item {
                        task: Some(true),
                        blocks: vec![Block::Paragraph(vec![Run::plain("second")])],
                    },
                ],
            }),
            Block::Quote(vec![Block::Paragraph(vec![Run::plain("quoted")])]),
            Block::Code {
                info: "rust".into(),
                text: "let x = 1;".into(),
            },
        ],
    };
    let text = write(&doc);
    assert_eq!(parse(&text), doc, "{text:?}");
    assert_eq!(write(&parse(&text)), text);
}

#[test]
fn spaces_at_the_edges_of_a_block_survive() {
    let doc = Document {
        blocks: vec![
            Block::Paragraph(vec![Run::plain("trailing ")]),
            Block::Paragraph(vec![Run::plain("a \n b ")]),
            Block::Heading {
                level: 2,
                runs: vec![Run::plain("heading ")],
            },
            Block::Paragraph(vec![Run::new(
                " code ",
                zorel_markdown::Marks {
                    code: true,
                    ..Default::default()
                },
            )]),
        ],
    };
    let text = write(&doc);
    assert_eq!(parse(&text), doc, "{text:?}");
    assert_eq!(write(&parse(&text)), text);
}

#[test]
fn a_table_inside_a_list_item_keeps_its_place() {
    let source = "1. item\n\n   | a | b |\n   | - | - |\n   | 1 | 2 |\n\n2. next\n";
    let doc = parse(source);
    let text = write(&doc);
    assert_eq!(parse(&text), doc, "{text:?}");
    assert_eq!(write(&parse(&text)), text);
}
