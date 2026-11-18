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
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        bind::rendered("transcript");
        let (feed, views) = (self.feed.clone(), self.views.clone());
        MessageScroller::new(self.id.clone(), feed.scroller.clone(), move |ix, window, cx| {
            let view = views.borrow().get(ix).cloned().flatten();
            match view {
                Some(row) => row.draw(),
                None => feed.render_row(ix, window, cx),
            }
        })
        .flex_1()
    }
}

/// The transcript's place in the chat's column: the room the bottom leaves. A cached view is laid out from this style
/// alone and not measured from its contents (`Entity::cached`), so the chat's layout does not wait on the list, and the
/// list's reads stop at the boundary instead of making the chat their parent.
pub(super) fn place() -> StyleRefinement {
    let mut place = div().flex_1().min_h_0();
    place.style().clone()
}
