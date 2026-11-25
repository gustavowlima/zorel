// Replies and messages as markdown (spec 019 T029, spec 022 Phase 3). zorel-markdown reads a text into blocks
// (paragraphs, headings, lists, quotes, code, tables, rules), and they are drawn here with GPUI text runs. Raw HTML is
// never rendered (shown as text), and a link opens only when it is http(s) or mailto (research R4.5). A finished text is
// read once (the chat keeps its blocks); a streaming reply is read by zorel-markdown's `Stream`, which reads only its open
// block again, and is drawn from the stream's blocks (screens/chat/live.rs).
// ponytail: finished texts are read on the UI thread (a message is a few KB, well under a frame). Syntax colours for code
// blocks (tree-sitter) come later.
use std::{ops::Range, rc::Rc};

use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;
use zorel_markdown::{List, Run};

use crate::ui::type_scale::{Step, TypeStep};
use crate::ui::{icon, space};
use crate::{
    theme::{self, tokens},
    ui::code::code_block,
};

pub use zorel_markdown::Block;

/// Reads a finished text into blocks. A streamed reply reads through `zorel_markdown::Stream` instead.
pub fn parse(source: &str) -> Vec<Block> {
    zorel_markdown::parse(source).blocks
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Mark {
    Strong,
    Emphasis,
    Strike,
    Code,
    Link(usize), // index into Inline::links
}

/// One pixel: the rules, the table lines, a link's underline and a strikethrough. A line's weight is not a scale.
fn hairline() -> Pixels {
    px(1.)
}

/// A run of text with its marks and links (what one paragraph, heading or list item holds).
#[derive(Default, Debug, PartialEq)]
struct Inline {
    text: String,
    marks: Vec<(Range<usize>, Mark)>,
    links: Vec<String>,
}

impl Inline {
    /// The text of a run list, each run's marks as ranges of it. Verbatim runs (source kept as written) carry none.
    fn of(runs: &[Run]) -> Self {
        let mut inline = Self::default();
        for run in runs {
            // An image shows its alt text with its run's marks, as the text a reader sees; other verbatim runs (inline
            // HTML, a footnote reference) show their source and carry no marks.
            let shown = run.alt.as_deref().unwrap_or(&run.text);
            let start = inline.text.len();
            inline.text.push_str(shown);
            if (run.verbatim && run.alt.is_none()) || shown.is_empty() {
                continue;
            }
            let range = start..inline.text.len();
            let marks = &run.marks;
            if marks.bold {
                inline.marks.push((range.clone(), Mark::Strong));
            }
            if marks.italic {
                inline.marks.push((range.clone(), Mark::Emphasis));
            }
            if marks.strike {
                inline.marks.push((range.clone(), Mark::Strike));
            }
            if marks.code {
                inline.marks.push((range.clone(), Mark::Code));
            }
            if let Some(link) = &marks.link {
                inline.links.push(link.url.clone());
                inline.marks.push((range, Mark::Link(inline.links.len() - 1)));
            }
        }
        inline
    }

    /// Plain text: a block the editor does not model, shown as its source.
    fn plain(text: &str) -> Self {
        Self {
            text: text.to_string(),
            ..Self::default()
        }
    }
}

/// Draws parsed blocks; `id` keeps each block's element id stable across renders.
pub fn render(id: &str, blocks: &[Block], window: &Window) -> Div {
    render_with(id, blocks, None, window)
}

/// `render`, with the agents its text may mention.
pub fn render_with(id: &str, blocks: &[Block], mentions: Option<&Mentions>, window: &Window) -> Div {
    let p = theme::palette(window);
    let mut column = div().flex().flex_col().gap(px(space::X2)).text_color(p.text);
    for (i, block) in blocks.iter().enumerate() {
        column = column.child(block_view(&format!("{id}-{i}"), block, p, mentions));
    }
    column
}

/// One block as the text draws it. `key` is the block's element id, and nested blocks take keys from it.
fn block_view(key: &str, block: &Block, p: &tokens::Palette, mentions: Option<&Mentions>) -> AnyElement {
    match block {
        Block::Paragraph(runs) => div()
            .min_w_0()
            .child(inline(key, &Inline::of(runs), p, mentions))
            .into_any_element(),
        Block::Heading { level, runs } => div()
            .type_size(match level {
                1 => Step::Title,
                2 => Step::Lead,
                _ => Step::Body,
            })
            .font_weight(FontWeight::SEMIBOLD)
            .child(inline(key, &Inline::of(runs), p, mentions))
            .into_any_element(),
        Block::List(list) => list_view(key, list, p, mentions).into_any_element(),
        Block::Quote(children) => div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .border_l_2()
            .border_color(p.border_strong)
            .pl(px(space::X2_5))
            .text_color(p.text_secondary)
            .children(
                children
                    .iter()
                    .enumerate()
                    .map(|(i, child)| block_view(&format!("{key}.{i}"), child, p, mentions)),
            )
            .into_any_element(),
        Block::Code { info, text } => code_block(key, p, info, text.clone()).into_any_element(),
        Block::Table { header, rows, .. } => table(key, header, rows, p, mentions).into_any_element(),
        Block::Rule => div().h(hairline()).bg(p.border).into_any_element(),
        // Markdown the chat does not model (HTML, a footnote) is text, as written.
        Block::Raw(text) => div()
            .min_w_0()
            .child(inline(key, &Inline::plain(text), p, mentions))
            .into_any_element(),
    }
}

/// A list: each item's marker (a bullet, its number, or a task's box) beside the item's blocks. A nested list is one of
/// those blocks, so it sits under its parent item.
fn list_view(key: &str, list: &List, p: &tokens::Palette, mentions: Option<&Mentions>) -> Div {
    div()
        .flex()
        .flex_col()
        .gap(px(space::X2))
        .children(list.items.iter().enumerate().map(|(n, item)| {
            let item_key = format!("{key}.{n}");
            let marker = match item.task {
                Some(true) => "☑".to_string(),
                Some(false) => "☐".to_string(),
                None if list.ordered => format!("{}.", list.start + n as u64),
                None => "•".to_string(),
            };
            div()
                .flex()
                .gap(px(space::X1_5))
                .child(div().flex_none().text_color(p.text_muted).child(marker))
                // min_w_0: a flex child is as wide as its text otherwise, and the line never wraps.
                .child(
                    div().flex_1().min_w_0().flex().flex_col().gap(px(space::X2)).children(
                        item.blocks
                            .iter()
                            .enumerate()
                            .map(|(i, block)| block_view(&format!("{item_key}.{i}"), block, p, mentions)),
                    ),
                )
        }))
}

/// Only web and mail links open (research R4.5).
fn safe_link(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    lower.starts_with("https://") || lower.starts_with("http://") || lower.starts_with("mailto:")
}

/// The chat a task link names: `#/chat/<id>`, the link a teammate's report gives its task (it opens in the task drawer).
fn task_of(url: &str) -> Option<String> {
    let id = url.trim().strip_prefix("#/chat/")?;
    (!id.is_empty() && id.chars().all(|c| c.is_alphanumeric() || c == '-' || c == '_')).then(|| id.to_string())
}

/// What a chat's text may name: the agents it may mention (`@handle`, each drawn in its colour, a click opens it), and
/// the task a link to `#/chat/<id>` opens in the chat's task drawer, drawn as a chip named after the task.
pub struct Mentions {
    pub people: Vec<Person>,
    pub open: OpenMention,
    pub open_task: OpenMention,
    /// The chats' titles by id (a task's name comes from its chat).
    pub task_titles: Rc<Vec<(String, String)>>,
}

/// A task's name for its chip: its title without the "Who: " a teammate's title starts with (the web's chip).
fn task_name(title: &str) -> &str {
    match title.split_once(':') {
        Some((head, rest)) if !head.is_empty() => rest.trim_start(),
        _ => title,
    }
}

/// An agent a text may mention.
pub struct Person {
    /// Its handle, lowercase, without the @.
    pub handle: String,
    pub id: String,
    pub name: String,
    /// Its face's tone, and the hue its name is drawn in.
    pub tone: usize,
    pub hue: Rgba,
}

/// Where a mention's face sits: room no line breaks inside, ahead of the name.
/// A chip's inner padding (start and end) and the face's room (two figure spaces) with a gap before the name:
/// all non-breaking, so the chip stays on one line.
const CHIP_PAD: &str = "\u{202F}\u{202F}";
const FACE_ROOM: &str = "\u{2007}\u{2007}\u{202F}\u{202F}";
const MENTION_FACE: f32 = 16.;

type OpenMention = Rc<dyn Fn(String, &mut Window, &mut App) + 'static>;

// ponytail: inline code keeps the body font, in a pill (a per-run font family isn't a GPUI highlight).
fn inline(id: &str, text: &Inline, p: &tokens::Palette, mentions: Option<&Mentions>) -> AnyElement {
    let id = SharedString::from(id);
    let style = |mark: &Mark| match mark {
        Mark::Strong => HighlightStyle {
            font_weight: Some(FontWeight::SEMIBOLD),
            ..Default::default()
        },
        Mark::Emphasis => HighlightStyle {
            font_style: Some(FontStyle::Italic),
            ..Default::default()
        },
        Mark::Strike => HighlightStyle {
            strikethrough: Some(StrikethroughStyle {
                thickness: hairline(),
                color: None,
            }),
            ..Default::default()
        },
        Mark::Code => HighlightStyle::default(), // drawn as a pill below
        Mark::Link(_) => HighlightStyle {
            color: Some(p.text.into()),
            underline: Some(UnderlineStyle {
                thickness: hairline(),
                color: Some(p.text_muted.into()),
                wavy: false,
            }),
            ..Default::default()
        },
    };
    let mut highlights: Vec<(Range<usize>, HighlightStyle)> =
        text.marks.iter().map(|(r, m)| (r.clone(), style(m))).collect();
    let mut links: Vec<(Range<usize>, crate::ui::Action)> = text
        .marks
        .iter()
        .filter_map(|(r, m)| match m {
            Mark::Link(i) => Some((r.clone(), text.links[*i].clone())),
            _ => None,
        })
        .filter_map(|(r, url)| {
            let open: crate::ui::Action = if safe_link(&url) {
                Rc::new(move |_, cx| cx.open_url(&url))
            } else {
                let (open_task, id) = (mentions?.open_task.clone(), task_of(&url)?);
                Rc::new(move |window, cx| open_task(id.clone(), window, cx))
            };
            Some((r, open))
        })
        .collect();
    // Two swaps in the text, so the other marks move with them: a mention of a known agent ("@handle", or a code span
    // that is only "@handle": models often quote handles) reads as the agent (its face, its name in its colour, a
    // click opens it); any other code span is a soft rounded pill (padding inside, the control wash).
    enum Swap<'a> {
        Mention(&'a Person),
        Code,
        /// A task link: its chat's id, and the chip's label ("Task: name").
        Task {
            id: String,
            label: String,
        },
    }
    // A task link (with mentions) is a chip, so the text it covers is the chip's: no mention or code span inside it.
    let tasks: Vec<(Range<usize>, String)> = match mentions {
        Some(_) => text
            .marks
            .iter()
            .filter_map(|(r, m)| match m {
                Mark::Link(i) => task_of(&text.links[*i]).map(|id| (r.clone(), id)),
                _ => None,
            })
            .collect(),
        None => Vec::new(),
    };
    let in_task = |r: &Range<usize>| tasks.iter().any(|(t, _)| r.start < t.end && t.start < r.end);
    let codes: Vec<Range<usize>> = text
        .marks
        .iter()
        .filter(|(r, k)| matches!(k, Mark::Code) && !in_task(r))
        .map(|(r, _)| r.clone())
        .collect();
    let known = |handle: &str| mentions.and_then(|m| m.people.iter().find(|p| p.handle == handle.to_lowercase()));
    let mut found: Vec<(Range<usize>, Swap)> = mention_ranges(&text.text)
        .into_iter()
        .filter(|(r, _)| !in_task(r) && !codes.iter().any(|c| c.start < r.end && r.start < c.end))
        .filter_map(|(r, handle)| known(&handle).map(|p| (r, Swap::Mention(p))))
        .collect();
    for c in &codes {
        let inner = text.text[c.clone()].trim();
        let quoted = inner.strip_prefix('@').and_then(known);
        found.push((c.clone(), quoted.map_or(Swap::Code, Swap::Mention)));
    }
    for (r, id) in tasks {
        let label = task_label(mentions, &id);
        found.push((r, Swap::Task { id, label }));
    }
    found.sort_by_key(|(r, _)| r.start);
    let mut shown = text.text.clone();
    let mut faces: Vec<(usize, AnyElement)> = Vec::new();
    let mut chips: Vec<(Range<usize>, Hsla)> = Vec::new();
    if !found.is_empty() {
        let size = |r: &Range<usize>, swap: &Swap| match swap {
            Swap::Mention(person) => 2 * CHIP_PAD.len() + FACE_ROOM.len() + person.name.len(),
            Swap::Code => 2 * CHIP_PAD.len() + r.len(),
            Swap::Task { label, .. } => 2 * CHIP_PAD.len() + FACE_ROOM.len() + label.len(),
        };
        // Old offset → new: shifted by the swaps before it; inside one, to its end.
        let swaps: Vec<(Range<usize>, usize)> = found.iter().map(|(r, w)| (r.clone(), size(r, w))).collect();
        let map = |o: usize| -> usize {
            let mut delta: isize = 0;
            for (r, len) in &swaps {
                if r.end <= o {
                    delta += *len as isize - r.len() as isize;
                } else if r.start < o {
                    return (r.start as isize + delta) as usize + len;
                }
            }
            (o as isize + delta) as usize
        };
        let overlaps = |a: &Range<usize>| found.iter().any(|(r, _)| a.start < r.end && r.start < a.end);
        highlights = highlights
            .into_iter()
            .filter(|(r, _)| !overlaps(r))
            .map(|(r, h)| (map(r.start)..map(r.end), h))
            .collect();
        links = links
            .into_iter()
            .filter(|(r, _)| !overlaps(r))
            .map(|(r, a)| (map(r.start)..map(r.end), a))
            .collect();
        let mut out = String::new();
        let mut at = 0;
        for (r, swap) in &found {
            out.push_str(&text.text[at..r.start]);
            let start = out.len();
            out.push_str(CHIP_PAD);
            match swap {
                Swap::Mention(person) => {
                    let face_at = out.len();
                    out.push_str(FACE_ROOM);
                    let name_at = out.len();
                    out.push_str(&person.name);
                    out.push_str(CHIP_PAD);
                    chips.push((start..out.len(), crate::ui::motion::fade(person.hue, 0.14).into()));
                    highlights.push((
                        name_at..out.len(),
                        HighlightStyle {
                            color: Some(person.hue.into()),
                            font_weight: Some(FontWeight::SEMIBOLD),
                            ..Default::default()
                        },
                    ));
                    if let Some(m) = mentions {
                        let (open, agent) = (m.open.clone(), person.id.clone());
                        links.push((
                            start..out.len(),
                            Rc::new(move |window, cx| open(agent.clone(), window, cx)),
                        ));
                    }
                    faces.push((
                        face_at,
                        crate::ui::face::AgentFace::new(SharedString::from(format!("{id}-m{start}")), person.tone)
                            .size(MENTION_FACE)
                            .into_any_element(),
                    ));
                }
                Swap::Code => {
                    let code_at = out.len();
                    out.push_str(&text.text[r.clone()]);
                    highlights.push((
                        code_at..out.len(),
                        HighlightStyle {
                            color: Some(p.text_secondary.into()),
                            ..Default::default()
                        },
                    ));
                    out.push_str(CHIP_PAD);
                    chips.push((start..out.len(), p.bg_control.into()));
                }
                Swap::Task { id, label } => {
                    let icon_at = out.len();
                    out.push_str(FACE_ROOM);
                    let label_at = out.len();
                    out.push_str(label);
                    out.push_str(CHIP_PAD);
                    chips.push((start..out.len(), p.bg_raised.into()));
                    highlights.push((
                        label_at..out.len(),
                        HighlightStyle {
                            color: Some(p.text_secondary.into()),
                            font_weight: Some(FontWeight::MEDIUM),
                            ..Default::default()
                        },
                    ));
                    if let Some(m) = mentions {
                        let (open, id) = (m.open_task.clone(), id.clone());
                        links.push((
                            start..out.len(),
                            Rc::new(move |window, cx| open(id.clone(), window, cx)),
                        ));
                    }
                    faces.push((
                        icon_at,
                        icon::icon(IconName::ExternalLink, icon::SM)
                            .text_color(p.text_muted)
                            .into_any_element(),
                    ));
                }
            }
            at = r.end;
        }
        out.push_str(&text.text[at..]);
        shown = out;
        highlights.sort_by_key(|(r, _)| r.start);
    }
    // Selectable (drag, double-click, ⌘C), its marks kept; links and mentions act on a click. The wrapper is the text's
    // handle for the UI tests, which click at a point of it.
    let text =
        crate::ui::selectable::Selectable::new(id.clone(), shown, highlights, crate::ui::motion::fade(p.accent, 0.35))
            .links(links)
            .inline(faces)
            .chips(chips);
    div()
        .id(SharedString::from(format!("{id}-text")))
        .test_support()
        .child(text)
        .into_any_element()
}

/// The label of a task chip: "Task: name" when the task's chat is known here, else "Open the task".
fn task_label(mentions: Option<&Mentions>, id: &str) -> String {
    match mentions.and_then(|m| m.task_titles.iter().find(|(known, _)| known == id)) {
        Some((_, title)) => t!("task.openNamed", title = task_name(title)).into_owned(),
        None => t!("task.open").into_owned(),
    }
}

/// A table, frameless: hairlines under the header and between rows, bold header, 12px cells; each column's share
/// of the width follows its longest cell (a short column stays narrow, prose takes the rest), never below a floor;
/// past the floors it scrolls sideways.
fn table(
    key: &str,
    header: &[Vec<Run>],
    rows: &[Vec<Vec<Run>>],
    p: &tokens::Palette,
    mentions: Option<&Mentions>,
) -> Div {
    const PAD: f32 = 12.;
    const MIN_COL: f32 = 96.;
    let header: Vec<Inline> = header.iter().map(|cell| Inline::of(cell)).collect();
    let rows: Vec<Vec<Inline>> = rows
        .iter()
        .map(|row| row.iter().map(|cell| Inline::of(cell)).collect())
        .collect();
    let has_header = !header.is_empty();
    let all: Vec<&[Inline]> = std::iter::once(header.as_slice())
        .filter(|h| !h.is_empty())
        .chain(rows.iter().map(Vec::as_slice))
        .collect();
    let cols = all.iter().map(|r| r.len()).max().unwrap_or(0);
    let share: Vec<f32> = (0..cols)
        .map(|c| {
            all.iter()
                .filter_map(|r| r.get(c))
                .map(|cell| cell.text.chars().count())
                .max()
                .unwrap_or(0)
                .clamp(4, 80) as f32
        })
        .collect();
    let mut body = div().flex().flex_col().w_full().min_w(px(MIN_COL * cols as f32));
    for (r, row) in all.iter().enumerate() {
        if r > 0 {
            body = body.child(div().flex_none().h(hairline()).w_full().bg(p.border));
        }
        body = body.child(div().flex().children((0..cols).map(|c| {
            div()
                .flex_grow(share[c])
                .flex_shrink(share[c])
                .flex_basis(px(0.))
                .min_w(px(MIN_COL))
                .overflow_hidden()
                .px(px(PAD))
                .py(px(PAD * 0.66))
                .when(has_header && r == 0, |d| d.font_weight(FontWeight::SEMIBOLD))
                .children(
                    row.get(c)
                        .map(|cell| inline(&format!("{key}-{r}-{c}"), cell, p, mentions)),
                )
        })));
    }
    div().w_full().child(
        div()
            .id(SharedString::from(format!("{key}-table")))
            .w_full()
            .overflow_x_scroll()
            .child(body),
    )
}

/// Every `@handle` in a text (at a word's start): its byte range and the handle, lowercase.
fn mention_ranges(text: &str) -> Vec<(Range<usize>, String)> {
    let mut out = Vec::new();
    let mut prev: Option<char> = None;
    let mut it = text.char_indices().peekable();
    while let Some((i, c)) = it.next() {
        if c == '@' && !prev.is_some_and(|p| p.is_alphanumeric()) {
            let mut end = i + 1;
            while let Some(&(j, d)) = it.peek() {
                if d.is_alphanumeric() || d == '-' || d == '_' {
                    end = j + d.len_utf8();
                    it.next();
                } else {
                    break;
                }
            }
            let raw = text[i + 1..end].trim_end_matches('-');
            if !raw.is_empty() {
                out.push((i..i + 1 + raw.len(), raw.to_lowercase()));
            }
            prev = text[..end].chars().last();
            continue;
        }
        prev = Some(c);
    }
    out
}

#[cfg(test)]
mod tests {
    use zorel_markdown::Block;

    use super::{Inline, Mark, mention_ranges, parse, safe_link, task_name, task_of};
    // not `*`: gpui_kit's glob brings its own `test` attribute

    #[test]
    fn blocks_marks_and_links() {
        let blocks = parse(
            "# Title\n\nSome **bold** and `code` with [a link](https://x.dev).\n\n- one\n- two\n\n```rust\nfn main() {}\n```\n",
        );
        assert!(matches!(&blocks[0], Block::Heading { level: 1, runs } if Inline::of(runs).text == "Title"));
        let Block::Paragraph(runs) = &blocks[1] else {
            panic!("{blocks:?}")
        };
        let p = Inline::of(runs);
        assert_eq!(p.text, "Some bold and code with a link.");
        assert_eq!(p.links, vec!["https://x.dev"]);
        assert!(p.marks.contains(&(5..9, Mark::Strong)));
        assert!(matches!(&blocks[2], Block::List(list) if list.items.len() == 2));
        assert!(matches!(&blocks[3], Block::Code { info, text } if info == "rust" && text == "fn main() {}"));
    }

    #[test]
    fn a_table_keeps_its_cells() {
        let blocks = parse("| A | B |\n|---|---|\n| one | **two** |\n");
        let Block::Table { header, rows, .. } = &blocks[0] else {
            panic!("{blocks:?}")
        };
        assert_eq!(
            header.iter().map(|c| Inline::of(c).text).collect::<Vec<_>>(),
            ["A", "B"]
        );
        assert_eq!(Inline::of(&rows[0][1]).text, "two");
    }

    #[test]
    fn mentions_are_found_at_word_starts() {
        let found = mention_ranges("Ask @Plano, then @dev-ops. mail a@b.c");
        let handles: Vec<&str> = found.iter().map(|(_, h)| h.as_str()).collect();
        assert_eq!(handles, ["plano", "dev-ops"]);
        assert_eq!(&"Ask @Plano, then @dev-ops. mail a@b.c"[found[0].0.clone()], "@Plano");
    }

    #[test]
    fn a_nested_list_keeps_its_parent_item() {
        let blocks = parse("- one\n- two\n  - nested\n- three\n");
        let Block::List(list) = &blocks[0] else {
            panic!("{blocks:?}")
        };
        assert_eq!(list.items.len(), 3);
        let second = &list.items[1].blocks;
        assert!(matches!(&second[0], Block::Paragraph(runs) if Inline::of(runs).text == "two"));
        assert!(matches!(&second[1], Block::List(nested) if nested.items.len() == 1));
    }

    #[test]
    fn a_task_item_keeps_its_box() {
        let blocks = parse("- [x] done\n- [ ] open\n");
        let Block::List(list) = &blocks[0] else {
            panic!("{blocks:?}")
        };
        assert_eq!(
            list.items.iter().map(|i| i.task).collect::<Vec<_>>(),
            [Some(true), Some(false)]
        );
    }

    #[test]
    fn a_task_link_names_its_chat_and_is_no_web_link() {
        assert_eq!(task_of("#/chat/abc-1_2"), Some("abc-1_2".to_string()));
        assert_eq!(task_of("#/chat/"), None);
        assert_eq!(task_of("#/chat/a b"), None, "an id is letters, digits, - and _");
        assert_eq!(task_of("https://x.dev"), None);
        assert!(
            !safe_link("#/chat/abc-1"),
            "a task opens in the drawer, not in a browser"
        );
    }

    #[test]
    fn html_is_text_and_unsafe_links_stay_shut() {
        // A line that opens with a tag is an HTML block: kept as its source and drawn as text.
        let blocks = parse("<script>alert(1)</script> hi");
        assert!(
            matches!(&blocks[0], Block::Raw(raw) if raw.contains("<script>")),
            "{blocks:?}"
        );
        let blocks = parse("a <b>x</b> hi");
        let Block::Paragraph(runs) = &blocks[0] else {
            panic!("{blocks:?}")
        };
        assert!(Inline::of(runs).text.contains("<b>"));
        assert!(!safe_link("javascript:alert(1)"));
        assert!(!safe_link("file:///etc/passwd"));
        assert!(safe_link("https://zorel.dev") && safe_link("mailto:a@b.c"));
    }

    #[test]
    fn a_code_span_inside_a_link_keeps_its_marks_and_strike_is_a_mark() {
        let blocks = parse("~~gone~~ and [`x`](https://a.dev)\n");
        let Block::Paragraph(runs) = &blocks[0] else {
            panic!("{blocks:?}")
        };
        let p = Inline::of(runs);
        assert_eq!(p.text, "gone and x");
        assert!(
            p.marks.contains(&(0..4, Mark::Strike)),
            "the struck text is a strike mark"
        );
        assert!(p.marks.iter().any(|(r, m)| *m == Mark::Code && r.start == 9));
        assert_eq!(p.links, ["https://a.dev"]);
    }

    /// An image shows its alt text in the reply (as the old renderer did), not its source. Alt text is plain (CommonMark):
    /// the emphasis inside it reads as its words, and a verbatim run carries no marks of its own.
    #[test]
    fn an_image_shows_its_alt_text_not_its_source() {
        let blocks = parse("A ![the *logo*](logo.png) and ![x](y.png)\n");
        let Block::Paragraph(runs) = &blocks[0] else {
            panic!("{blocks:?}")
        };
        let p = Inline::of(runs);
        assert_eq!(p.text, "A the logo and x", "the alt text is shown, not the source");
        assert!(p.marks.is_empty(), "{:?}", p.marks);
    }

    #[test]
    fn a_task_chip_is_named_after_its_task_or_says_open_the_task() {
        let open: super::OpenMention = std::rc::Rc::new(|_, _, _| {});
        let mentions = super::Mentions {
            people: Vec::new(),
            open: open.clone(),
            open_task: open,
            task_titles: std::rc::Rc::new(vec![("child-1".to_string(), "Plan: write the summary".to_string())]),
        };
        assert_eq!(super::task_label(Some(&mentions), "child-1"), "Task: write the summary");
        assert_eq!(
            super::task_label(Some(&mentions), "gone"),
            "Open the task",
            "a task the chat does not know"
        );
        assert_eq!(
            super::task_label(None, "child-1"),
            "Open the task",
            "no mentions, no names"
        );
    }

    #[test]
    fn a_chip_names_the_task_without_the_teammate_in_front() {
        assert_eq!(task_name("Plan: write the summary"), "write the summary");
        assert_eq!(
            task_name("Write: a: b"),
            "a: b",
            "only the first colon is the teammate's"
        );
        assert_eq!(task_name("Untitled task"), "Untitled task");
        assert_eq!(task_name(": odd"), ": odd", "an empty name keeps the title");
    }
}
