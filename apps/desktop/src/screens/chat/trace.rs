// A turn's trace (spec 035 Phase 3, prototype "Premium · Chat · Rastreamento"): the chip under a reply, the quiet line
// of a pass, the card where agents stopped handing work on, and the overlay that lays a round's turns on one time axis.
// The rules (rows, round, why, slowest) are zorel-model's `trace`; this draws them.
use super::*;
use crate::net::types::{Trace, TraceRow, TraceRowKind as Kind, TraceTurn, TraceTurnState, TraceWhy};
use gpui_kit::component::{
    WindowExt as _,
    input::{Input, InputEvent, InputState},
};
use zorel_model::trace::{self as rules, Ending};

/// The overlay's size (prototype frame: 1120 × 720 over the window) and its detail panel's width.
const WIDTH: f32 = 1120.;
const HEIGHT: f32 = 680.;
const DETAIL_W: f32 = 300.;
/// The steps column beside the time axis.
const LABEL_W: f32 = 300.;
/// The least time between two reads of an open trace while its chat's turns move.
const THROTTLE: Duration = Duration::from_secs(1);

/// A small pill (the chip, a tag): the control wash, the control radius.
fn pill(p: &Palette) -> Div {
    div()
        .flex()
        .items_center()
        .gap(px(space::X1_5))
        .h(px(tokens::CONTROL_H_XS))
        .px(px(space::X2_5))
        .rounded(px(tokens::RADIUS_CONTROL))
        .bg(p.bg_control)
        .type_size(TypeScale::Small)
}

fn dot(color: Rgba) -> Div {
    div().size(px(space::X1_5)).rounded_full().bg(color)
}

impl Feed {
    /// TraceChip: under a reply, its steps (or its round's) and how long; a dot says live, failed or stopped. A press
    /// opens the trace of the reply's turn.
    pub(super) fn trace_chip(&self, i: usize, window: &mut Window) -> Option<AnyElement> {
        let p = theme::palette(window);
        let (chip, turn, live) = {
            let log = self.log.borrow();
            let m = &log.messages[i];
            let turn = m.turn_id.clone()?;
            let chip = rules::chip(&log.messages, i);
            // Live while the chat works and no one wrote after this reply (its round is still going).
            let live = self.busy()
                && !log.messages[i + 1..]
                    .iter()
                    .any(|m| matches!(m.role, MessageRole::User));
            (chip, turn, live)
        };
        let l = format::lang();
        // No step taken: the replies (model calls) are what it did.
        let mut label = if chip.steps > 0 {
            tn("chat.trace.chipSteps", chip.steps as i64)
        } else {
            tn("chat.trace.chipCalls", chip.replies as i64)
        };
        if chip.agents > 1 {
            label = format!("{} · {label}", tn("chat.trace.chipAgents", chip.agents as i64));
        }
        if chip.ending == Ending::Stopped {
            label = format!("{} · {label}", t!("chat.trace.stopped"));
        }
        let lead = if live {
            Some(dot(p.accent))
        } else if chip.ending == Ending::Failed {
            Some(dot(p.danger))
        } else {
            None
        };
        let fact = if chip.ending == Ending::Failed && !live {
            Some((tn("chat.trace.chipErrors", chip.errors.max(1) as i64), p.danger))
        } else {
            chip.span_ms
                .filter(|ms| *ms >= 1000.)
                .map(|ms| (format::duration(ms, l), p.text_dim))
        };
        let id = SharedString::from(format!("trace-chip-{turn}"));
        let open = self.intent(move |this: &mut ChatScreen, _: &ClickEvent, window, cx| {
            open(&this.feed, turn.clone(), window, cx)
        });
        Some(
            div()
                .flex()
                .child(test_slot(
                    &id,
                    pill(p)
                        .id(id.clone())
                        // A screen reader names it and presses it like any button ("3 agentes · 3 etapas, 1 erro").
                        .role(Role::Button)
                        .aria_label(SharedString::from(match &fact {
                            Some((f, _)) => format!("{label}, {f}"),
                            None => label.clone(),
                        }))
                        .cursor_pointer()
                        .text_color(if chip.ending == Ending::Stopped {
                            p.text_muted
                        } else {
                            p.text_secondary
                        })
                        .hover(|s| s.bg(p.bg_control_hover))
                        .children(lead)
                        .child(div().font_weight(FontWeight::MEDIUM).child(label))
                        .children(fact.map(|(f, c)| div().text_color(c).child(f)))
                        .child(icon(IconName::ChevronRight, icon::XS).text_color(p.text_dim))
                        .on_click(open),
                ))
                .into_any_element(),
        )
    }

