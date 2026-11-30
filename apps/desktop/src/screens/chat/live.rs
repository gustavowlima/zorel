// The reply being written: its steps as they happen, the text revealed smoothly, and what it does now. Each live turn is
// its own entity (LiveReply): it draws when the turn's signals change, so a token redraws only its reply. Its text is read
// as Markdown by zorel-markdown streams, one per text piece (the text between its steps): a frame reads what was revealed
// since the last one, and a draw takes the stream's blocks, so no finished block is read again.
use super::*;
use crate::ui::type_scale::{Step as TypeScale, TypeStep};
use zorel_markdown::Stream;

/// One text piece of a live reply: the text its stream has read so far, and the stream.
#[derive(Default)]
pub(super) struct LiveStream {
    fed: String,
    stream: Stream,
}

impl LiveStream {
    /// Reads what `text` adds to what was read. A text that does not start with it (the reply began over) starts the
    /// stream again. True when the stream read something.
    fn sync(&mut self, text: &str) -> bool {
        if !text.starts_with(self.fed.as_str()) {
            self.fed.clear();
            self.stream = Stream::new();
        }
        if text.len() == self.fed.len() {
            return false;
        }
        let delta = &text[self.fed.len()..];
        self.stream.push(delta);
        self.fed.push_str(delta);
        true
    }
}

/// What a live reply shows, as signals, owned by the chat: `rev` moves on each change of its turn, `shown` is how much of
/// its text is on screen (the reveal moves it a few characters a frame).
#[derive(Clone)]
pub struct LiveSignals {
    pub rev: Signal<u64>,
    pub shown: Signal<usize>,
}

impl Default for LiveSignals {
    fn default() -> Self {
        Self {
            rev: Signal::new(0),
            shown: Signal::new(0),
        }
    }
}

/// A turn in progress, as its own entity: it binds to the turn's signals and draws the chat's live row from the shared
/// state (`Feed::live_row`), not from the chat.
pub struct LiveReply {
    feed: Rc<Feed>,
    turn: String,
    signals: LiveSignals,
    _binding: Binding,
    /// The chat's own notifications redraw the reply: its approvals, receipts and the turn's end come with them.
    _chat: Subscription,
}

impl LiveReply {
    pub fn new(
        feed: Rc<Feed>,
        chat: &Entity<ChatScreen>,
        turn: String,
        signals: LiveSignals,
        cx: &mut Context<Self>,
    ) -> Self {
        let read = signals.clone();
        let _binding = bind::watch(cx, move || {
            read.rev.get();
            read.shown.get();
        });
        let _chat = cx.observe(chat, |_, _, cx| cx.notify());
        Self {
            feed,
            turn,
            signals,
            _binding,
            _chat,
        }
    }
}

impl Render for LiveReply {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl LiveReply {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        bind::rendered("live");
        let shown = self.signals.shown.get();
        self.feed.live_row(&self.turn, shown, window, cx)
    }
}

/// A reply's frame: the face (and name, in the agent's hue; the model on hover) on the left, then its column.
/// The tail of a growing text, at most `max` chars, starting at a word, on one line.
fn last_words(text: &str, max: usize) -> String {
    let flat = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let n = flat.chars().count();
    if n <= max {
        return flat;
    }
    let tail: String = flat.chars().skip(n - max).collect();
    match tail.split_once(' ') {
        Some((_, rest)) => format!("…{rest}"),
        None => tail,
    }
}

// The row as the list draws it: it reads the chat's shared state (feed.rs), never the chat entity.
impl Feed {
    /// The steps a live reply draws: its turn's, without the Builder's waiting step while the proposal is out.
    fn live_steps(&self, turn_id: &str) -> Vec<WorkStep> {
        let proposal_out = self.proposal().is_some();
        self.log
            .borrow()
            .steps
            .iter()
            .filter(|s| s.turn_id == turn_id)
            .filter(|s| !(proposal_out && matches!(s.status, WorkStepStatus::Waiting)))
            .cloned()
            .collect()
    }

    /// The text a live reply shows: its first `shown` characters.
    fn shown_text(&self, turn_id: &str, shown: usize) -> String {
        self.log
            .borrow()
            .partial
            .get(turn_id)
            .map(|t| t.chars().take(shown).collect())
            .unwrap_or_default()
    }

    /// The reply's text cut where its steps began, each run of steps a group. The reply draws this cut, and its streams
    /// follow the text pieces of it (`sync_live_text`).
    fn live_pieces(&self, text: &str, live_steps: &[WorkStep]) -> Vec<Piece<WorkStep>> {
        let log = self.log.borrow();
        steps::interleave(text, live_steps, |s| log.step_at.get(&s.id).copied())
    }

