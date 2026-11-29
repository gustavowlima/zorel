// The chat's state as its rows draw it, shared with them and with the event stream. It is not an entity: a token of a
// live reply moves the log and that reply's signals here without updating the chat screen, and a row draws from it in
// render without reading or updating the chat. The chat screen owns it; the rows, the list and the ticker hold it too.
// A row's control reaches the chat through `intent`, and the chat's own notifications reach the rows through their
// observers (live.rs, message.rs): the rows draw again when the chat does, as they did when they read it.
use super::*;

/// The chat's shared state (see the notes above). `ChatScreen::new` builds it.
pub(super) struct Feed {
    pub(super) chat_id: String,
    pub(super) store: Entity<Store>,
    /// The chat screen: what a row's control asks of it (`intent`), and whether it still exists (the ticker stops).
    pub(super) chat: WeakEntity<ChatScreen>,
    /// The timeline's list: a growing live row remeasures it.
    pub(super) scroller: Entity<MessageScrollerState>,
    pub(super) log: RefCell<ChatLog>,
    /// The rows in list order (`ChatScreen::relayout`).
    pub(super) rows: RefCell<Vec<Row>>,
    /// Whether the history arrived: until then the empty chat shows its placeholder.
    pub(super) loaded: Cell<bool>,
    /// Ids that arrived after the history loaded: they enter with motion, once.
    pub(super) fresh: RefCell<HashSet<String>>,
    /// The live replies' signals by turn (live.rs).
    pub(super) live: RefCell<HashMap<String, LiveSignals>>,
    /// Each live reply's text pieces, read as Markdown by their streams (live.rs), by turn.
    pub(super) live_text: RefCell<HashMap<String, Vec<LiveStream>>>,
    /// The turns whose reply changed since the last frame: they draw again with it (`frame`).
    pub(super) dirty: RefCell<HashSet<String>>,
    /// Whether a frame is on its way (`schedule_frame`): tokens that arrive before it are one batch.
    pub(super) frame_pending: Cell<bool>,
    /// Whether the elapsed-time ticker runs (one second a tick, while a turn runs).
    pub(super) ticking: Cell<bool>,
    /// Step groups and steps opened, by key.
    pub(super) open: RefCell<HashSet<String>>,
    /// A message whose text was just copied (its ✓ for a moment).
    pub(super) copied: RefCell<Option<String>>,
    /// Why undoing a turn failed (a conflict lists the files), by turn.
    pub(super) undo_errors: RefCell<HashMap<String, String>>,
    /// Parsed markdown per message (and piece): a finished message is parsed once.
    pub(super) parsed: RefCell<HashMap<String, Vec<Block>>>,
    /// The chats' titles by id, for the task chips (reply.rs `mentions`): read again after the store changes.
    pub(super) chat_titles: RefCell<Option<ChatTitles>>,
    /// Attachments' pictures by id.
    pub(super) images: RefCell<HashMap<String, Remote<std::sync::Arc<Image>>>>,
    /// The browser cards' pictures by owner, the owners a live card showed since the last refresh, and their loops.
    pub(super) browser_pictures: RefCell<HashMap<String, std::sync::Arc<Image>>>,
    pub(super) browser_shown: RefCell<HashSet<String>>,
    pub(super) browser_polls: RefCell<HashMap<String, Task<()>>>,
    /// The Builder's mode (builder.rs), set for a conversation with the Builder.
    pub(super) builder: RefCell<Option<BuilderMode>>,
    /// The message a link opened the chat at, marked for a moment (`ChatScreen::reveal`).
    pub(super) marked: RefCell<Option<String>>,
    /// The stop cards whose Continue is on its way or failed, by note (trace.rs).
    pub(super) continuing: RefCell<HashMap<usize, super::trace::Sending>>,
    /// The trace open over this chat, refreshed by its turn and step events (trace.rs).
    pub(super) trace: RefCell<Option<WeakEntity<super::trace::TraceView>>>,
}