    /// A pass: no bubble and no chip, only "{Name} had nothing to add" by the agent's face.
    pub(super) fn pass_line(&self, m: &Message, window: &mut Window, cx: &mut App) -> AnyElement {
        let p = theme::palette(window);
        let store = self.store.read(cx);
        let tone = store.tone(m.agent_id.as_deref());
        let name = store.agent_name(m.agent_id.as_deref());
        div()
            .flex()
            .items_center()
            .gap(px(space::X2))
            .type_size(TypeScale::Small)
            .text_color(p.text_muted)
            .child(AgentFace::new(SharedString::from(format!("pass-{}", m.id)), tone).size(face::FACE_S))
            .child(t!("chat.trace.passed", name = name).into_owned())
            .into_any_element()
    }

    /// ContinueCard: where agents stopped handing work on. The reason, who waits (members only), and Continue, which
    /// sends "@a @b go on"; done once a person wrote after it.
    pub(super) fn continue_card(&self, i: usize, reason: String, window: &mut Window, cx: &mut App) -> AnyElement {
        use crate::state::chat::Note;
        let p = theme::palette(window);
        let (at, to) = match &self.log.borrow().notes[i] {
            Note::Handoff { at, to, .. } => (*at, to.clone()),
            _ => return separator(reason, window),
        };
        let store = self.store.read(cx);
        let members = store
            .chat(&self.chat_id)
            .map(|c| c.agent_ids.clone())
            .unwrap_or_default();
        let waiting: Vec<&crate::net::types::Agent> = to
            .iter()
            .filter(|id| members.contains(id))
            .filter_map(|id| store.agent(id))
            .collect();
        let done = rules::continued_after(&self.log.borrow().messages, at).map(|m| {
            let time = format::clock(m.at, format::lang());
            match m.author_person_id.as_deref().and_then(|id| store.person_name(id)) {
                Some(name) if !store.people.is_empty() => t!("chat.trace.continuedBy", name = name, time = time),
                _ => t!("chat.trace.continued", time = time),
            }
            .into_owned()
        });
        let state = self.continuing.borrow().get(&i).cloned();
        let second = if let Some(done) = &done {
            Some((done.clone(), p.text_muted))
        } else if waiting.is_empty() {
            None
        } else {
            let names: Vec<String> = waiting.iter().map(|a| a.name.clone()).collect();
            let names = match names.as_slice() {
                [one] => one.clone(),
                [rest @ .., last] => format!("{} {} {last}", rest.join(", "), t!("chat.trace.and")),
                [] => String::new(),
            };
            Some((t!("chat.trace.waitingOn", names = names).into_owned(), p.text_muted))
        };
        let failed = (state == Some(Sending::Failed)).then(|| t!("chat.trace.sendFailed").into_owned());
        let button = (done.is_none() && !waiting.is_empty()).then(|| {
            let handles: Vec<String> = waiting
                .iter()
                .map(|a| crate::state::crew::handle_of(&a.name).to_lowercase())
                .collect();
            let text = rules::continue_text(&handles, &t!("chat.trace.goOn"));
            let sending = state == Some(Sending::Sending);
            let label = if sending {
                t!("chat.trace.sending")
            } else if failed.is_some() {
                t!("common.retry")
            } else {
                t!("chat.trace.continue")
            };
            let id = format!("continue-{i}");
            test_slot(
                &id,
                Button::new(SharedString::from(id.clone()), label.into_owned())
                    .variant(Variant::Secondary)
                    .size(Size::Sm)
                    .disabled(sending)
                    .on_click(self.intent(move |this, _, _, cx| this.continue_chain(i, text.clone(), cx))),
            )
        });
        div()
            .flex()
            .items_center()
            .gap(px(space::X3))
            .px(px(space::X4))
            .py(px(space::X3))
            .rounded(px(tokens::RADIUS_CARD))
            .border_1()
            .border_color(p.border)
            .bg(p.bg_surface)
            .child(
                div()
                    .flex_none()
                    .size(px(tokens::CONTROL_H_XS))
                    .rounded_full()
                    .bg(p.bg_control)
                    .flex()
                    .items_center()
                    .justify_center()
                    .child(icon(IconName::Pause, icon::XS).text_color(p.text_secondary)),
            )
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .flex()
                    .flex_col()
                    .gap(px(space::X0_5))
                    .child(div().type_size(TypeScale::Body).text_color(p.text).child(reason))
                    .children(second.map(|(s, c)| div().type_size(TypeScale::Small).text_color(c).child(s)))
                    .children(failed.map(|f| div().type_size(TypeScale::Small).text_color(p.danger).child(f))),
            )
            .children(button)
            .into_any_element()
    }
}

