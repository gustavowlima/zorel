// Document → Markdown, in one canonical form: ATX headings, `-` bullets, `N.` numbers, fenced code, `**bold**`,
// `*italic*`, `~~strike~~`, `  ` hard breaks, `---` rules (`***` inside a list or quote). The same as TipTap's
// Markdown output, so a page saved on the web and one saved on native read the same.
//
// Text is escaped only where Markdown would read it as something else (a marker, a tag, an entity, a line that
// starts like a block). Parsing the output gives back the same document, and writing that gives back the same text.
use crate::model::{Block, Document, Item, List, Marks, Run};

/// The Markdown of a document: blocks separated by blank lines, ending with one newline (empty for an empty page).
pub fn write(document: &Document) -> String {
    let text = blocks(&document.blocks, Place::Top, true);
    if text.is_empty() {
        String::new()
    } else {
        format!("{text}\n")
    }
}

/// Where a block is written: at the top of a page, or inside a quote or a list item (where a rule must not be read
/// as a heading underline and separators follow the list's looseness).
#[derive(Clone, Copy, PartialEq, Eq)]
enum Place {
    Top,
    Nested,
}

/// Joins blocks with the separator their neighbours need. `loose` is the list's looseness: a tight list writes its
/// blocks one line apart where Markdown keeps them apart without a blank line.
fn blocks(list: &[Block], place: Place, loose: bool) -> String {
    let mut out = String::new();
    let mut prev: Option<&Block> = None;
    for block in list {
        let text = block_text(block, place);
        if text.is_empty() {
            continue; // an empty paragraph has no Markdown: blank lines are its only trace, and they separate anyway
        }
        if let Some(prev) = prev {
            out.push_str(if loose || !tight_after(prev, block) {
                "\n\n"
            } else {
                "\n"
            });
        }
        out.push_str(&text);
        prev = Some(block);
    }
    out
}

/// Whether `next` can start on the line after `prev` in a tight list item without changing its meaning.
fn tight_after(prev: &Block, next: &Block) -> bool {
    match prev {
        Block::Heading { .. } | Block::Code { .. } | Block::Rule => true,
        Block::Paragraph(_) => match next {
            Block::Heading { .. } | Block::Code { .. } | Block::Quote(_) | Block::Rule => true,
            // A numbered list interrupts a paragraph only when it starts at 1.
            Block::List(list) => !list.ordered || list.start == 1,
            Block::Paragraph(_) | Block::Raw(_) | Block::Table { .. } => false,
        },
        Block::Quote(_) | Block::List(_) | Block::Raw(_) | Block::Table { .. } => false,
    }
}

fn block_text(block: &Block, place: Place) -> String {
    match block {
        Block::Paragraph(runs) => paragraph(runs),
        Block::Heading { level, runs } => heading(*level, runs),
        Block::Quote(children) => {
            let body = blocks(children, Place::Nested, true);
            if body.is_empty() {
                ">".to_string()
            } else {
                prefix_lines(&body, |_| "> ".to_string(), ">")
            }
        }
        Block::List(list) => list_text(list),
        Block::Code { info, text } => code(info, text),
        Block::Rule => if place == Place::Top { "---" } else { "***" }.to_string(),
        Block::Raw(text) | Block::Table { source: text, .. } => text.clone(),
    }
}

fn paragraph(runs: &[Run]) -> String {
    close_line(inline(runs, true))
}

/// Spaces at the start of a heading's text are dropped by the reader (they follow the marker), so they are written as a
/// character reference.
fn open_line(text: &str) -> String {
    let spaces = text.len() - text.trim_start_matches(' ').len();
    let mut out = "&#32;".repeat(spaces);
    out.push_str(&text[spaces..]);
    out
}

/// Spaces at the end of a block are dropped by the reader, so they are written as a character reference.
fn close_line(mut text: String) -> String {
    let spaces = text.len() - text.trim_end_matches(' ').len();
    text.truncate(text.len() - spaces);
    for _ in 0..spaces {
        text.push_str("&#32;");
    }
    text
}

fn heading(level: u8, runs: &[Run]) -> String {
    let marker = "#".repeat(usize::from(level.clamp(1, 6)));
    let text = close_line(open_line(&inline(runs, false)));
    if text.is_empty() {
        return marker;
    }
    // A closing run of `#` would end the heading early: escape the last one.
    let text = match text.strip_suffix('#') {
        Some(rest) => format!("{rest}\\#"),
        None => text,
    };
    format!("{marker} {text}")
}

/// Writes a list: one item after another, each marker followed by the item's blocks indented under it. A list is
/// written loose when it is loose or when one of its items needs a blank line between two blocks (a second paragraph
/// after a heading, say): read back, that blank line makes the list loose, so writing it loose from the start keeps the
/// text the same on every round.
fn list_text(list: &List) -> String {
    let loose = list.loose || list.items.iter().any(|item| needs_blank_line(&item.blocks));
    let items: Vec<String> = list
        .items
        .iter()
        .enumerate()
        .map(|(index, item)| item_text(list, index, item, loose))
        .collect();
    items.join(if loose { "\n\n" } else { "\n" })
}