/// The chats' titles by id: what a task chip is named from (ui/markdown.rs `Mentions::task_titles`).
pub(super) type ChatTitles = Rc<Vec<(String, String)>>;

/// The turn a token belongs to, and whether it changes what shows (an empty delta does not). None for other events.
pub(super) fn token_turn(event: &SubscribeChatItem) -> Option<(String, bool)> {
    match event {
        SubscribeChatItem::Text { turn_id, delta } | SubscribeChatItem::Reasoning { turn_id, delta } => {
            Some((turn_id.clone(), !delta.is_empty()))
        }
        SubscribeChatItem::StepStarted { step } | SubscribeChatItem::StepFinished { step } => {
            Some((step.turn_id.clone(), true))
        }
        _ => None,
    }
}

impl Feed {
    /// A row's control handler: `f` runs on the chat screen when the control is used, as `Context::listener` would run
    /// it. The row draws nothing of its own for it.
    pub(super) fn intent<E: 'static>(
        &self,
        f: impl Fn(&mut ChatScreen, &E, &mut Window, &mut Context<ChatScreen>) + 'static,
    ) -> impl Fn(&E, &mut Window, &mut App) + 'static {
        let chat = self.chat.clone();
        move |event: &E, window: &mut Window, cx: &mut App| {
            let _ = chat.update(cx, |this, cx| f(this, event, window, cx));
        }
    }

    pub(super) fn busy(&self) -> bool {
        !self.log.borrow().turns.is_empty()
    }

    /// The chats' titles by id, read from the store once until the store changes (the chat drops the copy then).
    pub(super) fn chat_titles(&self, cx: &App) -> ChatTitles {
        if let Some(titles) = self.chat_titles.borrow().as_ref() {
            return titles.clone();
        }
        let titles: ChatTitles = Rc::new(
            self.store
                .read(cx)
                .chats
                .chats
                .iter()
                .map(|c| (c.id.clone(), crate::labels::chat_title(c)))
                .collect(),
        );
        *self.chat_titles.borrow_mut() = Some(titles.clone());
        titles
    }

    /// The signals of a live turn (made on first use).
    pub(super) fn signals_of(&self, turn: &str) -> LiveSignals {
        self.live.borrow_mut().entry(turn.to_string()).or_default().clone()
    }

    /// A live turn changed: its reply draws again, and nothing else does.
    pub(super) fn bump_live(&self, turn: &str) {
        bump(&self.signals_of(turn));
    }

    /// Every live reply draws again (the elapsed time of the turns running moved).
    pub(super) fn bump_all_live(&self) {
        let all: Vec<LiveSignals> = self.live.borrow().values().cloned().collect();
        for signals in &all {
            bump(signals);
        }
    }

    /// How many characters of a live turn's text are on screen.
    pub(super) fn shown_of(&self, turn: &str) -> usize {
        self.live.borrow().get(turn).map_or(0, |s| s.shown.get())
    }

    /// Moves every live text a step closer to what arrived; true while some is still behind.
    pub(super) fn reveal(&self) -> bool {
        let texts: Vec<(String, usize)> = self
            .log
            .borrow()
            .partial
            .iter()
            .map(|(turn, text)| (turn.clone(), text.chars().count()))
            .collect();
        let mut behind = false;
        for (turn, total) in texts {
            let shown = self.signals_of(&turn).shown;
            let now = shown.get();
            if now < total {
                let next = now + (total - now).div_ceil(REVEAL_FRAMES).max(1);
                shown.set(next);
                behind |= next < total;
            }
        }
        behind
    }

    /// Drops the signals of turns that are over, and shows no text for a turn with none written (a failover starts its
    /// reply over).
    pub(super) fn settle_signals(&self, turns: &HashSet<String>) {
        self.live.borrow_mut().retain(|turn, _| turns.contains(turn));
        self.live_text.borrow_mut().retain(|turn, _| turns.contains(turn));
        self.dirty.borrow_mut().retain(|turn| turns.contains(turn));
        let idle: Vec<LiveSignals> = {
            let log = self.log.borrow();
            let live = self.live.borrow();
            live.iter()
                .filter(|(turn, _)| !log.partial.contains_key(*turn))
                .map(|(_, s)| s.clone())
                .collect()
        };
        for signals in &idle {
            signals.shown.set(0);
        }
    }

    /// The list remeasures its live rows: their text grew or was revealed, and their heights went with it.
    pub(super) fn remeasure_live(&self, cx: &mut App) {
        let live: Vec<usize> = self
            .rows
            .borrow()
            .iter()
            .enumerate()
            .filter(|(_, r)| matches!(r, Row::Live(_)))
            .map(|(i, _)| i)
            .collect();
        if let (Some(first), Some(last)) = (live.first(), live.last()) {
            let range = *first..*last + 1;
            self.scroller.update(cx, |s, cx| s.remeasure_items(range, cx));
        }
    }

    /// Places the rows in the list. True when the rows themselves changed (not only the heights of the live ones).
    pub(super) fn place_rows(&self, cx: &mut App) -> bool {
        let rows = self.wanted_rows(cx);
        if rows == *self.rows.borrow() {
            // Same rows: only the live ones grew.
            self.remeasure_live(cx);
            return false;
        }
        // Splice only the rows that changed: `reset` would drop every measured height and pull a reader who scrolled
        // up back to the bottom.
        let (range, count) = changed_span(&self.rows.borrow(), &rows);
        let total = rows.len();
        self.scroller.update(cx, |s, cx| {
            if !s.splice(range, count, cx) {
                s.reset(total, cx);
            }
        });
        *self.rows.borrow_mut() = rows;
        true
    }

    /// The rows the list shows now: messages, notes and the memories learned here in time order, then the turns that
    /// run, then the Builder's cards.
    pub(super) fn wanted_rows(&self, cx: &App) -> Vec<Row> {
        let store = self.store.read(cx);
        // What an agent kept from this chat: facts it saved here, not forgotten. A memory the engine extracted on its own
        // (no agent named) stays on Memória (spec 034, criterion 1).
        let memories: Vec<(f64, Row)> = store
            .memories
            .iter()
            .filter(|m| m.agent_id.is_some())
            .filter(|m| m.chat_id.as_deref() == Some(self.chat_id.as_str()))
            .filter(|m| matches!(m.kind, crate::net::types::MemoryKind::Fact))
            .filter(|m| matches!(m.origin, crate::net::types::MemoryOrigin::Auto))
            .filter(|m| !matches!(m.state, crate::net::types::MemoryState::Forgotten))
            .map(|m| (m.created_at, Row::Memory(m.id.clone())))
            .collect();
        let log = self.log.borrow();
        let mut timed: Vec<(f64, Row)> = log
            .messages
            .iter()
            .enumerate()
            .map(|(i, m)| (m.at, Row::Message(i)))
            .chain(log.notes.iter().enumerate().map(|(i, n)| (n.at(), Row::Note(i))))
            .chain(memories)
            .collect();
        timed.sort_by(|a, b| a.0.total_cmp(&b.0));
        let live = log.turns.iter().map(|t| Row::Live(t.id.clone()));
        let mut rows: Vec<Row> = timed.into_iter().map(|(_, r)| r).chain(live).collect();
        let builder = self.builder.borrow();
        if let Some(mode) = builder.as_ref() {
            if rows.is_empty() {
                return vec![Row::Intro];
            }
            if self.proposal().is_some() {
                rows.push(Row::Proposal);
            } else if mode.busy {
                rows.push(Row::Creating);
            } else {
                rows.push(Row::Created);
            }
            return rows;
        }
        let summary = store.chat(&self.chat_id).is_some_and(|c| !c.summary.trim().is_empty());
        if rows.is_empty() && !summary {
            return vec![Row::Empty];
        }
        // The summary of the earlier messages leads the conversation.
        if summary {
            rows.insert(0, Row::Summary);
        }
        rows
    }

    /// A token of a live turn (its text, its thinking or a step): the log moves now, and the turn draws again on the next
    /// frame (`schedule_frame`), so the tokens of one frame are one batch. No entity is updated, so the chat screen draws
    /// nothing for it. The events task and the draw tests both dispatch tokens here.
    pub(super) fn token(self: &Rc<Self>, event: SubscribeChatItem, cx: &mut App) {
        let Some((turn, changed)) = token_turn(&event) else {
            return;
        };
        // A finished preview opens the Browser on its page (the chat shows each step once: `show_preview`).
        let preview = match &event {
            SubscribeChatItem::StepFinished { step } if zorel_model::steps::opens_preview(step) => {
                Some(step.id.clone())
            }
            _ => None,
        };
        let step = matches!(
            event,
            SubscribeChatItem::StepStarted { .. } | SubscribeChatItem::StepFinished { .. }
        );
        // A token changes no message, note, turn or approval, so the rows stay as they are.
        self.log.borrow_mut().apply(event);
        if step {
            self.ping_trace(cx);
        }
        if changed {
            self.dirty.borrow_mut().insert(turn);
            self.schedule_frame(cx);
        }
        if let Some(step) = preview {
            let _ = self.chat.update(cx, |screen, cx| screen.show_preview(&step, cx));
        }
        self.tick(cx);
    }

    /// Makes sure a frame runs within the next 16 ms: the text that arrived is read, the replies that changed draw again
    /// and their list remeasures them. Tokens that arrive before it are one batch. A frame runs again while the reveal is
    /// behind, and stops when nothing is left to reveal (no timer runs for an idle chat).
    pub(super) fn schedule_frame(self: &Rc<Self>, cx: &mut App) {
        if self.frame_pending.replace(true) {
            return;
        }
        let feed = self.clone();
        cx.spawn(async move |cx| {
            loop {
                cx.background_executor().timer(FRAME).await;
                let Some(behind) = cx.update(|cx| feed.frame(cx)) else {
                    break;
                };
                if !behind {
                    break;
                }
            }
            feed.frame_pending.set(false);
        })
        .detach();
    }

    /// One frame of live text: the reveal moves, each live reply's text is read as far as it shows (`sync_live_text`),
    /// and the replies that changed draw again while their list remeasures them. The chat is not updated. None when the
    /// chat screen is gone; otherwise whether the reveal is still behind.
    fn frame(&self, cx: &mut App) -> Option<bool> {
        self.chat.upgrade()?;
        let behind = self.reveal();
        let turns: HashSet<String> = self.log.borrow().turns.iter().map(|t| t.id.clone()).collect();
        let mut changed: HashSet<String> = std::mem::take(&mut *self.dirty.borrow_mut());
        changed.extend(self.sync_live_streams());
        changed.retain(|turn| turns.contains(turn));
        if !changed.is_empty() {
            self.remeasure_live(cx);
        }
        for turn in &changed {
            self.bump_live(turn);
        }
        Some(behind)
    }

    /// Whether some running reply has text that is not on screen yet (the reveal still has frames to make).
    pub(super) fn behind(&self) -> bool {
        let log = self.log.borrow();
        log.partial
            .iter()
            .any(|(turn, text)| self.shown_of(turn) < text.chars().count())
    }

    /// Reads each running reply's text, as far as it shows, into its streams (`sync_live_text`). The turns that read
    /// something come back.
    pub(super) fn sync_live_streams(&self) -> HashSet<String> {
        let turns: Vec<String> = self.log.borrow().turns.iter().map(|t| t.id.clone()).collect();
        turns.into_iter().filter(|turn| self.sync_live_text(turn)).collect()
    }

    /// While a turn runs, its elapsed time moves once a second, and the live replies draw again then. The ticker stops
    /// when no turn is left. The text moves by `schedule_frame`.
    pub(super) fn tick(self: &Rc<Self>, cx: &mut App) {
        if self.ticking.get() || self.log.borrow().turns.is_empty() {
            return;
        }
        self.ticking.set(true);
        let feed = self.clone();
        cx.spawn(async move |cx| {
            loop {
                cx.background_executor().timer(Duration::from_secs(1)).await;
                if !cx.update(|_| feed.second()) {
                    break;
                }
            }
        })
        .detach();
    }

    /// One second of the elapsed time: the running replies draw again. False when the ticker stops (no turn is left, or
    /// the chat screen is gone).
    fn second(&self) -> bool {
        let running = !self.log.borrow().turns.is_empty() && self.chat.upgrade().is_some();
        if running {
            self.bump_all_live();
        } else {
            self.ticking.set(false);
        }
        running
    }
}

