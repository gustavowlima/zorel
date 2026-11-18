// Markdown → Document. pulldown-cmark reads the source; its events are folded into blocks with a stack of open
// containers (quotes, lists, items), text frames and table frames. Tables are read into their cells and kept with their
// source; HTML, footnote definitions and images have no editor form, so they are kept as the source text they were read
// from (`Raw` blocks and `verbatim` runs).
//
// Looseness is read from the source: a list is loose when a blank line separates two of its items, or two blocks of
// one item. Soft line breaks become spaces, as they render; hard breaks stay line breaks.
use std::ops::Range;

use pulldown_cmark::{CodeBlockKind, Event, Options, Parser, Tag, TagEnd};

use crate::model::{Block, Document, Item, Link, List, Marks, Run, normalize};

/// The extensions the reader turns on. Tables, footnotes and HTML are read so they can be kept verbatim.
fn options() -> Options {
    Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TABLES | Options::ENABLE_TASKLISTS | Options::ENABLE_FOOTNOTES
}

/// Parses a whole Markdown source into a document.
pub fn parse(source: &str) -> Document {
    Document {
        blocks: read(source).into_iter().map(|(_, _, block)| block).collect(),
    }
}

/// The top-level blocks of `source`, each with the byte offsets its text starts and ends at (the end leaves out the
/// blank lines after it). The streamed parse (stream.rs) uses the offsets to re-read only the open blocks.
pub(crate) fn read(source: &str) -> Vec<(usize, usize, Block)> {
    count_read(source);
    let mut reader = Reader {
        source,
        frames: Vec::new(),
        root: Vec::new(),
        marks: Marks::default(),
        mark_stack: Vec::new(),
        skip: None,
    };
    for (event, range) in Parser::new_ext(source, options()).into_offset_iter() {
        reader.event(event, range);
    }
    reader.root
}

// Source bytes read on this thread, counted in tests: a streamed push must read its open blocks only (stream.rs).
#[cfg(test)]
thread_local! {
    static READ_BYTES: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

#[cfg(test)]
fn count_read(source: &str) {
    READ_BYTES.with(|n| n.set(n.get() + source.len()));
}

#[cfg(test)]
pub(crate) fn bytes_read() -> usize {
    READ_BYTES.with(std::cell::Cell::get)
}

#[cfg(not(test))]
fn count_read(_: &str) {}

/// An open container or text frame. Containers gather blocks; text frames gather runs; a table gathers its rows.
enum Frame {
    Quote(Gather),
    List(ListFrame),
    Item(Item, Gather),
    Table(TableFrame),
    Text {
        runs: Vec<Run>,
        heading: Option<u8>,
        start: usize,
        implicit: bool,
    },
    Code {
        info: String,
        text: String,
        start: usize,
    },
}

/// A table being read: its header and body rows, the row being read (its cells so far), and where it starts.
struct TableFrame {
    header: Vec<Vec<Run>>,
    rows: Vec<Vec<Vec<Run>>>,
    row: Vec<Vec<Run>>,
    start: usize,
}

/// What a container gathers: its blocks, where the last one ended, and whether a blank line separated two of them.
struct Gather {
    blocks: Vec<Block>,
    start: usize,
    last_end: Option<usize>,
    loose: bool,
}

struct ListFrame {
    ordered: bool,
    first: u64,
    items: Vec<Item>,
    start: usize,
    last_end: Option<usize>,
    loose: bool,
}

/// A span of source the editor keeps as it was written: depth counts the tags opened inside it. An image's span also
/// gathers its alt text (`alt` is Some for an image only).
struct Skip {
    block: bool,
    start: usize,
    depth: usize,
    alt: Option<String>,
}

struct Reader<'s> {
    source: &'s str,
    frames: Vec<Frame>,
    root: Vec<(usize, usize, Block)>,
    marks: Marks,
    mark_stack: Vec<Marks>,
    skip: Option<Skip>,
}