/// Whether two neighbouring blocks of an item (both with text) cannot sit on consecutive lines.
fn needs_blank_line(blocks: &[Block]) -> bool {
    let texts: Vec<&Block> = blocks
        .iter()
        .filter(|block| block.text().is_none_or(|text| !text.is_empty()))
        .collect();
    texts.windows(2).any(|pair| !tight_after(pair[0], pair[1]))
}

fn item_text(list: &List, index: usize, item: &Item, loose: bool) -> String {
    let marker = if list.ordered {
        format!("{}. ", list.start + index as u64)
    } else {
        "- ".to_string()
    };
    let task = match item.task {
        Some(true) => "[x] ",
        Some(false) => "[ ] ",
        None => "",
    };
    let body = blocks(&item.blocks, Place::Nested, loose);
    let first = format!("{marker}{task}");
    if body.is_empty() {
        return first.trim_end().to_string();
    }
    let indent = " ".repeat(marker.len());
    prefix_lines(
        &body,
        |first_line| if first_line { first.clone() } else { indent.clone() },
        "",
    )
}

/// Puts a prefix on every line of `text`: `prefix(true)` for the first line, `prefix(false)` for the others, and
/// `blank` on an empty line (a quote keeps `>` there, a list item leaves it empty).
fn prefix_lines(text: &str, prefix: impl Fn(bool) -> String, blank: &str) -> String {
    let mut out = String::new();
    for (index, line) in text.split('\n').enumerate() {
        if index > 0 {
            out.push('\n');
        }
        if line.is_empty() {
            out.push_str(blank);
        } else {
            out.push_str(&prefix(index == 0));
            out.push_str(line);
        }
    }
    out
}

/// A fenced block: the fence is longer than any run of its marker inside the text, so the text cannot close it.
fn code(info: &str, text: &str) -> String {
    let marker = if info.contains('`') { '~' } else { '`' };
    let fence = marker.to_string().repeat(3.max(longest_run(text, marker) + 1));
    if text.is_empty() {
        format!("{fence}{info}\n{fence}")
    } else {
        format!("{fence}{info}\n{text}\n{fence}")
    }
}

fn longest_run(text: &str, marker: char) -> usize {
    let (mut longest, mut current) = (0, 0);
    for ch in text.chars() {
        current = if ch == marker { current + 1 } else { 0 };
        longest = longest.max(current);
    }
    longest
}

/// The inline Markdown of a run list. `paragraph` is true when the text starts a block (so a line may need escaping
/// as a marker).
fn inline(runs: &[Run], paragraph: bool) -> String {
    let mut out = String::new();
    let mut line_start = paragraph;
    for (index, run) in runs.iter().enumerate() {
        if run.verbatim {
            out.push_str(&run.text);
            line_start = false;
            continue;
        }
        let before = out.chars().last();
        let after = runs.get(index + 1).and_then(|next| next.text.chars().next());
        let mut text = rendered(run, line_start, before, after);
        // A delimiter that starts right after the same character reads as one longer delimiter: the run stays plain.
        if before.is_some_and(|last| MARKERS.contains(&last) && text.starts_with(last)) {
            text = escape(&run.text, line_start);
        }
        if run.text.ends_with('\n') {
            line_start = true;
        } else if !run.text.is_empty() {
            line_start = false;
        }
        out.push_str(&text);
    }
    out
}

/// The characters delimiters are made of (a run starting with one of them after the same one would merge with it).
const MARKERS: [char; 4] = ['*', '_', '~', '`'];

/// One run as Markdown. Emphasis the reader would not open or close is dropped (its text stays); code and links stay.
fn rendered(run: &Run, line_start: bool, before: Option<char>, after: Option<char>) -> String {
    if run.marks == Marks::default() {
        return escape(&run.text, line_start);
    }
    // What the emphasis would wrap: the text with its code and link, as the reader sees its first and last characters.
    let outer = Run {
        marks: Marks {
            bold: false,
            italic: false,
            strike: false,
            ..run.marks.clone()
        },
        ..run.clone()
    };
    let body = if outer.marks == Marks::default() {
        escape(&outer.text, line_start)
    } else {
        marked(&outer)
    };
    let emphasis = run.marks.bold || run.marks.italic || run.marks.strike;
    if emphasis && flanks(body.trim_matches(' '), before, after) {
        marked(run)
    } else {
        body
    }
}

/// Whether emphasis around `body` reads back: a delimiter that touches punctuation on one side and a letter or digit on
/// the other is neither an opening nor a closing one in Markdown.
fn flanks(body: &str, before: Option<char>, after: Option<char>) -> bool {
    let is_word = |c: char| c.is_alphanumeric();
    let is_punct = |c: char| !c.is_alphanumeric() && !c.is_whitespace();
    let starts_punct = body.chars().next().is_some_and(is_punct);
    let ends_punct = body.chars().last().is_some_and(is_punct);
    !((starts_punct && before.is_some_and(is_word)) || (ends_punct && after.is_some_and(is_word)))
}