/// A frame of live text: the most a token waits before it shows (spec 022, FR-007: per-frame batches, at most 16 ms).
pub(super) const FRAME: Duration = Duration::from_millis(16);

/// The open-set key of the summary's disclosure (see `ChatScreen::toggle`).
const SUMMARY_KEY: &str = "summary";

/// Changes a signal's revision, so its live reply draws again.
fn bump(signals: &LiveSignals) {
    signals.rev.modify(|rev| {
        *rev += 1;
        true
    });
}

// What the list draws for a row that is not an entity (see Transcript): the chat's own rows.
impl Feed {
    /// A message's row, as the chat draws it (its entity calls this; see message.rs).
    pub(super) fn message_body(&self, id: &str, window: &mut Window, cx: &mut App) -> AnyElement {
        let Some(i) = self.log.borrow().messages.iter().position(|m| m.id == id) else {
            return div().into_any_element();
        };
        let m = self.log.borrow().messages[i].clone();
        let row = match m.role {
            MessageRole::User => self.user_row(&m, window, cx),
            _ => self.reply_row(i, &m, window, cx),
        };
        // A message the chat's summary covers draws dimmed (the web's opacity-55); it stays in place.
        let covered = self
            .store
            .read(cx)
            .chat(&self.chat_id)
            .is_some_and(|c| m.at <= c.summary_until);
        // Covered messages say so on hover (parity 3.5): the tooltip is the row's own, with a stable id.
        let row = if covered {
            let text = SharedString::from(t!("chat.coveredBySummary").into_owned());
            div()
                .id(ElementId::from(format!("covered-{id}")))
                .test_support()
                .opacity(0.55)
                .tooltip(move |window, cx| gpui_kit::component::tooltip::Tooltip::new(text.clone()).build(window, cx))
                .child(row)
                .into_any_element()
        } else {
            row
        };
        // The message a link opened the chat at is marked for a moment (`ChatScreen::reveal`).
        if self.marked.borrow().as_deref() == Some(id) {
            let p = theme::palette(window);
            div()
                .rounded(px(tokens::RADIUS_CARD))
                .bg(p.accent_soft)
                .child(row)
                .into_any_element()
        } else {
            row
        }
    }
    pub(super) fn render_row(&self, ix: usize, window: &mut Window, cx: &mut App) -> AnyElement {
        let Some(row) = self.rows.borrow().get(ix).cloned() else {
            return div().into_any_element();
        };
        let (key, body) = match row {
            Row::Empty => ("empty".to_string(), self.empty(window, cx)),
            Row::Intro => {
                let store = self.store.read(cx);
                let builder = store
                    .chat(&self.chat_id)
                    .and_then(|c| c.agent_ids.first())
                    .and_then(|id| store.agent(id))
                    .cloned();
                let tone = store.tone(builder.as_ref().map(|b| b.id.as_str()));
                let view = self.chat.clone();
                let pick: crate::screens::proposal::Pick = Rc::new(move |text, window, cx| {
                    let _ = view.update(cx, |this, cx| {
                        this.submit(
                            Draft {
                                text,
                                files: Vec::new(),
                            },
                            window,
                            cx,
                        )
                    });
                });
                (
                    "intro".to_string(),
                    crate::screens::proposal::intro(builder.as_ref(), tone, pick, window),
                )
            }
            Row::Proposal => ("proposal".to_string(), self.proposal_row(window, cx)),
            Row::Creating => ("creating".to_string(), crate::screens::proposal::creating(window)),
            Row::Created => {
                let made = self.made(cx);
                if made.is_empty() {
                    ("created".to_string(), div().into_any_element())
                } else {
                    // A made agent opens its page (to set its tools and access), not a chat with it.
                    let view = self.chat.clone();
                    let open: crate::screens::proposal::Pick = Rc::new(move |id, _, cx| {
                        let route = crate::route::Route::Agent { id };
                        let _ = view.update(cx, |_, cx| cx.emit(ChatEvent::Navigate(route)));
                    });
                    (
                        "created".to_string(),
                        crate::screens::proposal::created(&made, open, window),
                    )
                }
            }
            Row::Message(i) => {
                // The list draws finished rows through their entities (chat.rs); this is the same body, drawn directly.
                let id = self.log.borrow().messages[i].id.clone();
                let body = self.message_body(&id, window, cx);
                (id, body)
            }
            Row::Live(turn) => {
                let shown = self.shown_of(&turn);
                (turn.clone(), self.live_row(&turn, shown, window, cx))
            }
            Row::Note(i) => {
                let text = self.note_text(i, cx);
                let limit = matches!(
                    &self.log.borrow().notes[i],
                    crate::state::chat::Note::Handoff {
                        via: crate::net::types::SubscribeChatItemVia::Limit,
                        ..
                    }
                );
                if limit {
                    (format!("note-{i}"), self.continue_card(i, text, window, cx))
                } else {
                    (format!("note-{i}"), separator(text, window))
                }
            }
            Row::Summary => ("summary".to_string(), self.summary(window, cx)),
            Row::Memory(id) => {
                let store = self.store.clone();
                let undo: crate::screens::memory_chip::Undo = Rc::new({
                    let store = store.clone();
                    move |id, _, cx| store.update(cx, |s, cx| s.forget_memory(&id, cx))
                });
                let move_to: crate::screens::memory_chip::Move = Rc::new({
                    let store = store.clone();
                    move |id, scope, _, cx| store.update(cx, |s, cx| s.move_memory(&id, &scope, cx))
                });
                let s = self.store.read(cx);
                let body = match s.memories.iter().find(|m| m.id == id) {
                    Some(m) => crate::screens::memory_chip::chip(m, s, undo, move_to, theme::palette(window)),
                    None => div().into_any_element(),
                };
                (format!("memory-{id}"), body)
            }
        };
        frame_row(body, &key, self.fresh.borrow().contains(&key))
    }
    /// The chat's summary of its earlier messages: a disclosure, which opens to the text the model sees of them now
    /// (the web's Summary). Its open state is a key in the feed's open set.
    pub(super) fn summary(&self, window: &mut Window, cx: &mut App) -> AnyElement {
        let p = theme::palette(window);
        let text = self
            .store
            .read(cx)
            .chat(&self.chat_id)
            .map(|c| c.summary.clone())
            .unwrap_or_default();
        let open = self.open.borrow().contains(SUMMARY_KEY);
        let disclosure = Button::new(
            SharedString::from("chat-summary-toggle"),
            t!("chat.summaryTitle").into_owned(),
        )
        .icon(IconName::Sparkles)
        .variant(Variant::Ghost)
        .size(Size::Sm)
        .on_click(self.intent(|this, _, _, cx| this.toggle(SUMMARY_KEY.to_string(), cx)));
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(test_slot("chat-summary-toggle", disclosure))
            .when(open, |col| {
                col.child(test_slot(
                    "chat-summary-body",
                    div()
                        .flex()
                        .flex_col()
                        .gap(px(space::X1_5))
                        .px(px(space::X3))
                        .py(px(space::X2_5))
                        .rounded(px(tokens::RADIUS_CARD))
                        .border_1()
                        .border_color(p.border)
                        .child(
                            div()
                                .type_size(TypeScale::Body)
                                .text_color(p.text_dim)
                                .child(t!("chat.summaryHint").into_owned()),
                        )
                        .child(
                            div()
                                .type_size(TypeScale::Body)
                                .text_color(p.text_secondary)
                                .child(text),
                        ),
                ))
            })
            .into_any_element()
    }

