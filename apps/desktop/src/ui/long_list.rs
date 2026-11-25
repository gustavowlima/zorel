// Long lists (spec 022, Phase 3; FR-006, SC-003). A list that grows with the person's data is GPUI's `list` element: each
// row is measured once and its height kept by the list state, so only the rows in view, plus about two rows above and
// below (the overdraw is in pixels: two rows of tokens::CONTROL_H), are mounted however many there are. Rows are keyed
// by their domain id, never by position: when the keys change, only the span that changed is spliced and measured
// again, and the rows that stay keep their heights. A row's ElementId comes from the same id (the caller's `draw`).
use std::{
    hash::{DefaultHasher, Hash, Hasher},
    ops::Range,
    rc::Rc,
};

use gpui_kit::{ListAlignment, ListState, prelude::FluentBuilder, *};

use crate::theme::tokens::{self, Palette};
use crate::ui::{motion, space};

/// A long list between frames: GPUI's list state (the measured heights and the scroll) and the keys of the rows it shows,
/// in order. The view that owns the list keeps one.
pub struct LongList {
    state: ListState,
    keys: Vec<String>,
}

impl Default for LongList {
    fn default() -> Self {
        Self {
            state: ListState::new(0, ListAlignment::Top, px(tokens::CONTROL_H) * 2.),
            keys: Vec::new(),
        }
    }
}

impl LongList {
    /// The list for `rows` (each with its domain id, in order). `draw` builds one row, and runs only for the rows in view.
    /// Call it in render: the keys are synced first, so the list and its rows always agree.
    pub fn list<T: 'static>(
        &mut self,
        rows: Vec<(String, T)>,
        draw: impl Fn(&T, &mut Window, &mut App) -> AnyElement + 'static,
    ) -> List {
        let keys: Vec<String> = rows.iter().map(|(key, _)| key.clone()).collect();
        self.sync(&keys);
        let rows: Rc<Vec<T>> = Rc::new(rows.into_iter().map(|(_, row)| row).collect());
        list(self.state.clone(), move |ix, window, cx| draw(&rows[ix], window, cx))
    }

    /// The list state: where it is scrolled and what is measured. A test scrolls with it.
    pub fn state(&self) -> &ListState {
        &self.state
    }

    /// Splices the span whose keys changed; the keys before and after it keep their measured heights.
    fn sync(&mut self, keys: &[String]) {
        if self.keys.as_slice() == keys {
            return;
        }
        let (old, count) = span(&self.keys, keys);
        self.state.splice(old, count);
        self.keys = keys.to_vec();
    }
}

/// The span to splice to turn the keys `old` into `new`: the range of old rows it replaces, and how many new rows take
/// its place. The keys outside the span are the same in both lists, in the same order.
pub fn span(old: &[String], new: &[String]) -> (Range<usize>, usize) {
    let head = old.iter().zip(new).take_while(|(a, b)| a == b).count();
    let tail = old[head..]
        .iter()
        .rev()
        .zip(new[head..].iter().rev())
        .take_while(|(a, b)| a == b)
        .count();
    (head..old.len() - tail, new.len() - head - tail)
}

/// A row's key: its domain id, and a revision of what its height depends on (the text it shows, its card's ends, its
/// spacing). A row keeps its measured height while its key stays, so a row whose height can change carries that in
/// its key: a key that changes is measured again.
pub fn keyed(id: &str, shape: impl Hash) -> String {
    let mut hasher = DefaultHasher::new();
    shape.hash(&mut hasher);
    format!("{id}~{:x}", hasher.finish())
}

/// Where a row sits in a card that a long list draws row by row: `first` opens the card's top, `last` closes its bottom.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct CardEnds {
    pub first: bool,
    pub last: bool,
}

/// One row of a card (`settings::list`'s box, drawn row by row): the box's sides and fill on every row, its top on the
/// first, its bottom on the last, and between rows the hairline that starts `inset` in. Stacked, the rows read as one
/// card, so a card of any length can be a long list.
pub fn card_row(row: AnyElement, ends: CardEnds, inset: Pixels, p: &Palette) -> AnyElement {
    div()
        .flex()
        .flex_col()
        .px(px(tokens::INSET_CARD))
        .bg(p.bg_surface)
        .border_l_1()
        .border_r_1()
        .border_color(p.border_strong)
        .when(ends.first, |d| {
            d.pt(px(tokens::INSET_CARD))
                .rounded_t(px(tokens::RADIUS_CARD))
                .border_t_1()
                .shadow(vec![crate::ui::layout::lit_top(p)])
        })
        .when(ends.last, |d| {
            d.pb(px(tokens::INSET_CARD))
                .rounded_b(px(tokens::RADIUS_CARD))
                .border_b_1()
        })
        .child(row)
        .when(!ends.last, |d| {
            // The hairline: an empty box with a top border (one px, no height of its own), as settings::list draws it.
            d.child(
                div()
                    .ml(inset)
                    .mr(px(space::X2))
                    .border_t_1()
                    .border_color(motion::fade(p.border, 0.55)),
            )
        })
        .into_any_element()
}

#[cfg(test)]
mod tests {
    // The built-in #[test]: the parent glob-imports gpui_kit, whose `test` macro would otherwise shadow it.
    use core::prelude::v1::test;

    use super::span;

    fn keys(names: &[&str]) -> Vec<String> {
        names.iter().map(|n| n.to_string()).collect()
    }

    #[test]
    fn a_row_inserted_in_the_middle_splices_only_its_own_place() {
        assert_eq!(span(&keys(&["a", "b", "c"]), &keys(&["a", "x", "b", "c"])), (1..1, 1));
    }

    #[test]
    fn a_removed_row_splices_out_only_its_own_place() {
        assert_eq!(span(&keys(&["a", "b", "c"]), &keys(&["a", "c"])), (1..2, 0));
    }

    #[test]
    fn a_reordered_pair_splices_the_span_between_the_first_and_last_change() {
        assert_eq!(
            span(&keys(&["a", "b", "c", "d"]), &keys(&["a", "c", "b", "d"])),
            (1..3, 2)
        );
    }

    #[test]
    fn a_row_added_at_the_front_or_the_end_keeps_every_other_row() {
        assert_eq!(span(&keys(&["b", "c"]), &keys(&["a", "b", "c"])), (0..0, 1));
        assert_eq!(span(&keys(&["a", "b"]), &keys(&["a", "b", "c"])), (2..2, 1));
    }

    #[test]
    fn a_change_at_both_ends_splices_the_whole_old_span() {
        // Only a common head and tail are kept: the rows between them are measured again.
        assert_eq!(span(&keys(&["b", "c"]), &keys(&["a", "b", "c", "d"])), (0..2, 4));
    }

    #[test]
    fn unchanged_keys_splice_nothing() {
        assert_eq!(span(&keys(&["a", "b"]), &keys(&["a", "b"])), (2..2, 0));
    }

    #[test]
    fn a_list_emptied_or_filled_from_nothing_splices_the_whole_of_it() {
        assert_eq!(span(&keys(&["a", "b"]), &[]), (0..2, 0));
        assert_eq!(span(&[], &keys(&["a", "b"])), (0..0, 2));
    }
}
