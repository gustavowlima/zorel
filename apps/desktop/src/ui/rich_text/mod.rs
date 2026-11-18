// The page editor (spec 022, row 8.8): a visual Markdown editor as the web's (the web app markdown-editor.tsx), saving
// Markdown. The document and every rule that edits it are zorel-markdown's (`edit`); this view turns keys, the mouse and
// the platform's text input into those calls, and draws the blocks through gpui-base's editor host, which reports where
// each text leaf was laid out (canvas.rs), so the caret, the selection and the input method line up with the text.
//
// Behaviour owner: zorel-markdown (edit/). Presentation owner: this module (tokens from the palette, the host's text
// style). Identity: a block's id is its top-level index; a leaf's key is its index in reading order (nodes.rs).
mod canvas;
mod input;
mod nodes;
#[cfg(test)]
mod tests;
mod toolbar;

use std::{collections::HashMap, ops::Range};

use gpui_kit::{
    Action, AnyElement, App, AppContext as _, ClipboardItem, Context, Entity, FocusHandle, Focusable as _, Global,
    Hsla, InteractiveElement as _, IntoElement, KeyBinding, MouseButton, MouseDownEvent, MouseMoveEvent,
    ParentElement as _, Pixels, Point, Render, Styled as _, Window, actions,
    base::text::editor_host::RenderContext,
    component::input::{Input, InputState},
    div,
    prelude::FluentBuilder as _,
    px,
};
use rust_i18n::t;
use zorel_markdown::{
    Block, Document,
    edit::{Editor, Mark, Pos, block_at},
};

use canvas::{Canvas, Layout};
use nodes::Drawing;
use toolbar::Tool;

use crate::theme::{self, tokens};
use crate::ui::{
    button::{Button, Size, Variant},
    field, space,
};

/// The key context the editor's bindings are scoped to (a binding in it wins over the app's own, e.g. ⌘B).
const CONTEXT: &str = "RichText";

actions!(
    rich_text,
    [
        Enter,
        Backspace,
        Delete,
        MoveLeft,
        MoveRight,
        MoveUp,
        MoveDown,
        SelectLeft,
        SelectRight,
        SelectUp,
        SelectDown,
        MoveLineStart,
        MoveLineEnd,
        SelectLineStart,
        SelectLineEnd,
        SelectAll,
        CopyText,
        CutText,
        PasteText,
        PastePlainText,
        UndoEdit,
        RedoEdit,
        ToggleBold,
        ToggleItalic,
        ToggleCode,
        ToggleStrike,
        ToggleBullets,
        ToggleNumbers,
        ToggleQuote,
        ToggleCodeBlock,
        SetHeading1,
        SetHeading2,
        SetHeading3,
    ]
);

/// Marks that the editor's key bindings are installed (they are added once, the first time an editor is made).
struct KeysBound;

impl Global for KeysBound {}

/// The editor's keys, as the web's TipTap has them: ⌘/Ctrl with B, I, E, Shift-S, Alt-1 to 3, Shift-7/8, Shift-B, Alt-C.
/// Mac uses ⌘ and the rest use Ctrl (KeyBinding doesn't resolve "secondary-", and needs static keystrokes).
fn key(mac: &'static str, other: &'static str) -> &'static str {
    if cfg!(target_os = "macos") { mac } else { other }
}