    fn empty(&self, window: &Window, cx: &App) -> AnyElement {
        let p = theme::palette(window);
        // The history on its way: the shape of a few messages.
        if !self.loaded.get() {
            return div()
                .flex()
                .flex_col()
                .gap(px(space::X4))
                .pt(px(space::X8))
                .children((0..3).map(|i| crate::ui::skeleton::row(format!("chat-sk-{i}"), window, cx)))
                .into_any_element();
        }
        // With several agents: how to pick who answers.
        let several = self
            .store
            .read(cx)
            .chat(&self.chat_id)
            .is_some_and(|c| c.agent_ids.len() > 1);
        crate::ui::scene::empty(
            "chat-empty",
            crate::ui::scene::Moment::Chat,
            t!("chat.empty").into_owned(),
            Some(t!("chat.emptyHint").into_owned().into()),
            window,
            cx,
        )
        .when(several, |c| {
            c.child(
                div()
                    .max_w(px(360.))
                    .text_center()
                    .type_size(TypeScale::Body)
                    .text_color(p.text_dim)
                    .child(t!("team.mentionHint").into_owned()),
            )
        })
        .into_any_element()
    }
}

/// Parity 3.5 (the summary of earlier messages): UI tests of the disclosure and of the covered messages.
#[cfg(test)]
mod tests {
    // Not `super::*`: gpui_kit's glob brings its own `test` attribute.
    use core::prelude::v1::test;