/// Where a Continue stands (done is read from the messages).
#[derive(Clone, Copy, PartialEq, Debug)]
pub(super) enum Sending {
    Sending,
    Failed,
}

impl Feed {
    /// A turn or step of this chat moved: the open trace reads itself again (throttled there).
    pub(super) fn ping_trace(&self, cx: &mut App) {
        let view = self.trace.borrow().as_ref().and_then(|v| v.upgrade());
        if let Some(view) = view {
            view.update(cx, |v, cx| v.ping(cx));
        }
    }
}

impl ChatScreen {
    /// Continue on a stop card: the message goes at once (not queued), and the card follows it.
    pub(super) fn continue_chain(&mut self, note: usize, text: String, cx: &mut Context<Self>) {
        self.feed.continuing.borrow_mut().insert(note, Sending::Sending);
        self.relayout_all(cx);
        let sent = self.send(
            Draft {
                text,
                files: Vec::new(),
            },
            cx,
        );
        cx.spawn(async move |this, cx| {
            let ok = sent.await.is_ok();
            let _ = this.update(cx, |this, cx| {
                if ok {
                    this.feed.continuing.borrow_mut().remove(&note);
                } else {
                    this.feed.continuing.borrow_mut().insert(note, Sending::Failed);
                }
                this.relayout_all(cx);
            });
        })
        .detach();
    }
}

/// Opens the trace of `turn` over the window.
pub(super) fn open(feed: &Feed, turn: String, window: &mut Window, cx: &mut App) {
    let view = cx.new(|cx| TraceView::new(feed.store.clone(), turn, window, cx));
    *feed.trace.borrow_mut() = Some(view.downgrade());
    let focus = view.read(cx).focus.clone();
    window.open_dialog(cx, move |dialog, window, _| {
        crate::ui::dialog::frame(dialog, window, crate::ui::dialog::Width::Xl)
            .p_0()
            .child(view.clone())
    });
    window.focus(&focus, cx);
}

/// What a load of the trace gives (rows, why and slowest come ready from the engine).
struct Loaded {
    trace: Trace,
}

impl Loaded {
    fn row(&self, t: usize, r: usize) -> &TraceRow {
        &self.trace.turns[t].rows[r]
    }
}

fn row_ms(row: &TraceRow) -> f64 {
    (row.ended_at - row.started_at).max(0.)
}

pub(super) struct TraceView {
    store: Entity<Store>,
    turn: String,
    data: Remote<Rc<Loaded>>,
    /// The row whose detail shows: (turn, row).
    selected: Option<(usize, usize)>,
    folded: HashSet<usize>,
    query: Entity<InputState>,
    focus: FocusHandle,
    _fetch: Option<Task<()>>,
    /// A read is on its way; `stale` asks for another once it lands (the chat's turn and step events, throttled).
    fetching: bool,
    stale: bool,
    _sub: Subscription,
}

impl TraceView {
    fn new(store: Entity<Store>, turn: String, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let query = cx.new(|cx| InputState::new(window, cx).placeholder(t!("chat.trace.search").into_owned()));
        let sub = cx.subscribe(&query, |_, _, e: &InputEvent, cx| {
            if matches!(e, InputEvent::Change) {
                cx.notify();
            }
        });
        let mut this = Self {
            store,
            turn,
            data: Remote::Loading,
            selected: None,
            folded: HashSet::new(),
            query,
            focus: cx.focus_handle(),
            _fetch: None,
            fetching: false,
            stale: false,
            _sub: sub,
        };
        this.load(cx);
        this
    }

    /// A turn or step of the chat moved: read the trace again, at most once a second.
    pub(super) fn ping(&mut self, cx: &mut Context<Self>) {
        if self.fetching {
            self.stale = true;
        } else {
            self.load(cx);
        }
    }