fn bind_keys(cx: &mut App) {
    if cx.has_global::<KeysBound>() {
        return;
    }
    cx.set_global(KeysBound);
    cx.bind_keys([
        KeyBinding::new("enter", Enter, Some(CONTEXT)),
        KeyBinding::new("backspace", Backspace, Some(CONTEXT)),
        KeyBinding::new("delete", Delete, Some(CONTEXT)),
        KeyBinding::new("left", MoveLeft, Some(CONTEXT)),
        KeyBinding::new("right", MoveRight, Some(CONTEXT)),
        KeyBinding::new("up", MoveUp, Some(CONTEXT)),
        KeyBinding::new("down", MoveDown, Some(CONTEXT)),
        KeyBinding::new("shift-left", SelectLeft, Some(CONTEXT)),
        KeyBinding::new("shift-right", SelectRight, Some(CONTEXT)),
        KeyBinding::new("shift-up", SelectUp, Some(CONTEXT)),
        KeyBinding::new("shift-down", SelectDown, Some(CONTEXT)),
        KeyBinding::new("home", MoveLineStart, Some(CONTEXT)),
        KeyBinding::new("end", MoveLineEnd, Some(CONTEXT)),
        KeyBinding::new("shift-home", SelectLineStart, Some(CONTEXT)),
        KeyBinding::new("shift-end", SelectLineEnd, Some(CONTEXT)),
        KeyBinding::new(key("cmd-a", "ctrl-a"), SelectAll, Some(CONTEXT)),
        KeyBinding::new(key("cmd-c", "ctrl-c"), CopyText, Some(CONTEXT)),
        KeyBinding::new(key("cmd-x", "ctrl-x"), CutText, Some(CONTEXT)),
        KeyBinding::new(key("cmd-v", "ctrl-v"), PasteText, Some(CONTEXT)),
        KeyBinding::new(key("cmd-shift-v", "ctrl-shift-v"), PastePlainText, Some(CONTEXT)),
        KeyBinding::new(key("cmd-z", "ctrl-z"), UndoEdit, Some(CONTEXT)),
        KeyBinding::new(key("cmd-shift-z", "ctrl-y"), RedoEdit, Some(CONTEXT)),
        KeyBinding::new(key("cmd-b", "ctrl-b"), ToggleBold, Some(CONTEXT)),
        KeyBinding::new(key("cmd-i", "ctrl-i"), ToggleItalic, Some(CONTEXT)),
        KeyBinding::new(key("cmd-e", "ctrl-e"), ToggleCode, Some(CONTEXT)),
        KeyBinding::new(key("cmd-shift-s", "ctrl-shift-s"), ToggleStrike, Some(CONTEXT)),
        KeyBinding::new(key("cmd-shift-8", "ctrl-shift-8"), ToggleBullets, Some(CONTEXT)),
        KeyBinding::new(key("cmd-shift-7", "ctrl-shift-7"), ToggleNumbers, Some(CONTEXT)),
        KeyBinding::new(key("cmd-shift-b", "ctrl-shift-b"), ToggleQuote, Some(CONTEXT)),
        KeyBinding::new(key("cmd-alt-c", "ctrl-alt-c"), ToggleCodeBlock, Some(CONTEXT)),
        KeyBinding::new(key("cmd-alt-1", "ctrl-alt-1"), SetHeading1, Some(CONTEXT)),
        KeyBinding::new(key("cmd-alt-2", "ctrl-alt-2"), SetHeading2, Some(CONTEXT)),
        KeyBinding::new(key("cmd-alt-3", "ctrl-alt-3"), SetHeading3, Some(CONTEXT)),
    ]);
}

/// The page editor: the document being edited and what it is drawn from.
pub struct RichText {
    editor: Editor,
    focus: FocusHandle,
    /// The blocks as drawn and the leaves, rebuilt when the document changes (never in render).
    drawing: Drawing,
    context: RenderContext,
    /// Where each leaf was laid out in the last frame (written by the canvas while it prepaints).
    layout: Layout,
    link_field: Entity<InputState>,
    link_open: bool,
    dragging: bool,
    /// The platform's composition range (UTF-16 units of the flat text), while text is being composed.
    marked: Option<Range<usize>>,
}