impl Reader<'_> {
    fn event(&mut self, event: Event<'_>, range: Range<usize>) {
        if let Some(skip) = self.skip.as_mut() {
            match event {
                Event::Start(_) => skip.depth += 1,
                Event::End(_) => {
                    skip.depth -= 1;
                    if skip.depth == 0 {
                        self.finish_skip(range.end);
                    }
                }
                Event::Text(text) | Event::Code(text) => {
                    if let Some(alt) = skip.alt.as_mut() {
                        alt.push_str(&text);
                    }
                }
                _ => {}
            }
            return;
        }
        match event {
            Event::Start(tag) => self.start(tag, range),
            Event::End(tag) => self.end(tag, range),
            Event::Text(text) => self.text(&text, range.start),
            Event::Code(code) => {
                let marks = Marks {
                    code: true,
                    ..self.marks.clone()
                };
                self.inline(Run::new(code.into_string(), marks), range.start);
            }
            Event::SoftBreak => self.inline(Run::plain(" "), range.start),
            Event::HardBreak => self.inline(Run::plain("\n"), range.start),
            Event::InlineHtml(_) | Event::FootnoteReference(_) => {
                let run = Run {
                    text: self.source[range.clone()].to_string(),
                    verbatim: true,
                    ..Run::default()
                };
                self.inline(run, range.start);
            }
            Event::TaskListMarker(checked) => {
                if let Some(Frame::Item(item, _)) = self.frames.last_mut() {
                    item.task = Some(checked);
                }
            }
            Event::Rule => {
                self.close_implicit();
                self.emit(Block::Rule, range.start, range.end);
            }
            // Block HTML, math and other events the options leave off never reach here (see `start`).
            _ => {}
        }
    }

    fn start(&mut self, tag: Tag<'_>, range: Range<usize>) {
        match tag {
            Tag::Emphasis | Tag::Strong | Tag::Strikethrough | Tag::Link { .. } => {
                self.mark_stack.push(self.marks.clone());
                match tag {
                    Tag::Emphasis => self.marks.italic = true,
                    Tag::Strong => self.marks.bold = true,
                    Tag::Strikethrough => self.marks.strike = true,
                    Tag::Link { dest_url, title, .. } => {
                        self.marks.link = Some(Link {
                            url: dest_url.into_string(),
                            title: title.into_string(),
                        });
                    }
                    _ => {}
                }
            }
            Tag::Image { .. } => {
                self.skip = Some(Skip {
                    block: false,
                    start: range.start,
                    depth: 1,
                    alt: Some(String::new()),
                })
            }
            Tag::Table(_) => {
                self.close_implicit();
                self.frames.push(Frame::Table(TableFrame {
                    header: Vec::new(),
                    rows: Vec::new(),
                    row: Vec::new(),
                    start: range.start,
                }));
            }
            // A header's cells come straight under the head; a body row's under the row. Both gather in the table.
            Tag::TableHead | Tag::TableRow => {}
            Tag::TableCell => self.frames.push(Frame::Text {
                runs: Vec::new(),
                heading: None,
                start: range.start,
                implicit: false,
            }),
            Tag::HtmlBlock | Tag::FootnoteDefinition(_) => {
                self.close_implicit();
                self.skip = Some(Skip {
                    block: true,
                    start: range.start,
                    depth: 1,
                    alt: None,
                });
            }
            Tag::Paragraph => {
                self.close_implicit();
                self.frames.push(Frame::Text {
                    runs: Vec::new(),
                    heading: None,
                    start: range.start,
                    implicit: false,
                });
            }
            Tag::Heading { level, .. } => {
                self.close_implicit();
                self.frames.push(Frame::Text {
                    runs: Vec::new(),
                    heading: Some(level as u8),
                    start: range.start,
                    implicit: false,
                });
            }
            Tag::BlockQuote(_) => {
                self.close_implicit();
                self.frames.push(Frame::Quote(Gather {
                    blocks: Vec::new(),
                    start: range.start,
                    last_end: None,
                    loose: false,
                }));
            }
            Tag::List(first) => {
                self.close_implicit();
                self.frames.push(Frame::List(ListFrame {
                    ordered: first.is_some(),
                    first: first.unwrap_or(1),
                    items: Vec::new(),
                    start: range.start,
                    last_end: None,
                    loose: false,
                }));
            }
            Tag::Item => {
                self.close_implicit();
                self.frames.push(Frame::Item(
                    Item {
                        task: None,
                        blocks: Vec::new(),
                    },
                    Gather {
                        blocks: Vec::new(),
                        start: range.start,
                        last_end: None,
                        loose: false,
                    },
                ));
            }
            Tag::CodeBlock(kind) => {
                self.close_implicit();
                let info = match kind {
                    CodeBlockKind::Fenced(info) => info.trim().to_string(),
                    CodeBlockKind::Indented => String::new(),
                };
                self.frames.push(Frame::Code {
                    info,
                    text: String::new(),
                    start: range.start,
                });
            }
            // Tags the options leave off (definition lists, metadata blocks, super- and subscript) read as text.
            _ => {}
        }
    }

    fn end(&mut self, tag: TagEnd, range: Range<usize>) {
        match tag {
            TagEnd::Emphasis | TagEnd::Strong | TagEnd::Strikethrough | TagEnd::Link => {
                self.marks = self.mark_stack.pop().unwrap_or_default();
            }
            TagEnd::Paragraph | TagEnd::Heading(_) => {
                if let Some(Frame::Text {
                    mut runs,
                    heading,
                    start,
                    ..
                }) = self.pop_text()
                {
                    normalize(&mut runs);
                    let block = match heading {
                        Some(level) => Block::Heading { level, runs },
                        None => Block::Paragraph(runs),
                    };
                    self.emit(block, start, range.end);
                }
            }
            TagEnd::CodeBlock => {
                if let Some(Frame::Code { info, mut text, start }) = self.frames.pop() {
                    if text.ends_with('\n') {
                        text.pop();
                    }
                    self.emit(Block::Code { info, text }, start, range.end);
                }
            }
            TagEnd::BlockQuote(_) => {
                self.close_implicit();
                if let Some(Frame::Quote(gather)) = self.frames.pop() {
                    self.emit(Block::Quote(gather.blocks), gather.start, range.end);
                }
            }
            TagEnd::List(_) => {
                self.close_implicit();
                if let Some(Frame::List(list)) = self.frames.pop() {
                    let block = Block::List(List {
                        ordered: list.ordered,
                        start: list.first,
                        loose: list.loose,
                        items: list.items,
                    });
                    self.emit(block, list.start, range.end);
                }
            }
            TagEnd::Item => {
                self.close_implicit();
                if let Some(Frame::Item(mut item, gather)) = self.frames.pop() {
                    let end = gather
                        .last_end
                        .unwrap_or_else(|| content_end(self.source, gather.start, range.end));
                    item.blocks = gather.blocks;
                    self.emit_item(item, gather.start, gather.loose, end);
                }
            }
            TagEnd::TableCell => {
                if let Some(Frame::Text { mut runs, .. }) = self.pop_text() {
                    normalize(&mut runs);
                    if let Some(Frame::Table(table)) = self.frames.last_mut() {
                        table.row.push(runs);
                    }
                }
            }
            TagEnd::TableHead => {
                if let Some(Frame::Table(table)) = self.frames.last_mut() {
                    table.header = std::mem::take(&mut table.row);
                }
            }
            TagEnd::TableRow => {
                if let Some(Frame::Table(table)) = self.frames.last_mut() {
                    let row = std::mem::take(&mut table.row);
                    table.rows.push(row);
                }
            }
            TagEnd::Table => {
                if let Some(Frame::Table(table)) = self.frames.pop() {
                    let text = self.source[table.start..range.end.max(table.start)].trim_end();
                    let source = dedent(text, !self.frames.is_empty());
                    let block = Block::Table {
                        header: table.header,
                        rows: table.rows,
                        source,
                    };
                    self.emit(block, table.start, range.end);
                }
            }
            _ => {}
        }
    }

    fn text(&mut self, text: &str, at: usize) {
        match self.frames.last_mut() {
            Some(Frame::Code { text: code, .. }) => code.push_str(text),
            _ => {
                let run = Run::new(text, self.marks.clone());
                self.inline(run, at);
            }
        }
    }

    /// Adds an inline run to the open text frame, opening an implicit paragraph in a tight list item (its text is
    /// not wrapped in a paragraph tag there).
    fn inline(&mut self, run: Run, at: usize) {
        if !matches!(self.frames.last(), Some(Frame::Text { .. })) {
            self.close_implicit();
            self.frames.push(Frame::Text {
                runs: Vec::new(),
                heading: None,
                start: at,
                implicit: true,
            });
        }
        if let Some(Frame::Text { runs, .. }) = self.frames.last_mut() {
            runs.push(run);
        }
    }

    /// Ends the open implicit paragraph, if there is one: a block starts or a container ends.
    fn close_implicit(&mut self) {
        if matches!(self.frames.last(), Some(Frame::Text { implicit: true, .. }))
            && let Some(Frame::Text { mut runs, start, .. }) = self.frames.pop()
        {
            normalize(&mut runs);
            let end = self.last_run_end(start);
            self.emit(Block::Paragraph(runs), start, end);
        }
    }

    /// The end of an implicit paragraph: the end of the source it was read from, up to the next line break.
    fn last_run_end(&self, start: usize) -> usize {
        let rest = &self.source[start.min(self.source.len())..];
        start + rest.find('\n').unwrap_or(rest.len())
    }

    fn pop_text(&mut self) -> Option<Frame> {
        match self.frames.last() {
            Some(Frame::Text { .. }) => self.frames.pop(),
            _ => None,
        }
    }

    /// Keeps the source of a skipped span (a table, HTML, a footnote, an image) as it was written. An image's run also
    /// carries its alt text, which is what a reader sees.
    fn finish_skip(&mut self, end: usize) {
        let Some(skip) = self.skip.take() else { return };
        let text = self.source[skip.start..end.max(skip.start)].trim_end();
        if skip.block {
            let raw = dedent(text, !self.frames.is_empty());
            self.emit(Block::Raw(raw), skip.start, end);
        } else {
            let run = Run {
                text: text.to_string(),
                verbatim: true,
                alt: skip.alt,
                ..Run::default()
            };
            self.inline(run, skip.start);
        }
    }

    /// Adds a finished block to the container it belongs to (the root when no container is open).
    fn emit(&mut self, block: Block, start: usize, end: usize) {
        let end = content_end(self.source, start, end);
        match self.frames.last_mut() {
            None => self.root.push((start, end, block)),
            Some(Frame::Quote(gather) | Frame::Item(_, gather)) => gather_block(gather, block, start, end, self.source),
            Some(_) => {}
        }
    }

    /// Adds a finished item to its list, noting a blank line before it or inside it (`item_loose`). `end` is where the
    /// item's own text ends (not the blank lines after it), so the gap to the next item shows them.
    fn emit_item(&mut self, item: Item, start: usize, item_loose: bool, end: usize) {
        if let Some(Frame::List(list)) = self.frames.last_mut() {
            let gap_blank = list
                .last_end
                .is_some_and(|prev| has_blank_line(&self.source[prev.min(start)..start]));
            list.loose |= gap_blank || item_loose;
            list.last_end = Some(end);
            list.items.push(item);
        }
    }
}