    /// Reads the trace.
    fn load(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        let path = format!("/api/turns/{}/trace", self.turn);
        self.fetching = true;
        self._fetch = Some(cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Trace>(&path).await }).await;
            let trace = match got {
                Ok(Ok(t)) => Some(t),
                Ok(Err(e)) => {
                    eprintln!("trace: {e}");
                    None
                }
                Err(_) => None,
            };
            let again = this
                .update(cx, |this, cx| {
                    this.fetching = false;
                    match trace {
                        Some(trace) => this.data = Remote::Ready(Rc::new(Loaded { trace })),
                        // A refresh that failed keeps what was shown.
                        None if matches!(this.data, Remote::Ready(_)) => {}
                        None => this.data = Remote::Failed,
                    }
                    cx.notify();
                    std::mem::take(&mut this.stale)
                })
                .unwrap_or(false);
            if again {
                cx.background_executor().timer(THROTTLE).await;
                let _ = this.update(cx, |this, cx| this.load(cx));
            }
        }));
    }

    fn retry(&mut self, cx: &mut Context<Self>) {
        self.data = Remote::Loading;
        self.load(cx);
        cx.notify();
    }

    fn agent_name(&self, id: Option<&str>, cx: &App) -> String {
        self.store.read(cx).agent_name(id)
    }

    /// A row's title in words (what the search reads too): the engine's, or the kind's name for a call or a switch.
    fn title(&self, row: &TraceRow, cx: &App) -> String {
        let store = self.store.read(cx);
        match row.kind {
            Kind::Model => t!(
                "chat.trace.model",
                model = row
                    .call
                    .as_ref()
                    .map(|c| crate::labels::model_name(&c.data.model, &store.models))
                    .unwrap_or_default()
            )
            .into_owned(),
            Kind::Estimated => t!("chat.trace.estimated").into_owned(),
            Kind::Switch => t!(
                "chat.trace.switched",
                model = row
                    .switch
                    .as_ref()
                    .map(|sw| crate::labels::model_name(&sw.to_model, &store.models))
                    .unwrap_or_default()
            )
            .into_owned(),
            Kind::Wait => t!("chat.trace.waiting", title = row.title.clone()).into_owned(),
            _ => row.title.clone(),
        }
    }

    /// Why a turn is in the trace, in words.
    fn why_text(&self, turn: &TraceTurn, cx: &App) -> String {
        match &turn.why {
            TraceWhy::You => t!("chat.trace.whyYou").into_owned(),
            TraceWhy::Fallback => t!("chat.trace.whyLead").into_owned(),
            TraceWhy::Router { note } => t!("chat.trace.whyRouter", note = note).into_owned(),
            TraceWhy::Asked { agent_id } => {
                t!("chat.trace.whyAsked", name = self.agent_name(agent_id.as_deref(), cx)).into_owned()
            }
        }
    }

    fn header(&self, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let p = theme::palette(window);
        let subtitle = match &self.data {
            // The reply that was opened (a round's trace opens from any of its replies), else the round's first.
            Remote::Ready(d) => d
                .trace
                .turns
                .iter()
                .find(|t| t.id == d.trace.turn_id)
                .or(d.trace.turns.first())
                .map(|first| {
                    let s = t!(
                        "chat.trace.subtitle",
                        agent = self.agent_name(first.agent_id.as_deref(), cx),
                        time = format::clock(first.started_at.unwrap_or(0.), format::lang())
                    )
                    .into_owned();
                    if d.trace.turns.len() > 1 {
                        let agents: HashSet<Option<&str>> =
                            d.trace.turns.iter().map(|t| t.agent_id.as_deref()).collect();
                        t!("chat.trace.round", subtitle = s, count = agents.len()).into_owned()
                    } else {
                        s
                    }
                }),
            _ => None,
        };
        div()
            .flex()
            .items_center()
            .gap(px(space::X3))
            .px(px(space::X6))
            .py(px(space::X4))
            .border_b_1()
            .border_color(p.border)
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .flex()
                    .flex_col()
                    .gap(px(space::X0_5))
                    .child(
                        div()
                            .type_step(TypeScale::Lead)
                            .text_color(p.text)
                            .child(t!("chat.trace.title").into_owned()),
                    )
                    .children(subtitle.map(|s| {
                        div()
                            .type_size(TypeScale::Small)
                            .text_color(p.text_muted)
                            .truncate()
                            .child(s)
                    })),
            )
            .child(div().w(px(280.)).child(crate::ui::field::search_sm(
                Input::new(&self.query).appearance(false),
                p,
            )))
            .child(
                Button::icon_only("trace-close", IconName::X, t!("chat.trace.close").into_owned())
                    .size(Size::Sm)
                    .on_click(|_, window, cx| window.close_dialog(cx)),
            )
    }

    fn totals(&self, d: &Loaded, p: &Palette) -> Div {
        let t = &d.trace;
        let l = format::lang();
        let tokens_label = if t.cached_tokens > 0. && t.input_tokens > 0. {
            t!(
                "chat.trace.tokensCache",
                share = ((t.cached_tokens / t.input_tokens) * 100.).round().min(100.) as i64
            )
            .into_owned()
        } else {
            t!("chat.trace.tokens").into_owned()
        };
        let stats = [
            (
                t!("chat.trace.duration").into_owned(),
                format::duration(t.duration_ms, l),
                p.text,
            ),
            (t!("chat.trace.cost").into_owned(), format::cost(t.cost), p.text),
            (tokens_label, format::compact(t.input_tokens + t.output_tokens), p.text),
            (
                t!("chat.trace.calls").into_owned(),
                format!("{}", t.model_calls as i64),
                p.text,
            ),
            (
                t!("chat.trace.tools").into_owned(),
                format!("{}", t.tool_calls as i64),
                p.text,
            ),
            (
                t!("chat.trace.errors").into_owned(),
                format!("{}", t.errors as i64),
                if t.errors > 0. { p.danger } else { p.text },
            ),
        ];
        // TraceStat ×6: the label small and muted, the value a step up.
        div()
            .flex()
            .px(px(space::X4))
            .py(px(space::X3))
            .border_b_1()
            .border_color(p.border)
            .children(stats.into_iter().map(|(label, value, color)| {
                div()
                    .flex_1()
                    .min_w_0()
                    .flex()
                    .flex_col()
                    .gap(px(space::X0_5))
                    .child(
                        div()
                            .type_size(TypeScale::Small)
                            .text_color(p.text_muted)
                            .truncate()
                            .child(label),
                    )
                    .child(
                        div()
                            .type_step(TypeScale::Lead)
                            .font_weight(FontWeight::SEMIBOLD)
                            .text_color(color)
                            .child(value),
                    )
            }))
    }

    /// TraceBar: on the shared axis, a bar from `start` to `end` and its time beside it.
    fn bar(d: &Loaded, start: f64, end: f64, fill: Div, label: String, tag: Option<AnyElement>, p: &Palette) -> Div {
        let (a, b) = (d.trace.from, d.trace.to);
        let span = (b - a).max(1.);
        let left = (((start - a) / span) as f32).clamp(0., 1.);
        let width = (((end - start) / span) as f32).clamp(0., 1. - left);
        div()
            .flex_1()
            .min_w_0()
            .flex()
            .items_center()
            .child(div().flex_none().w(relative(left * 0.8)))
            .child(
                fill.flex_none()
                    .w(relative(width * 0.8))
                    .min_w(px(space::X1))
                    .h(px(space::X2_5)),
            )
            .child(
                div()
                    .flex_none()
                    .pl(px(space::X2))
                    .type_size(TypeScale::Small)
                    .text_color(p.text_muted)
                    .child(label),
            )
            .children(tag.map(|t| div().pl(px(space::X2)).child(t)))
    }

    fn axis_head(d: &Loaded, p: &Palette) -> Div {
        let (a, b) = (d.trace.from, d.trace.to);
        let l = format::lang();
        div()
            .flex()
            .items_center()
            .h(px(tokens::CONTROL_H_SM))
            .px(px(space::X4))
            .border_b_1()
            .border_color(p.border)
            .type_size(TypeScale::Small)
            .text_color(p.text_dim)
            .child(
                div()
                    .w(px(LABEL_W))
                    .flex_none()
                    .child(t!("chat.trace.steps").into_owned()),
            )
            .child(
                // The ticks span the same 80% of the track the bars use.
                div().flex_1().flex().child(
                    div()
                        .w(relative(0.8))
                        .flex()
                        .justify_between()
                        .children((0..4).map(|k| format::duration((b - a) * k as f64 / 3., l))),
                ),
            )
    }

    /// One TraceRow: its icon tile, its title, its bar; selected, it carries the row wash.
    #[allow(clippy::too_many_arguments)]
    fn row(
        &self,
        d: &Loaded,
        t: usize,
        r: usize,
        title: String,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let turn = &d.trace.turns[t];
        let row = d.row(t, r);
        let l = format::lang();
        let step_kind = row
            .step_id
            .as_deref()
            .and_then(|id| turn.steps.iter().find(|s| s.id == id))
            .map(|s| s.kind);
        let (glyph, tint, tile) = match row.kind {
            Kind::Model | Kind::Estimated => (IconName::MessageCircle, p.text_secondary, p.bg_control),
            Kind::Failed => (IconName::X, p.danger, p.danger_soft),
            Kind::Wait => (IconName::Clock, p.warning, p.wait_soft),
            Kind::Switch => (IconName::Repeat, p.text_muted, p.bg_control),
            Kind::Pass => (IconName::Minus, p.text_muted, p.bg_control),
            Kind::Tool => (
                match step_kind {
                    Some(crate::net::types::WorkStepKind::Read | crate::net::types::WorkStepKind::Edit) => {
                        IconName::FileText
                    }
                    Some(crate::net::types::WorkStepKind::Run) => IconName::Terminal,
                    Some(crate::net::types::WorkStepKind::Delegate) => IconName::ArrowRight,
                    _ => IconName::Wrench,
                },
                p.text_secondary,
                p.bg_control,
            ),
        };
        let running = row
            .step_id
            .as_deref()
            .and_then(|id| turn.steps.iter().find(|s| s.id == id))
            .is_some_and(|s| s.status == WorkStepStatus::Running);
        let fill = match row.kind {
            Kind::Estimated => div().rounded_full().border_1().border_dashed().border_color(p.text_dim),
            Kind::Failed => div().rounded_full().bg(p.danger),
            Kind::Wait => div()
                .rounded_full()
                .border_1()
                .border_color(p.warning)
                .bg(pattern_slash(p.warning, 2., 4.)),
            Kind::Switch | Kind::Pass => div().rounded_full().bg(p.text_dim),
            _ if running => div().rounded_full().bg(p.accent),
            _ => div().rounded_full().bg(p.text_muted),
        };
        let tag = row.slowest.then(|| {
            pill(p)
                .h(px(space::X5))
                .px(px(space::X2))
                .bg(p.wait_soft)
                .text_color(p.warning)
                .child(t!("chat.trace.slowest").into_owned())
                .into_any_element()
        });
        let selected = self.selected == Some((t, r));
        let id = SharedString::from(format!("trace-row-{t}-{r}"));
        div()
            .id(id)
            .flex()
            .items_center()
            .h(px(tokens::CONTROL_H))
            .px(px(space::X4))
            .rounded(px(tokens::RADIUS_ITEM))
            .cursor_pointer()
            .when(selected, |s| s.bg(p.bg_hover))
            .hover(|s| s.bg(p.bg_hover))
            .on_click(cx.listener(move |this, _, _, cx| {
                this.selected = if this.selected == Some((t, r)) {
                    None
                } else {
                    Some((t, r))
                };
                cx.notify();
            }))
            .child(
                div()
                    .w(px(LABEL_W))
                    .flex_none()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .pl(px(space::X6))
                    .pr(px(space::X3))
                    .child(
                        div()
                            .flex_none()
                            .size(px(space::X6))
                            .rounded(px(tokens::RADIUS_TAG))
                            .bg(tile)
                            .flex()
                            .items_center()
                            .justify_center()
                            .child(icon(glyph, icon::XS).text_color(tint)),
                    )
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .truncate()
                            .type_size(TypeScale::Small)
                            .text_color(if matches!(row.kind, Kind::Switch | Kind::Pass) {
                                p.text_muted
                            } else {
                                p.text
                            })
                            .child(title),
                    ),
            )
            // A model switch is a moment, not a span: no time beside it.
            .child(Self::bar(
                d,
                row.started_at,
                row.ended_at,
                fill,
                if matches!(row.kind, Kind::Switch) {
                    String::new()
                } else {
                    format::step_duration(row_ms(row), l)
                },
                tag,
                p,
            ))
            .into_any_element()
    }

    /// TraceAgentHead: a turn's face, name, why it is there and its model; its bar spans the turn. It folds its rows.
    fn agent_head(&self, d: &Loaded, t: usize, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let turn = &d.trace.turns[t];
        let store = self.store.read(cx);
        let tone = store.tone(turn.agent_id.as_deref());
        let name = store.agent_name(turn.agent_id.as_deref());
        let model = turn
            .calls
            .last()
            .map(|c| crate::labels::model_name(&c.model, &store.models));
        let why = self.why_text(turn, cx);
        let line = match model {
            Some(m) => format!("{why} · {m}"),
            None => why,
        };
        let start = turn.started_at.unwrap_or(d.trace.from);
        let end = turn.ended_at.unwrap_or(d.trace.at);
        let cost: f64 = turn.calls.iter().filter_map(|c| c.cost).sum();
        let l = format::lang();
        let label = if cost > 0. {
            format!("{} · {}", format::duration(end - start, l), format::cost(cost))
        } else {
            format::duration(end - start, l)
        };
        let folded = self.folded.contains(&t);
        let live = matches!(turn.state, TraceTurnState::Running | TraceTurnState::Queued);
        let fill = div()
            .rounded_full()
            .bg(if live { p.accent } else { p.bg_control_hover });
        div()
            .id(SharedString::from(format!("trace-agent-{t}")))
            .flex()
            .items_center()
            .min_h(px(tokens::CONTROL_H_LG))
            .px(px(space::X4))
            .cursor_pointer()
            .on_click(cx.listener(move |this, _, _, cx| {
                if !this.folded.remove(&t) {
                    this.folded.insert(t);
                }
                cx.notify();
            }))
            .child(
                div()
                    .w(px(LABEL_W))
                    .flex_none()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .pr(px(space::X3))
                    .child(
                        icon(
                            if folded {
                                IconName::ChevronRight
                            } else {
                                IconName::ChevronDown
                            },
                            icon::XS,
                        )
                        .text_color(p.text_dim),
                    )
                    .child(AgentFace::new(SharedString::from(format!("trace-face-{t}")), tone).size(face::FACE_S))
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .flex()
                            .flex_col()
                            .child(
                                div()
                                    .truncate()
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .text_color(p.text)
                                    .child(name),
                            )
                            .child(
                                div()
                                    .truncate()
                                    .type_size(TypeScale::Small)
                                    .text_color(p.text_muted)
                                    .child(line),
                            ),
                    ),
            )
            .child(Self::bar(d, start, end, fill, label, None, p))
            .into_any_element()
    }

    /// The selected row's detail: how long, first token, tokens, cost, why this agent, the model switch, the output.
    fn detail(
        &self,
        d: &Loaded,
        t: usize,
        r: usize,
        title: String,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        let p = theme::palette(window);
        let turn = &d.trace.turns[t];
        let row = d.row(t, r);
        let l = format::lang();
        let name = self.agent_name(turn.agent_id.as_deref(), cx);
        let mut facts: Vec<(String, String)> = vec![(
            t!("chat.trace.duration").into_owned(),
            format::step_duration(row_ms(row), l),
        )];
        let mut eyebrow = name.clone();
        let mut code: Vec<String> = Vec::new();
        if let Some(call) = &row.call {
            let c = &call.data;
            eyebrow = format!(
                "{name} · {}",
                t!("chat.trace.callOf", n = call.seq as i64, of = call.of as i64)
            );
            if let Some(first) = c.first_token_at {
                facts.push((
                    t!("chat.trace.firstToken").into_owned(),
                    format::step_duration(first - c.started_at, l),
                ));
            }
            facts.push((t!("chat.trace.input").into_owned(), format::compact(c.input_tokens)));
            if c.cached_tokens > 0. {
                facts.push((t!("chat.trace.cached").into_owned(), format::compact(c.cached_tokens)));
            }
            facts.push((t!("chat.trace.output").into_owned(), format::compact(c.output_tokens)));
            if let Some(cost) = c.cost {
                facts.push((t!("chat.trace.cost").into_owned(), format::cost(cost)));
            }
        }
        if let Some(s) = row
            .step_id
            .as_deref()
            .and_then(|id| turn.steps.iter().find(|s| s.id == id))
        {
            code.extend(
                [s.detail.clone(), s.output.clone()]
                    .into_iter()
                    .filter(|x| !x.trim().is_empty()),
            );
        }
        let switches: Vec<String> = turn
            .switches
            .iter()
            .map(|sw| crate::labels::switch_text(sw, self.store.read(cx)))
            .collect();
        let section = |label: String, body: String| {
            div()
                .flex()
                .flex_col()
                .gap(px(space::X1))
                .pt(px(space::X3))
                .border_t_1()
                .border_color(p.border)
                .child(div().type_size(TypeScale::Small).text_color(p.text_muted).child(label))
                .child(div().type_size(TypeScale::Small).text_color(p.text).child(body))
        };
        div()
            .id("trace-detail")
            .w(px(DETAIL_W))
            .flex_none()
            .overflow_y_scroll()
            .flex()
            .flex_col()
            .gap(px(space::X3))
            .p(px(space::X5))
            .border_l_1()
            .border_color(p.border)
            .child(
                div()
                    .type_size(TypeScale::Small)
                    .text_color(p.text_muted)
                    .child(eyebrow),
            )
            .child(div().font_weight(FontWeight::SEMIBOLD).text_color(p.text).child(title))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X1_5))
                    .children(facts.into_iter().map(|(k, v)| {
                        div()
                            .flex()
                            .type_size(TypeScale::Small)
                            .child(div().flex_1().text_color(p.text_muted).child(k))
                            .child(div().text_color(p.text).child(v))
                    })),
            )
            .children(code.into_iter().map(|c| code_box(c, p.text_secondary, p)))
            .child(section(t!("chat.trace.why").into_owned(), self.why_text(turn, cx)))
            .children(
                (!switches.is_empty()).then(|| section(t!("chat.trace.switch").into_owned(), switches.join("\n"))),
            )
    }

    fn body(&self, d: Rc<Loaded>, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let p = theme::palette(window);
        let query = self.query.read(cx).value().to_string();
        let mut groups: Vec<AnyElement> = Vec::new();
        for (t, turn) in d.trace.turns.iter().enumerate() {
            let titled: Vec<(usize, String)> = turn
                .rows
                .iter()
                .enumerate()
                .map(|(r, row)| (r, self.title(row, cx)))
                .filter(|(_, title)| rules::matches(title, &query))
                .collect();
            if titled.is_empty() && !query.trim().is_empty() {
                continue;
            }
            groups.push(self.agent_head(&d, t, window, cx));
            if !self.folded.contains(&t) || !query.trim().is_empty() {
                for (r, title) in titled {
                    groups.push(self.row(&d, t, r, title, window, cx));
                }
            }
        }
        let empty = groups.is_empty().then(|| {
            div()
                .flex()
                .items_center()
                .px(px(space::X6))
                .py(px(space::X4))
                .type_size(TypeScale::Small)
                .text_color(p.text_muted)
                .child(
                    div()
                        .flex_1()
                        .child(t!("chat.trace.nothing", query = query.trim()).into_owned()),
                )
                .child(
                    Button::new("trace-clear", t!("chat.trace.clear").into_owned())
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(cx.listener(|this, _, window, cx| {
                            this.query.update(cx, |q, cx| q.set_value("", window, cx));
                        })),
                )
        });
        let detail = self.selected.and_then(|(t, r)| {
            let row = d.trace.turns.get(t)?.rows.get(r)?;
            let title = self.title(row, cx);
            Some(self.detail(&d, t, r, title, window, cx))
        });
        div()
            .flex_1()
            .min_h_0()
            .flex()
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .flex()
                    .flex_col()
                    .child(Self::axis_head(&d, p))
                    .child(
                        div()
                            .id("trace-rows")
                            .flex_1()
                            .min_h_0()
                            .overflow_y_scroll()
                            .py(px(space::X1))
                            .children(groups)
                            .children(empty),
                    ),
            )
            .children(detail)
    }
}

