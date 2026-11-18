// The platform's text input on the editor (typing, the input method's composition and candidates, where its window
// is drawn). The platform counts UTF-16 units over the text the editor flattens to one line per block
// (`Editor::flat_text`); the model counts bytes. The conversions are here, the edits are the model's.
use std::ops::Range;

use gpui_kit::{
    Bounds, Context, EntityInputHandler, Pixels, Point, UTF16Selection, Window, base::text::editor_host::Caret, px,
    size,
};

use super::RichText;
use crate::ui::space;

impl EntityInputHandler for RichText {
    fn text_for_range(
        &mut self,
        range: Range<usize>,
        adjusted: &mut Option<Range<usize>>,
        _: &mut Window,
        _: &mut Context<Self>,
    ) -> Option<String> {
        let flat = self.editor.flat_text();
        let (start, end) = (utf16_to_byte(&flat, range.start), utf16_to_byte(&flat, range.end));
        *adjusted = Some(range);
        flat.get(start..end.max(start)).map(str::to_string)
    }

    fn selected_text_range(&mut self, _: bool, _: &mut Window, _: &mut Context<Self>) -> Option<UTF16Selection> {
        let flat = self.editor.flat_text();
        let (anchor, head) = self.byte_selection();
        let (low, high) = (anchor.min(head), anchor.max(head));
        Some(UTF16Selection {
            range: byte_to_utf16(&flat, low)..byte_to_utf16(&flat, high),
            reversed: head < anchor,
        })
    }

    fn marked_text_range(&self, _: &mut Window, _: &mut Context<Self>) -> Option<Range<usize>> {
        self.marked.clone()
    }

    fn unmark_text(&mut self, _: &mut Window, cx: &mut Context<Self>) {
        self.marked = None;
        cx.notify();
    }

    fn replace_text_in_range(
        &mut self,
        range: Option<Range<usize>>,
        text: &str,
        _: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.replace_flat(range, text);
        self.marked = None;
        self.changed(cx);
    }

    fn replace_and_mark_text_in_range(
        &mut self,
        range: Option<Range<usize>>,
        new_text: &str,
        new_selected: Option<Range<usize>>,
        _: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let start = self.replace_flat(range, new_text);
        let length = new_text.encode_utf16().count();
        self.marked = (length > 0).then_some(start..start + length);
        if let Some(selected) = new_selected {
            let flat = self.editor.flat_text();
            let (from, to) = (
                utf16_to_byte(&flat, start + selected.start),
                utf16_to_byte(&flat, start + selected.end),
            );
            let (anchor, head) = (self.editor.pos_at_flat(from), self.editor.pos_at_flat(to));
            self.editor.select(anchor, head);
        }
        self.changed(cx);
    }

    fn bounds_for_range(
        &mut self,
        range: Range<usize>,
        _: Bounds<Pixels>,
        _: &mut Window,
        _: &mut Context<Self>,
    ) -> Option<Bounds<Pixels>> {
        let flat = self.editor.flat_text();
        let pos = self.editor.pos_at_flat(utf16_to_byte(&flat, range.start));
        let key = self.key_of(&pos.path)?;
        let layout = self.layout.borrow();
        let leaf = layout.get(&key)?;
        Some(Bounds::new(
            leaf.position_for_caret(Caret::new(pos.at)),
            size(px(space::X0_5 / 2.), leaf.caret_height()),
        ))
    }

    fn character_index_for_point(
        &mut self,
        point: Point<Pixels>,
        _: &mut Window,
        _: &mut Context<Self>,
    ) -> Option<usize> {
        let pos = self.position_at(point)?;
        let flat = self.editor.flat_text();
        Some(byte_to_utf16(&flat, self.editor.flat_offset(&pos)))
    }
}

impl RichText {
    /// The anchor and head of the selection as byte offsets of the flat text.
    pub(super) fn byte_selection(&self) -> (usize, usize) {
        let selection = self.editor.selection();
        (
            self.editor.flat_offset(&selection.anchor),
            self.editor.flat_offset(&selection.head),
        )
    }

    /// Replaces the text at a UTF-16 range of the flat text (the marked text, or the selection, when there is no range).
    /// Returns the UTF-16 index the new text starts at.
    fn replace_flat(&mut self, range: Option<Range<usize>>, text: &str) -> usize {
        let flat = self.editor.flat_text();
        let target = range.or_else(|| self.marked.clone()).unwrap_or_else(|| {
            let (anchor, head) = self.byte_selection();
            byte_to_utf16(&flat, anchor.min(head))..byte_to_utf16(&flat, anchor.max(head))
        });
        let start = self.editor.pos_at_flat(utf16_to_byte(&flat, target.start));
        let end = self.editor.pos_at_flat(utf16_to_byte(&flat, target.end));
        self.editor.replace_range(start..end, text);
        target.start
    }
}

/// The byte offset of a UTF-16 index in `text` (the end of the text past its last unit).
fn utf16_to_byte(text: &str, index: usize) -> usize {
    let mut units = 0;
    for (byte, ch) in text.char_indices() {
        if units >= index {
            return byte;
        }
        units += ch.len_utf16();
    }
    text.len()
}

/// The UTF-16 index of a byte offset in `text` (offsets inside a character count up to its start).
fn byte_to_utf16(text: &str, byte: usize) -> usize {
    text.char_indices()
        .take_while(|(index, _)| *index < byte)
        .map(|(_, ch)| ch.len_utf16())
        .sum()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn utf16_indices_count_surrogate_pairs_as_two_units() {
        let text = "a\u{1F468}b";
        assert_eq!(byte_to_utf16(text, 1), 1);
        assert_eq!(byte_to_utf16(text, 5), 3);
        assert_eq!(utf16_to_byte(text, 3), 5);
        assert_eq!(utf16_to_byte(text, 99), text.len());
    }
}