impl RichText {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        bind_keys(cx);
        let editor = Editor::new(Document::default());
        let drawing = Drawing::new(editor.document(), editor.revision());
        Self {
            editor,
            focus: cx.focus_handle(),
            drawing,
            context: RenderContext::new(nodes::style(theme::palette(window))),
            layout: Layout::default(),
            link_field: cx.new(|cx| InputState::new(window, cx)),
            link_open: false,
            dragging: false,
            marked: None,
        }
    }

    /// Edits `source` (the page's Markdown), with the caret at its start.
    pub fn set_markdown(&mut self, source: &str, cx: &mut Context<Self>) {
        self.editor = Editor::from_markdown(source);
        self.drawing = Drawing::new(self.editor.document(), self.editor.revision());
        self.marked = None;
        self.link_open = false;
        cx.notify();
    }

    /// The document as Markdown (what is saved).
    pub fn markdown(&self) -> String {
        self.editor.markdown()
    }

    /// Runs an edit, redraws the blocks if the text changed, and notifies the view (the caret moves on any call).
    fn update(&mut self, cx: &mut Context<Self>, edit: impl FnOnce(&mut Editor) -> bool) -> bool {
        let changed = edit(&mut self.editor);
        self.sync();
        cx.notify();
        changed
    }

    fn on_edit<A: Action>(
        _: A,
        cx: &mut Context<Self>,
        edit: impl Fn(&mut Editor) -> bool + 'static,
    ) -> impl Fn(&A, &mut Window, &mut App) + 'static {
        cx.listener(move |this, _: &A, _, cx| {
            this.update(cx, &edit);
        })
    }

    /// After a change from the platform's input: redraws the blocks and notifies the view.
    fn changed(&mut self, cx: &mut Context<Self>) {
        self.sync();
        cx.notify();
    }

    /// Redraws the blocks when the document has changed since they were built.
    fn sync(&mut self) {
        if self.drawing.revision != self.editor.revision() {
            self.drawing = Drawing::new(self.editor.document(), self.editor.revision());
        }
    }

    /// The key of the leaf at `path` (its index in reading order).
    fn key_of(&self, path: &[usize]) -> Option<u64> {
        self.drawing
            .leaves
            .iter()
            .position(|leaf| leaf.as_slice() == path)
            .map(|index| index as u64)
    }

    /// Where the caret is drawn: the leaf's key and the offset inside it.
    fn caret(&self) -> Option<(u64, usize)> {
        let head = &self.editor.selection().head;
        Some((self.key_of(&head.path)?, head.at))
    }

    /// The selection's byte ranges per leaf key (painted behind the text).
    fn decorations(&self, color: Hsla) -> HashMap<u64, Vec<(Range<usize>, Hsla)>> {
        let mut out: HashMap<u64, Vec<(Range<usize>, Hsla)>> = HashMap::new();
        let selection = self.editor.selection();
        if selection.is_caret() {
            return out;
        }
        let (from, to) = selection.ordered();
        for (key, path) in self.drawing.leaves.iter().enumerate() {
            if path < &from.path || path > &to.path {
                continue;
            }
            let len = block_at(self.editor.document(), path)
                .and_then(Block::text)
                .map_or(0, |text| text.len());
            let start = if *path == from.path { from.at } else { 0 };
            let end = if *path == to.path { to.at } else { len };
            if start < end {
                out.entry(key as u64)
                    .or_default()
                    .push((start.min(len)..end.min(len), color));
            }
        }
        out
    }

    /// The leaf under a window point: the nearest one vertically, then horizontally, and the caret position in it.
    fn position_at(&self, point: Point<Pixels>) -> Option<Pos> {
        let layout = self.layout.borrow();
        // f32 distances: the ratchet counts a px(0.) literal as a hand-written size.
        let mut best: Option<(u64, (f32, f32))> = None;
        for (key, leaf) in layout.iter() {
            let bounds = leaf.bounds();
            let dy = if point.y < bounds.top() {
                f32::from(bounds.top() - point.y)
            } else if point.y > bounds.bottom() {
                f32::from(point.y - bounds.bottom())
            } else {
                0.0
            };
            let dx = if point.x < bounds.left() {
                f32::from(bounds.left() - point.x)
            } else if point.x > bounds.right() {
                f32::from(point.x - bounds.right())
            } else {
                0.0
            };
            if best.is_none_or(|(_, distance)| (dy, dx) < distance) {
                best = Some((*key, (dy, dx)));
            }
        }
        let (key, _) = best?;
        let caret = layout.get(&key)?.caret_for_position(point);
        let path = self.drawing.leaves.get(key as usize)?.clone();
        Some(Pos { path, at: caret.index })
    }

    /// Moves the caret one line up or down, keeping its column (`extend` keeps the anchor).
    fn vertical(&mut self, down: bool, extend: bool, cx: &mut Context<Self>) {
        let Some((key, at)) = self.caret() else { return };
        let target = {
            let layout = self.layout.borrow();
            let Some(leaf) = layout.get(&key) else { return };
            let caret = leaf_caret(leaf, at);
            let line = leaf.line_height();
            Point {
                x: caret.x,
                y: if down {
                    caret.y + line * 1.5
                } else {
                    caret.y - line * 0.5
                },
            }
        };
        if let Some(pos) = self.position_at(target) {
            self.update(cx, |editor| editor.move_to(pos, extend));
        }
    }

    fn pointer_down(&mut self, event: &MouseDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        if event.button != MouseButton::Left {
            return;
        }
        self.focus.focus(window, cx);
        if let Some(pos) = self.position_at(event.position) {
            let extend = event.modifiers.shift;
            self.update(cx, |editor| editor.move_to(pos, extend));
            self.dragging = true;
        }
    }

    fn pointer_move(&mut self, event: &MouseMoveEvent, cx: &mut Context<Self>) {
        if !self.dragging || event.pressed_button != Some(MouseButton::Left) {
            return;
        }
        if let Some(pos) = self.position_at(event.position) {
            self.update(cx, |editor| editor.move_to(pos, true));
        }
    }

    /// A toolbar button: the same edit its keyboard shortcut makes.
    fn tool(&mut self, tool: Tool, window: &mut Window, cx: &mut Context<Self>) {
        match tool {
            Tool::Heading(level) => {
                self.update(cx, |editor| editor.set_heading(level));
            }
            Tool::Bold => {
                self.update(cx, |editor| editor.toggle_mark(Mark::Bold));
            }
            Tool::Italic => {
                self.update(cx, |editor| editor.toggle_mark(Mark::Italic));
            }
            Tool::Code => {
                self.update(cx, |editor| editor.toggle_mark(Mark::Code));
            }
            Tool::Link => self.open_link(window, cx),
            Tool::Bullets => {
                self.update(cx, |editor| editor.toggle_list(false));
            }
            Tool::Numbers => {
                self.update(cx, |editor| editor.toggle_list(true));
            }
            Tool::Quote => {
                self.update(cx, |editor| editor.toggle_quote());
            }
            Tool::CodeBlock => {
                self.update(cx, |editor| editor.toggle_code_block());
            }
        }
    }

    /// Opens the link row (with the link at the caret, if any) or closes it.
    fn open_link(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.link_open = !self.link_open;
        if self.link_open {
            let url = self.editor.active().marks.link.map(|link| link.url).unwrap_or_default();
            self.link_field.update(cx, |field, cx| field.set_value(url, window, cx));
            self.link_field.focus_handle(cx).focus(window, cx);
        } else {
            self.focus.focus(window, cx);
        }
        cx.notify();
    }

    /// Applies the link field to the selection (an empty address takes the link off), and closes the row.
    fn apply_link(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let url = self.link_field.read(cx).value().trim().to_string();
        self.update(cx, |editor| editor.set_link((!url.is_empty()).then_some(url.as_str())));
        self.link_open = false;
        self.focus.focus(window, cx);
        cx.notify();
    }

    fn unlink(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.update(cx, |editor| editor.set_link(None));
        self.link_open = false;
        self.focus.focus(window, cx);
        cx.notify();
    }

    /// The link row: the address field, Apply, Remove link and Cancel.
    fn link_row(&self, p: &theme::tokens::Palette, cx: &mut Context<Self>) -> AnyElement {
        div()
            .flex()
            .items_center()
            .gap(px(space::X1_5))
            .px(px(space::X1_5))
            .py(px(space::X1))
            .border_b_1()
            .border_color(p.border)
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .child(field::frame(Input::new(&self.link_field).appearance(false), p)),
            )
            .child(
                Button::new("rich-link-apply", t!("pages.linkApply").into_owned())
                    .variant(Variant::Primary)
                    .size(Size::Sm)
                    .on_click(cx.listener(|this, _, window, cx| this.apply_link(window, cx))),
            )
            .child(
                Button::new("rich-link-remove", t!("pages.linkRemove").into_owned())
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .on_click(cx.listener(|this, _, window, cx| this.unlink(window, cx))),
            )
            .child(
                Button::new("rich-link-cancel", t!("common.cancel").into_owned())
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .on_click(cx.listener(|this, _, window, cx| this.open_link(window, cx))),
            )
            .into_any_element()
    }
}