    /// Reads a live reply's shown text into the streams of its text pieces (`LiveStream`): a piece keeps its stream, and
    /// a stream of a piece that is gone is dropped. True when a stream read something.
    pub(super) fn sync_live_text(&self, turn_id: &str) -> bool {
        let text = self.shown_text(turn_id, self.shown_of(turn_id));
        let pieces = self.live_pieces(&text, &self.live_steps(turn_id));
        let texts: Vec<&str> = pieces
            .iter()
            .filter_map(|piece| match piece {
                Piece::Text(text) => Some(text.as_str()),
                Piece::Steps(_) => None,
            })
            .collect();
        let mut all = self.live_text.borrow_mut();
        let streams = all.entry(turn_id.to_string()).or_default();
        streams.resize_with(texts.len(), LiveStream::default);
        let mut read = false;
        for (stream, text) in streams.iter_mut().zip(texts) {
            read |= stream.sync(text);
        }
        read
    }

    /// A turn in progress, laid out as it happens (the web's LiveMessage): what it has written so far, cut where steps
    /// began, each run of steps a group (its summary, open while it works) on the tree; at the end what it does now
    /// (a light sweeps across it; plainly while it waits), the time only after 5 s, and Stop beside it. `shown` is how
    /// many characters of its text are on screen.
    pub(super) fn live_row(&self, turn_id: &str, shown: usize, window: &mut Window, cx: &mut App) -> AnyElement {
        let p = theme::palette(window);
        let turn = self.log.borrow().turns.iter().find(|t| t.id == turn_id).cloned();
        let agent = turn.as_ref().and_then(|t| t.agent_id.clone());
        let text = self.shown_text(turn_id, shown);
        // With the Builder's proposal out, its waiting step is the card itself: not repeated as a step or a status.
        let proposal_out = self.proposal().is_some();
        let live_steps = self.live_steps(turn_id);
        let thought = self.log.borrow().thought.get(turn_id).cloned().unwrap_or_default();
        let mentions = self.mentions(window, cx);
        let mut column: Vec<AnyElement> = Vec::new();
        // Its thinking, once over: how long (a finished reply keeps it in its steps).
        if !thought.now && thought.took >= 1000. {
            column.push(
                step_line(
                    &format!("{turn_id}-thought"),
                    IconName::Brain,
                    p.text_muted,
                    t!(
                        "activity.thought",
                        time = format::duration(thought.took, format::lang())
                    )
                    .into_owned(),
                    None,
                    p,
                )
                .into_any_element(),
            );
        }
        // A text piece draws its stream's blocks: the frames read the text (`sync_live_text`), a draw only shows them.
        let mut ordinal = 0;
        for (n, piece) in self.live_pieces(&text, &live_steps).into_iter().enumerate() {
            match piece {
                Piece::Text(_) => {
                    let streams = self.live_text.borrow();
                    let blocks = streams
                        .get(turn_id)
                        .and_then(|streams| streams.get(ordinal))
                        .map_or(&[][..], |stream| stream.stream.blocks());
                    let body = markdown::render_with(&format!("{turn_id}-t{ordinal}"), blocks, Some(&mentions), window);
                    drop(streams);
                    column.push(body.into_any_element());
                    ordinal += 1;
                }
                Piece::Steps(group) => column.push(self.live_group(&format!("{turn_id}-g{n}"), &group, window, cx)),
            }
        }
        // What you decided in this turn: a line each, opening to what it ran.
        let receipts: Vec<crate::state::chat::Receipt> = self
            .log
            .borrow()
            .receipts
            .iter()
            .filter(|r| r.approval.turn_id.as_deref() == Some(turn_id))
            .cloned()
            .collect();
        for r in &receipts {
            column.push(self.receipt(r, window));
        }
        // While it thinks: the last of its words, quiet, two lines at most (engines that show them).
        if thought.now && !proposal_out {
            let words = last_words(&thought.text, 240);
            if !words.is_empty() {
                column.push(
                    div()
                        .type_size(TypeScale::Small)
                        .text_color(p.text_dim)
                        .line_clamp(2)
                        .child(words)
                        .into_any_element(),
                );
            }
        }
        let store = self.store.read(cx);
        let name = store.agent_name(agent.as_deref());
        let tone = store.tone(agent.as_deref());
        // What it does now. Waiting for you (an approval, a question): say so, not the step's title again.
        let current = live_steps
            .iter()
            .rev()
            .find(|s| matches!(s.status, WorkStepStatus::Running | WorkStepStatus::Waiting));
        let asks = self
            .log
            .borrow()
            .approvals
            .iter()
            .any(|a| a.turn_id.as_deref() == Some(turn_id));
        let waiting = asks || current.is_some_and(|s| matches!(s.status, WorkStepStatus::Waiting));
        let idle = text.is_empty() && live_steps.is_empty();
        let label = match current {
            _ if waiting => {
                let question = current
                    .and_then(|s| s.tool.as_deref())
                    .is_some_and(|t| t.ends_with("zorel_ask_user"));
                t!(
                    if question { "status.asking" } else { "approval.waitsFor" },
                    agent = name
                )
                .into_owned()
            }
            Some(step) => step.title.clone(),
            None if thought.now => t!("activity.thinking").into_owned(),
            None if idle => {
                let model = turn.as_ref().map(|t| t.model.clone()).unwrap_or_default();
                let (provider, _) = crate::labels::split_model(&model);
                t!(
                    "activity.waitingFor",
                    provider = crate::labels::provider_label(provider)
                )
                .into_owned()
            }
            None => t!("activity.working").into_owned(),
        };
        let started = turn.as_ref().and_then(|t| t.started_at);
        let elapsed = started
            .map(|at| format::now_ms() - at)
            .filter(|ms| *ms >= 5000. && !waiting)
            .map(|ms| format::duration(ms, format::lang()));
        if !proposal_out {
            // Each reply has its own Stop while several run (the web's onStop): one turn is stopped; alone, the chat's.
            let stop_turn = (self.log.borrow().turns.len() > 1).then(|| turn_id.to_string());
            let mark: AnyElement = if waiting {
                icon(IconName::Clock, icon::SM).text_color(p.warning).into_any_element()
            } else {
                Loader::new(SharedString::from(format!("live-mark-{turn_id}")))
                    .size(icon::SM)
                    .color(p.text_muted)
                    .into_any_element()
            };
            // Plain while it waits (on you, or on the provider before anything came back); a light sweeps otherwise.
            let words: AnyElement = if waiting || idle {
                div()
                    .truncate()
                    .text_color(if waiting { p.warning } else { p.text_muted })
                    .child(label)
                    .into_any_element()
            } else {
                shimmer(
                    SharedString::from(format!("live-shimmer-{turn_id}")),
                    label,
                    p.text_muted,
                    p.text,
                )
                .into_any_element()
            };
            column.push(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .h(px(tokens::CONTROL_H_SM))
                    .type_size(TypeScale::Small)
                    .child(div().flex_none().w(px(icon::MD)).flex().justify_center().child(mark))
                    .child(div().min_w_0().child(words))
                    .when_some(elapsed, |r, e| {
                        r.child(
                            div()
                                .flex_none()
                                .tabular_nums()
                                .text_color(p.text_dim)
                                .child(format!("· {e}")),
                        )
                    })
                    .child(test_slot(
                        &format!("live-stop-{turn_id}"),
                        Button::stop(
                            SharedString::from(format!("live-stop-{turn_id}")),
                            t!("composer.stop").into_owned(),
                        )
                        // A soft round button, so the square reads as Stop, not a stray mark.
                        .variant(Variant::Secondary)
                        .size(Size::Xs)
                        .on_click(self.intent(move |this, _, _, _| this.stop(stop_turn.clone()))),
                    ))
                    .into_any_element(),
            );
        }
        reply_frame(
            turn_id,
            Some((tone, name, face::hue(p, tone), None)),
            None,
            // A question or a proposal waits on you: the face says so, not "working".
            if waiting || proposal_out {
                FaceState::Waiting
            } else {
                FaceState::Working
            },
            column,
            Vec::new(),
            p,
        )
    }
}

#[cfg(test)]
mod tests {
    use zorel_markdown::parse;

    use super::LiveStream;

    /// A text piece reads what it is given as the text grows: its blocks are those of the whole text. A text that does not
    /// extend what was read (the reply began over) starts the stream again.
    #[test]
    fn a_growing_text_reads_like_the_whole_text() {
        let mut stream = LiveStream::default();
        for text in [
            "Hello",
            "Hello **wor",
            "Hello **world**.\n\n- one",
            "Hello **world**.\n\n- one\n- two",
        ] {
            assert!(stream.sync(text), "{text:?} adds to what was read");
            assert_eq!(stream.stream.blocks(), parse(text).blocks.as_slice(), "{text:?}");
        }
        assert!(
            !stream.sync("Hello **world**.\n\n- one\n- two"),
            "the same text reads nothing"
        );
        assert!(stream.sync("Bye"), "a text that is not an extension starts again");
        assert_eq!(stream.stream.blocks(), parse("Bye").blocks.as_slice());
    }
}
