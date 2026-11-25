// What the page editor draws: the document as gpui-base's block nodes (the tree TextView draws), each text leaf keyed by
// its index in reading order, so the layout the host reports maps back to a path. Built when the document changes
// (never in render), with the style of Zorel's palette.
use gpui_kit::{
    ElementId, FontWeight, SharedString, StyleRefinement, Styled as _,
    base::{
        TextViewStyle,
        text::editor_host::{
            BlockNode, CodeBlock, FlowPosition, InlineNode, LinkMark, Paragraph, TextMark, parse_markdown,
        },
    },
    rems,
};
use zorel_markdown::{Block, Document, Marks, Run, edit::Path};

use crate::theme::tokens::Palette;
use crate::ui::{
    code::MONO,
    space,
    type_scale::{Step, TypeStep as _},
};

/// The document as drawn: each top-level block with its element id and flow, and the leaves in reading order (a leaf's
/// key is its index here).
pub struct Drawing {
    pub revision: u64,
    pub blocks: Vec<DrawnBlock>,
    pub leaves: Vec<Path>,
}

pub struct DrawnBlock {
    pub id: ElementId,
    pub node: BlockNode,
    pub flow: FlowPosition,
}

impl Drawing {
    pub fn new(document: &Document, revision: u64) -> Self {
        let mut builder = Builder { leaves: Vec::new() };
        let mut prefix = Vec::new();
        let nodes = builder.blocks(&document.blocks, &mut prefix);
        let flows: Vec<FlowPosition> = {
            let refs: Vec<&BlockNode> = nodes.iter().collect();
            (0..refs.len())
                .map(|index| FlowPosition::at(&refs, index, index + 1 == refs.len()))
                .collect()
        };
        let blocks = nodes
            .into_iter()
            .zip(flows)
            .enumerate()
            .map(|(index, (node, flow))| DrawnBlock {
                id: ElementId::from(SharedString::from(format!("rich-block-{index}"))),
                node,
                flow,
            })
            .collect();
        Self {
            revision,
            blocks,
            leaves: builder.leaves,
        }
    }
}

/// Builds the nodes; the leaves are numbered in the order `zorel_markdown::edit::leaves` reads them.
struct Builder {
    leaves: Vec<Path>,
}

impl Builder {
    /// Registers a leaf at `path` and returns its key.
    fn leaf(&mut self, path: &[usize]) -> u64 {
        self.leaves.push(path.to_vec());
        (self.leaves.len() - 1) as u64
    }

    fn blocks(&mut self, blocks: &[Block], prefix: &mut Vec<usize>) -> Vec<BlockNode> {
        let mut out = Vec::with_capacity(blocks.len());
        for (index, block) in blocks.iter().enumerate() {
            prefix.push(index);
            out.push(self.block(block, prefix));
            prefix.pop();
        }
        out
    }

    fn block(&mut self, block: &Block, prefix: &mut Vec<usize>) -> BlockNode {
        match block {
            Block::Paragraph(runs) => {
                let key = self.leaf(prefix);
                BlockNode::Paragraph(paragraph(runs).with_leaf_key(key))
            }
            Block::Heading { level, runs } => {
                let key = self.leaf(prefix);
                BlockNode::Heading {
                    level: *level,
                    children: paragraph(runs).with_leaf_key(key),
                    span: None,
                }
            }
            Block::Quote(children) => BlockNode::Blockquote {
                children: self.blocks(children, prefix),
                span: None,
            },
            Block::List(list) => {
                let mut items = Vec::with_capacity(list.items.len());
                for (index, item) in list.items.iter().enumerate() {
                    prefix.push(index);
                    let children = self.blocks(&item.blocks, prefix);
                    prefix.pop();
                    items.push(BlockNode::ListItem {
                        children,
                        spread: list.loose,
                        checked: item.task,
                        task_marker: None,
                        span: None,
                    });
                }
                BlockNode::List {
                    children: items,
                    ordered: list.ordered,
                    start: list.ordered.then_some(list.start as u32),
                    span: None,
                }
            }
            Block::Code { info, text } => {
                let key = self.leaf(prefix);
                let lang = (!info.is_empty()).then(|| info.clone());
                BlockNode::CodeBlock(CodeBlock::from_code(text.clone(), lang).with_leaf_key(key))
            }
            Block::Rule => BlockNode::HorizontalRule { span: None },
            // Markdown the editor does not model is drawn as its own Markdown would be (a table, say), read-only.
            Block::Raw(text) | Block::Table { source: text, .. } => match parse_markdown(text, Default::default()) {
                Ok(children) => BlockNode::Root { children, span: None },
                Err(_) => BlockNode::Paragraph(paragraph(&[Run::plain(text.clone())])),
            },
        }
    }
}

/// A run list as a host paragraph: one inline node per run, its marks over the whole run.
fn paragraph(runs: &[Run]) -> Paragraph {
    let mut paragraph = Paragraph::default();
    for run in runs {
        let mark = if run.verbatim {
            TextMark::default()
        } else {
            text_mark(&run.marks)
        };
        paragraph.push(InlineNode::new(run.text.clone()).marks(vec![(0..run.text.len(), mark)]));
    }
    paragraph
}

fn text_mark(marks: &Marks) -> TextMark {
    TextMark {
        bold: marks.bold,
        italic: marks.italic,
        strikethrough: marks.strike,
        code: marks.code,
        link: marks.link.as_ref().map(|link| LinkMark {
            url: link.url.clone().into(),
            identifier: None,
            title: (!link.title.is_empty()).then(|| link.title.clone().into()),
        }),
        ..Default::default()
    }
}

/// The host's text style from Zorel's palette and type scale: headings by their level's step, code in the mono face.
pub fn style(p: &Palette) -> TextViewStyle {
    TextViewStyle::default()
        .with_foreground(p.text.into())
        .with_muted_foreground(p.text_muted.into())
        .with_link(p.accent.into())
        .with_selection(p.accent_soft.into())
        .with_code_background(p.bg_code.into())
        .with_border(p.border.into())
        .with_dark(true)
        .with_paragraph_gap(rems(space::X2 / 16.))
        .with_heading(heading)
        .with_code_block(StyleRefinement::default().font_family(MONO).type_step(Step::Small))
}

fn heading(level: u8) -> StyleRefinement {
    let step = match level {
        1 => Step::Display,
        2 => Step::Title,
        3 => Step::Lead,
        _ => Step::Body,
    };
    StyleRefinement::default()
        .type_step(step)
        .font_weight(FontWeight::SEMIBOLD)
}
