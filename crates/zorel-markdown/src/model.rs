// The document a page holds: blocks, and the inline runs inside the text blocks. Plain data: the reading of Markdown is
// parse.rs, the text of a document is write.rs, and the editing rules are edit/. Two documents are equal when they
// say the same, so a round trip through Markdown is checked with `==`.
//
// What the editor models: paragraphs, headings 1 to 6, block quotes, bulleted and numbered lists (nested, loose or
// tight, task items), fenced code with its info string, rules, and inline bold, italic, strikethrough, code and links.
// Tables are read into their cells (the chat draws them) but the editor keeps their Markdown as it was read, as it does
// what it does not model at all (HTML, footnotes): those are `Raw` blocks, and images and footnote references are
// `verbatim` runs. Saving a page never drops any of them.

/// The whole page: its blocks, in reading order.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Document {
    pub blocks: Vec<Block>,
}

/// One block of the document. Quotes and list items hold blocks; text blocks hold runs.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Block {
    /// A paragraph of inline text.
    Paragraph(Vec<Run>),
    /// A heading; `level` is 1 to 6.
    Heading { level: u8, runs: Vec<Run> },
    /// A block quote, holding blocks.
    Quote(Vec<Block>),
    /// A bulleted (`ordered` false) or numbered list.
    List(List),
    /// A fenced code block. `info` is the text after the opening fence (usually a language); `text` is verbatim and
    /// has no final newline.
    Code { info: String, text: String },
    /// A horizontal rule.
    Rule,
    /// A table: each cell's runs, the header first. `source` is the table as it was written, which is what the
    /// editor draws and writes back.
    Table {
        header: Vec<Vec<Run>>,
        rows: Vec<Vec<Vec<Run>>>,
        source: String,
    },
    /// Markdown the editor does not model (an HTML block, a footnote definition), kept as it was written.
    Raw(String),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct List {
    pub ordered: bool,
    /// The number of the first item of a numbered list (1 for a bulleted one).
    pub start: u64,
    /// Whether items (or blocks inside them) are separated by blank lines.
    pub loose: bool,
    pub items: Vec<Item>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Item {
    /// `Some(checked)` for a task item (`- [ ]` or `- [x]`).
    pub task: Option<bool>,
    pub blocks: Vec<Block>,
}

/// A run of inline text that has one set of marks. Runs next to each other with equal marks are merged (`normalize`).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Run {
    pub text: String,
    pub marks: Marks,
    /// Source Markdown kept as it was read (an image, inline HTML, a footnote reference): written back verbatim.
    pub verbatim: bool,
    /// An image's alt text: what a reader sees in place of the image. `text` keeps the image's source (`![alt](url)`),
    /// which is what is written back. `None` for every other run.
    pub alt: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Marks {
    pub bold: bool,
    pub italic: bool,
    pub strike: bool,
    pub code: bool,
    pub link: Option<Link>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Link {
    pub url: String,
    /// The link's title (empty when it has none).
    pub title: String,
}

impl Run {
    pub fn plain(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            ..Self::default()
        }
    }

    pub fn new(text: impl Into<String>, marks: Marks) -> Self {
        Self {
            text: text.into(),
            marks,
            verbatim: false,
            alt: None,
        }
    }
}

impl Marks {
    /// The marks a run may carry on from its neighbour when text is typed next to it: links and code do not extend.
    pub fn carried(&self) -> Self {
        Self {
            bold: self.bold,
            italic: self.italic,
            strike: self.strike,
            code: false,
            link: None,
        }
    }
}

/// Merges adjacent runs with equal marks and drops empty runs, so that equal text has one shape.
pub fn normalize(runs: &mut Vec<Run>) {
    runs.retain(|run| !run.text.is_empty());
    let mut merged: Vec<Run> = Vec::with_capacity(runs.len());
    for run in runs.drain(..) {
        match merged.last_mut() {
            Some(last) if !last.verbatim && !run.verbatim && last.marks == run.marks => last.text.push_str(&run.text),
            _ => merged.push(run),
        }
    }
    *runs = merged;
}

impl Block {
    /// The runs of a paragraph or a heading (`None` for other blocks).
    pub fn runs(&self) -> Option<&[Run]> {
        match self {
            Block::Paragraph(runs) | Block::Heading { runs, .. } => Some(runs),
            _ => None,
        }
    }

    /// The plain text of a text block: its runs' text, or a code block's text (`None` for other blocks).
    pub fn text(&self) -> Option<String> {
        match self {
            Block::Paragraph(runs) | Block::Heading { runs, .. } => {
                Some(runs.iter().map(|r| r.text.as_str()).collect())
            }
            Block::Code { text, .. } => Some(text.clone()),
            _ => None,
        }
    }
}

impl Document {
    /// The plain text of the document's text blocks, one line per block (for tests and search).
    pub fn plain_text(&self) -> String {
        super::edit::leaves(self)
            .iter()
            .filter_map(|path| super::edit::block_at(self, path)?.text())
            .collect::<Vec<_>>()
            .join("\n")
    }
}