impl Render for TraceView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl TraceView {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let content = match &self.data {
            Remote::Loading => div()
                .flex()
                .flex_col()
                .gap(px(space::X3))
                .p(px(space::X6))
                .child(crate::ui::skeleton::rows("trace-loading", 6, window, cx))
                .into_any_element(),
            Remote::Failed => div()
                .flex_1()
                .flex()
                .flex_col()
                .items_center()
                .justify_center()
                .gap(px(space::X2))
                .child(icon(IconName::CircleAlert, icon::MD).text_color(p.text_secondary))
                .child(
                    div()
                        .font_weight(FontWeight::SEMIBOLD)
                        .text_color(p.text)
                        .child(t!("chat.trace.failed").into_owned()),
                )
                .child(
                    div()
                        .type_size(TypeScale::Small)
                        .text_color(p.text_muted)
                        .child(t!("chat.trace.failedHint").into_owned()),
                )
                .child(
                    Button::new("trace-retry", t!("common.retry").into_owned())
                        .variant(Variant::Secondary)
                        .size(Size::Sm)
                        .on_click(cx.listener(|this, _, _, cx| this.retry(cx))),
                )
                .into_any_element(),
            Remote::Ready(d) => {
                let d = d.clone();
                div()
                    .flex_1()
                    .min_h_0()
                    .flex()
                    .flex_col()
                    .child(self.totals(&d, p))
                    .child(self.body(d, window, cx))
                    .into_any_element()
            }
        };
        div()
            .track_focus(&self.focus)
            .on_key_down(cx.listener(|this, e: &KeyDownEvent, window, cx| {
                if e.keystroke.modifiers.platform && e.keystroke.key == "f" {
                    this.query.update(cx, |q, cx| q.focus(window, cx));
                    cx.stop_propagation();
                }
            }))
            .w(px(WIDTH))
            .h(px(HEIGHT))
            .flex()
            .flex_col()
            .text_color(p.text)
            .child(self.header(window, cx))
            .child(content)
    }
}
