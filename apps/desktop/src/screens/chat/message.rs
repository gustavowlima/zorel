// A finished message, as its own entity (MessageRow): it draws the chat's row for the message from the shared state
// (`Feed::message_body`), and draws again when the chat does. A token of a live reply never reaches it (see live.rs).
use super::*;

pub struct MessageRow {
    feed: Rc<Feed>,
    id: String,
    /// The chat's own notifications redraw the row: what is open or copied, and the message's own state, come with them.
    _chat: Subscription,
}

impl MessageRow {
    pub fn new(feed: Rc<Feed>, chat: &Entity<ChatScreen>, id: String, cx: &mut Context<Self>) -> Self {
        let _chat = cx.observe(chat, |_, _, cx| cx.notify());
        Self { feed, id, _chat }
    }
}

impl Render for MessageRow {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl MessageRow {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        bind::rendered("message");
        bind::rendered_row("message", &self.id);
        self.feed.message_body(&self.id, window, cx)
    }
}
