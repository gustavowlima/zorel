// The transcript's list (the MessageScroller) as its own entity. Its scroll state moves when a live row is remeasured
// (every frame of a streamed reply), so the list host draws again then, and the chat, which holds it, does not (measured
// with one window draw per frame, 2026-11-17: AGENTS.md, Signals). Entity rows come from the chat's registry (`RowView`
// in chat.rs), which the list draws as they are; the other rows come from the shared state (`Feed::render_row`). The list
// does not update the chat.
use super::*;

pub struct Transcript {
    feed: Rc<Feed>,
    id: SharedString,
    views: Rc<RefCell<Vec<Option<RowView>>>>,
}

impl Transcript {
    pub fn new(feed: Rc<Feed>, id: SharedString, views: Rc<RefCell<Vec<Option<RowView>>>>) -> Self {
        Self { feed, id, views }
    }
}

impl Render for Transcript {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl Transcript {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement + use<> {
        bind::rendered("transcript");
        let (feed, views) = (self.feed.clone(), self.views.clone());
        MessageScroller::new(self.id.clone(), feed.scroller.clone(), move |ix, window, cx| {
            let view = views.borrow().get(ix).cloned().flatten();
            match view {
                Some(row) => row.draw(),
                None => feed.render_row(ix, window, cx),
            }
        })
        .with_list_style(first_row_top())
        .flex_1()
    }
}

/// The space above the first message: X6 (24 px) in all, the row's own X2_5 included, so the conversation starts at the
/// top with the column's side gutter and no strip above it (spec 026, R2). The list adds this to row 0 only.
fn first_row_top() -> StyleRefinement {
    let mut top = div().pt(px(space::X3_5));
    top.style().clone()
}

/// The transcript's place in the chat's column: the room the bottom leaves. A cached view is laid out from this style
/// alone and not measured from its contents (`Entity::cached`), so the chat's layout does not wait on the list, and the
/// list's reads stop at the boundary instead of making the chat their parent.
pub(super) fn place() -> StyleRefinement {
    let mut place = div().flex_1().min_h_0();
    place.style().clone()
}