    use gpui_kit::{AppContext as _, TestAppContext, test::TestWindowExt};
    use serde_json::json;

    use crate::screens::chat::draws::{add_chat, drawn, feed, frame, message, settled_chat};

    /// The earlier messages are folded into the summary: a disclosure opens to its text, and the messages it covers are
    /// marked (their tooltip names the summary), the messages after it are not.
    #[gpui_kit::test]
    async fn the_summary_opens_to_its_text_and_marks_the_messages_it_covers(cx: &mut TestAppContext) {
        let (window, chat) = settled_chat(cx, 0);
        add_chat(cx, &chat, "chat-1", "Plan", "We agreed on the plan.", 2.0);
        for (id, at) in [("m0", 1.0), ("m1", 2.0), ("m2", 3.0)] {
            let mut m = message(id, "user", "Hello.");
            m["at"] = json!(at);
            feed(cx, &chat, json!({ "_tag": "message", "message": m }));
        }
        frame(cx, window);

        assert!(
            drawn(cx, window, "chat-summary-toggle-slot"),
            "the summary has its disclosure"
        );
        assert!(
            !drawn(cx, window, "chat-summary-body-slot"),
            "the summary is folded until it is opened"
        );
        assert!(
            drawn(cx, window, "covered-m0") && drawn(cx, window, "covered-m1"),
            "the covered messages are marked"
        );
        assert!(
            !drawn(cx, window, "covered-m2"),
            "a message after the summary is not marked"
        );

        cx.update_window(window, |_, window, cx| window.click("chat-summary-toggle-slot", cx))
            .expect("the chat window is open");
        cx.run_until_parked();
        frame(cx, window);
        assert!(
            drawn(cx, window, "chat-summary-body-slot"),
            "the summary opens to its text"
        );
    }
}