/// A run with marks: its text is wrapped in the markers (code innermost, the link outermost). Whitespace at the edges
/// moves outside the markers, since Markdown does not open or close emphasis next to a space.
fn marked(run: &Run) -> String {
    let marks = &run.marks;
    let mut inner = if marks.code {
        code_span(&run.text)
    } else {
        escape(&run.text, false)
    };
    if marks.bold {
        inner = wrap_edges(&inner, "**");
    }
    if marks.italic {
        inner = wrap_edges(&inner, "*");
    }
    if marks.strike {
        inner = wrap_edges(&inner, "~~");
    }
    match &marks.link {
        Some(link) => format!("[{inner}]({})", link_destination(link)),
        None => inner,
    }
}

/// Wraps `inner` in `marker`, leaving its leading and trailing spaces outside the markers. Text that is only spaces
/// is left as it is.
fn wrap_edges(inner: &str, marker: &str) -> String {
    let trimmed_start = inner.trim_start_matches(' ');
    let lead = &inner[..inner.len() - trimmed_start.len()];
    let body = trimmed_start.trim_end_matches(' ');
    if body.is_empty() {
        return inner.to_string();
    }
    let tail = &trimmed_start[body.len()..];
    format!("{lead}{marker}{body}{marker}{tail}")
}

/// Inline code: the backtick fence is longer than any run inside. The text is padded with one space on each side when it
/// starts or ends with a backtick or a space, since the reader strips one space from each side of such a span.
fn code_span(text: &str) -> String {
    let fence = "`".repeat(longest_run(text, '`') + 1);
    // The reader strips one space from each side only when the content is not all spaces, so spaces-only text stays as it is.
    let all_spaces = text.bytes().all(|b| b == b' ');
    let pad = if !all_spaces && (text.starts_with(['`', ' ']) || text.ends_with(['`', ' '])) {
        " "
    } else {
        ""
    };
    format!("{fence}{pad}{text}{pad}{fence}")
}

/// A link's destination and optional title, in the form that reads back to the same URL (`<...>` when the URL has
/// spaces or brackets).
fn link_destination(link: &crate::model::Link) -> String {
    let url = if link
        .url
        .chars()
        .any(|c| c.is_whitespace() || matches!(c, '(' | ')' | '<' | '>' | '\\'))
        || link.url.is_empty()
    {
        let mut escaped = String::from("<");
        for ch in link.url.chars() {
            if matches!(ch, '<' | '>' | '\\') {
                escaped.push('\\');
            }
            escaped.push(ch);
        }
        escaped.push('>');
        escaped
    } else {
        link.url.clone()
    };
    if link.title.is_empty() {
        url
    } else {
        let title = link.title.replace('\\', "\\\\").replace('"', "\\\"");
        format!("{url} \"{title}\"")
    }
}

/// Escapes text for a paragraph. `line_start` is true where the text begins a line, which is where a block marker
/// (`#`, `>`, `-`, `+`, `=`, `1.`) would change its meaning. A hard break starts a new line too.
fn escape(text: &str, line_start: bool) -> String {
    let mut out = String::with_capacity(text.len() + 4);
    let mut begins = line_start; // the next character starts a line
    let mut head = line_start; // only digits have come since the line started
    let mut digits = 0usize;
    for (index, ch) in text.char_indices() {
        if ch == '\n' {
            out.push_str("  \n");
            begins = true;
            head = true;
            digits = 0;
            continue;
        }
        let rest = &text[index..];
        // A space the reader would drop (at a line's start or before its break) is written as a character reference.
        if ch == ' ' && (begins || rest[1..].starts_with('\n')) {
            out.push_str("&#32;");
            begins = false;
            head = false;
            continue;
        }
        let escaped = match ch {
            '\\' | '`' | '*' | '_' | '[' | ']' | '<' | '&' | '~' => true,
            '>' => begins,
            '#' => begins && heading_marker(rest),
            '-' | '+' => begins && ends_marker(&rest[1..]),
            '=' => begins && rest.trim_end().bytes().all(|b| b == b'='),
            '.' | ')' => head && digits > 0 && ends_marker(&rest[1..]),
            _ => false,
        };
        if escaped {
            out.push('\\');
        }
        out.push(ch);
        if head && ch.is_ascii_digit() {
            digits += 1;
        } else {
            head = false;
        }
        begins = false;
    }
    out
}

/// Whether `rest` (starting at a `#`) opens an ATX heading: one to six `#`, then a space or the end of the line.
fn heading_marker(rest: &str) -> bool {
    let hashes = rest.bytes().take_while(|b| *b == b'#').count();
    (1..=6).contains(&hashes) && ends_marker(&rest[hashes..])
}

/// Whether what follows a list or heading marker ends it: a space, a tab or the end of the line.
fn ends_marker(after: &str) -> bool {
    after.is_empty() || after.starts_with([' ', '\t'])
}