/// The end of the text a block's range covers, without the blank lines and spaces after it.
fn content_end(source: &str, start: usize, end: usize) -> usize {
    let end = end.clamp(start, source.len());
    start + source[start..end].trim_end().len()
}

/// Adds a block to a container, noting a blank line before it.
fn gather_block(gather: &mut Gather, block: Block, start: usize, end: usize, source: &str) {
    if gather
        .last_end
        .is_some_and(|prev| has_blank_line(&source[prev.min(start)..start]))
    {
        gather.loose = true;
    }
    gather.last_end = Some(end);
    gather.blocks.push(block);
}

/// Whether a source gap between two blocks holds a blank line. Lines inside a quote count as blank when they hold
/// only the quote marker.
pub(crate) fn has_blank_line(gap: &str) -> bool {
    let lines: Vec<&str> = gap.split('\n').collect();
    lines.len() >= 3
        && lines[1..lines.len() - 1]
            .iter()
            .any(|line| line.trim().trim_start_matches('>').trim().is_empty())
}

/// Removes the container markers (indentation, `>`) a kept span carries on its lines after the first.
fn dedent(text: &str, nested: bool) -> String {
    if !nested {
        return text.to_string();
    }
    let mut lines = text.split('\n');
    let mut out = lines.next().unwrap_or_default().to_string();
    for line in lines {
        out.push('\n');
        out.push_str(line.trim_start_matches([' ', '\t', '>']));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::parse;
    use crate::model::{Block, Run};

    fn cell_texts(cells: &[Vec<Run>]) -> Vec<String> {
        cells
            .iter()
            .map(|runs| runs.iter().map(|r| r.text.as_str()).collect())
            .collect()
    }

    #[test]
    fn a_table_is_read_into_its_cells_and_keeps_its_source() {
        let source = "| a | b |\n| - | - |\n| 1 | **2** |\n| 3 | 4 |\n";
        let doc = parse(source);
        let Block::Table {
            header,
            rows,
            source: kept,
        } = &doc.blocks[0]
        else {
            panic!("{:?}", doc.blocks)
        };
        assert_eq!(cell_texts(header), ["a", "b"]);
        assert_eq!(rows.len(), 2);
        assert_eq!(cell_texts(&rows[0]), ["1", "2"]);
        assert!(rows[0][1][0].marks.bold, "a cell's marks are read");
        assert_eq!(kept, source.trim_end());
    }

    #[test]
    fn a_cell_keeps_its_code_and_its_link() {
        let doc = parse("| `x` | [y](https://a.dev) |\n| - | - |\n| 1 | 2 |\n");
        let Block::Table { header, .. } = &doc.blocks[0] else {
            panic!("{:?}", doc.blocks)
        };
        assert!(header[0][0].marks.code);
        assert_eq!(
            header[1][0].marks.link.as_ref().map(|l| l.url.as_str()),
            Some("https://a.dev")
        );
    }

    #[test]
    fn a_table_between_paragraphs_is_one_block_of_its_own() {
        let doc = parse("before\n\n| a |\n| - |\n| 1 |\n\nafter\n");
        let kinds: Vec<&str> = doc
            .blocks
            .iter()
            .map(|b| match b {
                Block::Paragraph(_) => "p",
                Block::Table { .. } => "table",
                _ => "other",
            })
            .collect();
        assert_eq!(kinds, ["p", "table", "p"]);
    }

    #[test]
    fn html_is_still_kept_as_it_was_written() {
        let doc = parse("<div>\nhi\n</div>\n");
        assert!(matches!(&doc.blocks[0], Block::Raw(raw) if raw.starts_with("<div>")));
    }
}