/// The caret's top-left position in a leaf (what the canvas draws the caret from).
fn leaf_caret(leaf: &gpui_kit::base::text::editor_host::LeafGeometry, at: usize) -> Point<Pixels> {
    leaf.position_for_caret(gpui_kit::base::text::editor_host::Caret::new(at))
}

impl Render for RichText {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let p = theme::palette(window);
        let active = self.editor.active();
        let blocks: Vec<AnyElement> = self
            .drawing
            .blocks
            .iter()
            .map(|block| {
                block
                    .node
                    .render_with_id(block.id.clone(), block.flow, &self.context, window, cx)
            })
            .collect();
        let body = div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .w_full()
            .min_w_0()
            .children(blocks);
        let canvas = Canvas::new(
            body.into_any_element(),
            self.focus.clone(),
            cx.entity(),
            self.caret(),
            self.decorations(p.accent_soft.into()),
            p.text.into(),
            self.layout.clone(),
        );
        let link_row = self.link_open.then(|| self.link_row(p, cx));
        div()
            .key_context(CONTEXT)
            .track_focus(&self.focus)
            .flex()
            .flex_col()
            .w_full()
            .min_w_0()
            .min_h(px(space::X10 * 8.))
            .rounded(px(tokens::RADIUS_CONTROL))
            .border_1()
            .border_color(p.border_strong)
            .bg(p.bg_field)
            .text_color(p.text)
            .on_action(Self::on_edit(Enter, cx, Editor::enter))
            .on_action(Self::on_edit(Backspace, cx, Editor::backspace))
            .on_action(Self::on_edit(Delete, cx, Editor::delete_forward))
            .on_action(Self::on_edit(MoveLeft, cx, |e| e.left(false)))
            .on_action(Self::on_edit(MoveRight, cx, |e| e.right(false)))
            .on_action(Self::on_edit(SelectLeft, cx, |e| e.left(true)))
            .on_action(Self::on_edit(SelectRight, cx, |e| e.right(true)))
            .on_action(cx.listener(|this, _: &MoveUp, _, cx| this.vertical(false, false, cx)))
            .on_action(cx.listener(|this, _: &MoveDown, _, cx| this.vertical(true, false, cx)))
            .on_action(cx.listener(|this, _: &SelectUp, _, cx| this.vertical(false, true, cx)))
            .on_action(cx.listener(|this, _: &SelectDown, _, cx| this.vertical(true, true, cx)))
            .on_action(Self::on_edit(MoveLineStart, cx, |e| e.line_start(false)))
            .on_action(Self::on_edit(MoveLineEnd, cx, |e| e.line_end(false)))
            .on_action(Self::on_edit(SelectLineStart, cx, |e| e.line_start(true)))
            .on_action(Self::on_edit(SelectLineEnd, cx, |e| e.line_end(true)))
            .on_action(Self::on_edit(SelectAll, cx, Editor::select_all))
            .on_action(cx.listener(|this, _: &CopyText, _, cx| {
                if let Some(text) = this.editor.copy_markdown() {
                    cx.write_to_clipboard(ClipboardItem::new_string(text));
                }
            }))
            .on_action(cx.listener(|this, _: &CutText, _, cx| {
                let cut = this.editor.cut_markdown();
                this.sync();
                cx.notify();
                if let Some(text) = cut {
                    cx.write_to_clipboard(ClipboardItem::new_string(text));
                }
            }))
            .on_action(cx.listener(|this, _: &PasteText, _, cx| {
                if let Some(text) = cx.read_from_clipboard().and_then(|item| item.text()) {
                    this.update(cx, |editor| editor.paste_markdown(&text));
                }
            }))
            .on_action(cx.listener(|this, _: &PastePlainText, _, cx| {
                if let Some(text) = cx.read_from_clipboard().and_then(|item| item.text()) {
                    this.update(cx, |editor| editor.paste_plain(&text));
                }
            }))
            .on_action(Self::on_edit(UndoEdit, cx, Editor::undo))
            .on_action(Self::on_edit(RedoEdit, cx, Editor::redo))
            .on_action(Self::on_edit(ToggleBold, cx, |e| e.toggle_mark(Mark::Bold)))
            .on_action(Self::on_edit(ToggleItalic, cx, |e| e.toggle_mark(Mark::Italic)))
            .on_action(Self::on_edit(ToggleCode, cx, |e| e.toggle_mark(Mark::Code)))
            .on_action(Self::on_edit(ToggleStrike, cx, |e| e.toggle_mark(Mark::Strike)))
            .on_action(Self::on_edit(ToggleBullets, cx, |e| e.toggle_list(false)))
            .on_action(Self::on_edit(ToggleNumbers, cx, |e| e.toggle_list(true)))
            .on_action(Self::on_edit(ToggleQuote, cx, Editor::toggle_quote))
            .on_action(Self::on_edit(ToggleCodeBlock, cx, Editor::toggle_code_block))
            .on_action(Self::on_edit(SetHeading1, cx, |e| e.set_heading(1)))
            .on_action(Self::on_edit(SetHeading2, cx, |e| e.set_heading(2)))
            .on_action(Self::on_edit(SetHeading3, cx, |e| e.set_heading(3)))
            .on_mouse_down(
                MouseButton::Left,
                cx.listener(|this, event: &MouseDownEvent, window, cx| {
                    this.pointer_down(event, window, cx);
                }),
            )
            .on_mouse_move(cx.listener(|this, event: &MouseMoveEvent, _, cx| this.pointer_move(event, cx)))
            .on_mouse_up(
                MouseButton::Left,
                cx.listener(|this, _: &gpui_kit::MouseUpEvent, _, _| {
                    this.dragging = false;
                }),
            )
            .child(toolbar::row(&active, self.link_open, p, cx))
            .when_some(link_row, |frame, row| frame.child(row))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .px(px(space::X3))
                    .py(px(space::X2))
                    .child(canvas),
            )
    }
}
