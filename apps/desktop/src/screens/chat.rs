// One chat (the web app's src/features/chat.tsx, prototype Chat): the timeline in the kit's MessageScroller (virtualised,
// follows the tail while you're there, keeps your place when you scroll up), then what waits for you, the queue, the
// Stop pill and the composer with the chat's model.
// - You: a bubble on the right (the prototype's 16/16/6/16 corners), copy and time on hover.
// - Replies: the agent's face and name (not in a solo chat, nor when it continues its own reply within 5 minutes);
//   the text cut where its steps began, each run of steps one line ("Read 2 files and ran 3 commands") that opens to
//   them; how it ended (stopped, a limit, or Failed with the error and Try again / Continue).
// - A live turn: its steps as they happen, the text revealed smoothly (a few frames per delta, not in jumps), and a
//   status line (the working ring, what it does now, how long once past 5s) that breathes.
// - New rows fade in and rise (motion::enter); the history already there doesn't animate.
// This file holds the screen itself (its state, the event stream, the rows, the composer's area, the layout); each part
// it draws lives in screens/chat/: builder (create agents), send (submit, queue, stop, model), history (your messages,
// rewind, undo), reply, live (the reply being written), work (steps), receipt (an approval's outcome), and the side
// panel with its tabs (side, files, git), the crew drawer, context and attachments.
use std::{
    cell::{Cell, RefCell},
    collections::{HashMap, HashSet},
    rc::Rc,
    time::Duration,
};

use gpui_kit::{
    assets::IconName,
    base::input::TextareaState,
    component::message_scroller::{MessageScroller, MessageScrollerState},
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use serde_json::json;
use zorel_reactive::Signal;

mod attachments;
mod browser_card;
mod builder;
mod context;
mod crew;
mod feed;
mod files;
mod find;
mod git;
mod history;
mod live;
mod message;
mod processes;
mod receipt;
mod reply;
mod send;
pub mod side;
mod task;
mod trace;
mod transcript;
mod tray;
mod work;

use self::{
    feed::{Feed, token_turn},
    live::{LiveReply, LiveSignals, LiveStream},
    message::MessageRow,
    reply::*,
    transcript::Transcript,
    work::*,
};

use crate::state::remote::Remote;
use crate::ui::type_scale::{Step as TypeScale, TypeStep};
use crate::{
    bind::{self, Binding},
    format,
    i18n::tn,
    net::{
        rpc::Rpc,
        types::{Message, MessageRole, Step, StepStatus, SubscribeChatItem, WorkStep, WorkStepStatus},
    },
    runtime,
    screens::{
        agent_page::powers::{Powers, PowersEvent},
        agents::copies as agents_copies,
        approval,
        composer::{Composer, Draft},
        model_picker::{ModelChoice, ModelPicker},
    },
    state::{
        chat::ChatLog,
        steps::{self, Piece, Summed, Tone},
        store::Store,
    },
    theme::{self, tokens, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        code::MONO,
        face::{self, AgentFace, FaceState},
        icon::{self, icon},
        loader::Loader,
        markdown::{self, Block},
        motion,
        shimmer::shimmer,
        space, step_tree,
    },
};

/// A reply continues the previous one (no face, no name) when the same agent answers within this.
const CONTINUES_MS: f64 = 5. * 60. * 1000.;
/// Frames a revealed delta takes to show (the web's ~6).
const REVEAL_FRAMES: usize = 6;

pub enum ChatEvent {
    Navigate(crate::route::Route),
    /// Start a chat with an agent (the Builder's "made" list).
    ChatWith(String),
}

impl EventEmitter<ChatEvent> for ChatScreen {}

/// What a list row shows.
#[derive(Clone, PartialEq)]
enum Row {
    Message(usize),
    /// A note between messages (state/chat.rs › Note), by index.
    Note(usize),
    /// The chat's summary of its earlier messages: first in the list, a disclosure (feed.rs `summary`).
    Summary,
    Live(String),
    /// A memory kept in this chat (its id); its line offers Undo (memory_chip.rs).
    Memory(String),
    Empty,
    /// The Builder's chat: its intro before the first message, its proposal, the agents it made.
    Intro,
    Proposal,
    Creating,
    Created,
}

/// An entity row as the list draws it: its entity, its key and whether it just entered. The list draws these without
/// asking the chat (transcript.rs), so a chat update or a list layout never redraws a finished row (measured: a list layout
/// draws finished rows only when the visible window shifts).
#[derive(Clone)]
pub(super) struct RowView {
    pub(super) view: AnyView,
    pub(super) key: String,
    pub(super) fresh: bool,
}

impl RowView {
    pub(super) fn draw(&self) -> AnyElement {
        frame_row(self.view.clone().into_any_element(), &self.key, self.fresh)
    }
}

/// A row's frame: the column's width and padding, and a fade and rise when the row is new (once).
fn frame_row(body: AnyElement, key: &str, fresh: bool) -> AnyElement {
    let row = div()
        .w_full()
        .max_w(px(crate::ui::layout::PAGE_W))
        .mx_auto()
        .px(px(space::X6))
        .py(px(space::X2_5))
        .child(body);
    if fresh {
        motion::enter(row, SharedString::from(format!("enter-{key}")), motion::ENTER_MS, 8.)
    } else {
        row.into_any_element()
    }
}

/// A chat with the Builder (spec 018): what was edited on its proposal before Create, and whether Create is on its way.
#[derive(Default)]
struct BuilderMode {
    edits: Vec<crate::screens::proposal::Edit>,
    editing: Option<usize>,
    pickers: HashMap<usize, Entity<ModelPicker>>,
    /// The reach editor of each proposed agent (its access and permissions, drawn as the Tools tab draws them), with the
    /// subscription that writes its changes into the edit. Made when its drawer opens (builder.rs `reach_of`).
    reach: HashMap<usize, (Entity<Powers>, Subscription)>,
    busy: bool,
    /// The proposal these edits belong to (a new one starts from what the Builder proposed).
    approval: Option<String>,
}

pub struct ChatScreen {
    chat_id: String,
    store: Entity<Store>,
    rpc: Rpc,
    /// The state the rows draw from and a token moves (feed.rs), shared with the rows and the event stream.
    feed: Rc<Feed>,
    scroller: Entity<MessageScrollerState>,
    /// The list host (transcript.rs): it draws when the scroll state moves (and, through that state, so does the chat).
    transcript: Entity<Transcript>,
    /// The entity rows the list draws without asking the chat (see `RowView`), by index.
    row_views: Rc<RefCell<Vec<Option<RowView>>>>,
    /// The live replies' entities (live.rs) and the finished messages' entities (message.rs), by turn and by id: a row
    /// is made on first use and kept, so a list that draws again reuses it.
    live: HashMap<String, Entity<LiveReply>>,
    messages: HashMap<String, Entity<MessageRow>>,
    /// Whether the list was scrolled away from its latest row when last looked at (the jump button).
    scrolled_up: bool,
    /// The message a link opened the chat at, when it has not arrived yet: revealed once it is in the chat (`reveal`).
    pending_reveal: Option<String>,
    /// The request whose answer did not land (the store's `DecisionMissed`): the tray says it is gone (parity 2.8).
    approval_gone: Option<String>,
    /// Which decision the pending tray shows (tray.rs).
    tray_at: usize,
    composer: Entity<Composer>,
    /// The chat's background processes, counted in its header (parity 6.30).
    pub processes: Entity<processes::ChatProcesses>,
    /// The box's hint as last set ("Message {lead}", or the proposal's): set again only when it changes.
    placeholder_for: Option<String>,
    model: Entity<ModelPicker>,
    /// Messages written while a reply runs: sent one at a time when the chat is idle.
    queue: Vec<Draft>,
    /// The queue's head is on its way (the next waits for it, so two never leave at once).
    draining: bool,
    /// What "Send now" did (an i18n key), shown for a few seconds.
    sent: Option<&'static str>,
    answers: HashMap<String, Entity<TextareaState>>,
    /// The crew drawer (who is in the chat and what each does), and the agents whose card is open in it.
    crew_agent: Option<String>,
    /// The attachment open in the viewer.
    viewing: Option<crate::net::types::Attachment>,
    /// The side panel (screens/chat/side.rs) while open, the turns' diffs fetched so far, its width and a drag of it.
    side: Option<side::Side>,
    files: files::Files,
    /// The project's files as "@" offers them (paths; read with the Files tab, see `ensure_mention_files`).
    mention_files: Rc<RefCell<Vec<String>>>,
    git: git::Git,
    /// The channel parts of the side panel: Members, Worktrees and the Alterações picker (side/channel.rs).
    channel: side::channel::Channel,
    /// The Terminal tab's shells (alive while the chat is open) and the one shown.
    shells: Vec<Entity<crate::screens::terminal::Shell>>,
    shell_at: usize,
    browser: Option<Entity<crate::screens::browser::Browser>>,
    diffs: HashMap<String, Remote<Rc<side::TurnDiff>>>,
    side_width: f32,
    /// How wide the chat and its side panel are together (measured each frame): the panel leaves the chat its room.
    room: Rc<std::cell::Cell<f32>>,
    resizing: Option<(f32, f32)>,
    /// A task a teammate was given from this chat, open beside it.
    task: Option<Entity<ChatScreen>>,
    /// How full the next turn's context is (screens/chat/context.rs), read on open and after each turn.
    context: Signal<Option<crate::net::types::ContextUsage>>,
    /// The header's signals (app.rs draws them): whether the side panel is open, and what the turns changed (+/−).
    header_side: Signal<bool>,
    header_delta: Signal<(f64, f64)>,
    _subscriptions: Vec<Subscription>,
}

impl ChatScreen {
    pub fn new(chat_id: String, store: Entity<Store>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        // A decision that did not land for one of this chat's requests: the tray says it is gone (parity 2.8).
        cx.subscribe(&store, |this, _, missed: &crate::state::store::DecisionMissed, cx| {
            if missed.chat_id.as_deref() == Some(this.chat_id.as_str()) {
                this.approval_gone = Some(missed.approval_id.clone());
                cx.notify();
            }
        })
        .detach();
        let rpc = store.read(cx).rpc.clone();
        // One row from the start: the placeholder (`Row::Empty`) until the history arrives.
        let scroller = cx.new(|cx| MessageScrollerState::new(1, cx));
        let feed = Rc::new(Feed {
            chat_id: chat_id.clone(),
            store: store.clone(),
            chat: cx.entity().downgrade(),
            scroller: scroller.clone(),
            log: Default::default(),
            rows: RefCell::new(vec![Row::Empty]),
            loaded: Cell::new(false),
            fresh: Default::default(),
            live: Default::default(),
            live_text: Default::default(),
            dirty: Default::default(),
            frame_pending: Cell::new(false),
            ticking: Cell::new(false),
            open: Default::default(),
            copied: Default::default(),
            undo_errors: Default::default(),
            parsed: Default::default(),
            chat_titles: Default::default(),
            images: Default::default(),
            browser_pictures: Default::default(),
            browser_shown: Default::default(),
            browser_polls: Default::default(),
            builder: Default::default(),
            marked: Default::default(),
            continuing: Default::default(),
            trace: Default::default(),
        });
        // Zorel's direct chat is in Builder mode wherever it opens (its proposals preview on the side).
        let zorel_direct = {
            let s = store.read(cx);
            s.chat(&chat_id).is_some_and(
                |c| matches!(c.agent_ids.as_slice(), [only] if s.agent(only).is_some_and(crate::state::crew::is_zorel)),
            )
        };
        if zorel_direct {
            feed.builder.replace(Some(BuilderMode::default()));
        }
        let row_views: Rc<RefCell<Vec<Option<RowView>>>> = Default::default();
        let transcript = {
            let (feed, views) = (feed.clone(), row_views.clone());
            let id = SharedString::from(format!("chat-{chat_id}"));
            cx.new(|_| Transcript::new(feed, id, views))
        };
        let view = cx.entity().downgrade();
        let composer = cx.new(|cx| {
            let on_submit: crate::screens::composer::OnSubmit = Rc::new(move |draft, window, cx| {
                let _ = view.update(cx, |this, cx| this.submit(draft, window, cx));
            });
            Composer::new(t!("composer.placeholder").into_owned(), false, on_submit, window, cx)
        });
        let view = cx.entity().downgrade();
        let set_up_view = view.clone();
        let on_change: crate::screens::model_picker::OnChange = Rc::new(move |choice, _, cx| {
            let _ = view.update(cx, |this, cx| this.set_model(choice, cx));
        });
        // Set up opens the provider's page as a route (parity 6.17).
        let model = cx.new(|cx| {
            ModelPicker::new(store.clone(), true, on_change, window, cx)
                .with_automatic()
                .on_set_up(Rc::new(move |page, _, cx| {
                    let _ = set_up_view.update(cx, |_, cx| {
                        cx.emit(ChatEvent::Navigate(crate::route::Route::Settings {
                            section: crate::screens::settings::Section::Providers,
                            provider: Some(page.to_string()),
                            skill: None,
                        }))
                    });
                }))
        });
        Self::sync_model(&store, &chat_id, &model, cx);
        // Under the box: the model and the context (Stop lives on the running reply).
        // The context is a signal the tools row reads, so the composer depends on it and not on the chat (the chat
        // keeps it current, see `context`). A chat has no access level: each agent works at its own (on its page).
        let usage: Signal<Option<crate::net::types::ContextUsage>> = Signal::new(None);
        let (tools, chat) = (model.clone(), cx.entity().downgrade());
        let usage_read = usage.clone();
        composer.update(cx, |c, _| {
            c.set_tools(Rc::new(move |window, _| {
                let context = usage_read.with(|u| u.clone());
                let meter = context::meter(chat.clone(), context, window);
                // Under the box (the owner's call): the model, and at the far right the context ring.
                div()
                    .w_full()
                    .flex()
                    .flex_wrap()
                    .items_center()
                    .gap(px(space::X2))
                    .child(tools.clone())
                    .child(div().flex_1())
                    .child(meter)
                    .into_any_element()
            }))
        });
        // The engine's own slash commands for this chat (Claude Code's built-in, the user's, the project's).
        let commands: Rc<std::cell::RefCell<Vec<crate::net::types::EngineCommand>>> = Default::default();
        let mention_files: Rc<RefCell<Vec<String>>> = Default::default();
        let sources = Self::sources(
            &chat_id,
            &store,
            commands.clone(),
            mention_files.clone(),
            cx.entity().downgrade(),
        );
        let more = Self::more(&chat_id, &store, cx.entity().downgrade());
        composer.update(cx, |c, _| {
            c.set_sources(sources);
            c.set_more(more);
        });
        let usage_watch = usage.clone();
        composer.update(cx, |c, cx| {
            c.watch(cx, move || {
                usage_watch.with(|_| ());
            })
        });
        composer.update(cx, |c, cx| c.focus(window, cx));
        {
            let (http, path, commands) = (
                store.read(cx).http.clone(),
                format!("/api/chats/{chat_id}/commands"),
                commands.clone(),
            );
            cx.spawn(async move |_, _| {
                if let Ok(Ok(list)) =
                    runtime::spawn(async move { http.get::<crate::net::types::ChatsCommandsSuccess>(&path).await })
                        .await
                {
                    *commands.borrow_mut() = list.0;
                }
            })
            .detach();
        }
        let (header_side, header_delta) = (Signal::new(false), Signal::new((0., 0.)));
        // What was queued here before (kept in the preferences, so a chat switch or a restart keeps it).
        let queue = Self::restored_queue(&chat_id, cx);
        let subscriptions = vec![
            // Names, hues, the chat's model; the empty chat's hint follows who is in it (its height too).
            cx.observe(&store, |this, _, cx| {
                this.feed.chat_titles.borrow_mut().take();
                Self::sync_model(&this.store, &this.chat_id, &this.model, cx);
                if *this.feed.rows.borrow() == [Row::Empty] {
                    this.relayout_all(cx);
                } else {
                    this.relayout(cx);
                    cx.notify();
                }
            }),
            // The jump button shows while the list is scrolled up: the chat draws again when that changes, not on every
            // remeasure (a token of a live reply remeasures its row).
            cx.observe(&scroller, |this, scroller, cx| {
                let up = scroller.read(cx).is_scrolled_up();
                if up != this.scrolled_up {
                    this.scrolled_up = up;
                    cx.notify();
                }
            }),
            // The header follows the chat whenever it notifies (see `publish_header`).
            cx.observe_self(|this, _| this.publish_header()),
        ];
        let mut events = rpc.stream::<SubscribeChatItem>("subscribeChat", Some(json!({ "chatId": chat_id })));
        let events_feed = feed.clone();
        cx.spawn(async move |this, cx| {
            while let Some(event) = events.recv().await {
                // A token moves the shared state and the live replies' signals only: the screen is not updated for it.
                if token_turn(&event).is_some() {
                    if this.upgrade().is_none() {
                        return; // the screen is gone; dropping `events` stops the stream
                    }
                    let feed = events_feed.clone();
                    cx.update(|cx| feed.token(event, cx));
                } else if this.update(cx, |this, cx| this.apply(event, cx)).is_err() {
                    return; // the screen is gone; dropping `events` stops the stream
                }
            }
        })
        .detach();
        // The header's processes (6.30): See all opens Settings › Processes, through this screen's navigation.
        let processes = cx.new(|cx| processes::ChatProcesses::new(chat_id.clone(), store.clone(), cx));
        cx.subscribe(&processes, |_, _, _: &processes::ProcessesEvent, cx| {
            cx.emit(ChatEvent::Navigate(crate::route::Route::Settings {
                section: crate::screens::settings::Section::Processes,
                provider: None,
                skill: None,
            }));
        })
        .detach();
        Self {
            chat_id,
            store,
            processes,
            rpc,
            feed,
            scroller,
            transcript,
            row_views,
            live: HashMap::new(),
            messages: HashMap::new(),
            scrolled_up: false,
            pending_reveal: None,
            approval_gone: None,
            tray_at: 0,
            composer,
            placeholder_for: None,
            model,
            queue,
            draining: false,
            sent: None,
            answers: HashMap::new(),
            crew_agent: None,
            viewing: None,
            side: None,
            files: files::Files::default(),
            mention_files,
            git: git::Git::default(),
            channel: Default::default(),
            shells: Vec::new(),
            shell_at: 0,
            browser: None,
            diffs: HashMap::new(),
            side_width: Self::initial_side_width(cx),
            room: Rc::new(std::cell::Cell::new(0.)),
            resizing: None,
            task: None,
            context: usage,
            header_side,
            header_delta,
            _subscriptions: subscriptions,
        }
    }

    /// The picker shows the chat's model. Run when the store changes and at construction, not on each draw: an update
    /// during a draw makes the next draw of the chat build it again.
    fn sync_model(store: &Entity<Store>, chat_id: &str, model: &Entity<ModelPicker>, cx: &mut App) {
        let mut choice = {
            let store = store.read(cx);
            let Some(chat) = store.chat(chat_id) else {
                return;
            };
            ModelChoice {
                model: chat.model.clone(),
                account_id: chat.account_id.clone(),
                effort: chat.effort.map(|e| e.to_string()),
                pinned: true,
            }
        };
        // The engine does not report a chat's pin yet (`modelPinned`, from the backend): the person's choice stands
        // until it does, so "Automatic" is not undone by the store's reload.
        choice.pinned = model.read(cx).pinned();
        model.update(cx, |m, cx| m.set_value(choice, cx));
    }

    /// The header's signals (app.rs reads them instead of the chat, so a chat notify does not redraw the whole app).
    pub(crate) fn header_signals(&self) -> (Signal<bool>, Signal<(f64, f64)>) {
        (self.header_side.clone(), self.header_delta.clone())
    }

    /// Publishes what the header shows after each change of the chat (`observe_self`).
    fn publish_header(&mut self) {
        self.header_side.set(self.side_open());
        self.header_delta.set(self.delta());
    }

    fn apply(&mut self, event: SubscribeChatItem, cx: &mut Context<Self>) {
        self.apply_event(event, cx);
        // A message the chat was opened on (a link) may arrive now: it is revealed then.
        if let Some(at) = self.pending_reveal.clone() {
            self.reveal(&at, cx);
        }
    }

    fn apply_event(&mut self, event: SubscribeChatItem, cx: &mut Context<Self>) {
        let snapshot = matches!(event, SubscribeChatItem::Snapshot { .. });
        // The context changes with each turn: read it when we arrive and when a turn ends.
        let ended = matches!(
            event,
            SubscribeChatItem::Snapshot { .. }
                | SubscribeChatItem::TurnCompleted { .. }
                | SubscribeChatItem::TurnFailed { .. }
                | SubscribeChatItem::Interrupted { .. }
        );
        let turn_moved = ended
            || matches!(
                event,
                SubscribeChatItem::TurnStarted { .. } | SubscribeChatItem::Failover { .. }
            );
        // Memories learned here (kept at once or waiting for you) show as chips: read the list again.
        if matches!(event, SubscribeChatItem::Remembered { .. }) {
            self.store.update(cx, |s, cx| s.reload_memories(cx));
        }
        // An agent's own copy in this chat was dropped (its turn ended with nothing in it): read the chats again, so
        // its card goes without reopening the chat.
        if matches!(event, SubscribeChatItem::WorktreeRemoved { .. }) {
            self.store.update(cx, |s, cx| s.reload_chats(cx));
        }
        let known: HashSet<String> = self.feed.log.borrow().messages.iter().map(|m| m.id.clone()).collect();
        self.feed.log.borrow_mut().apply(event);
        if turn_moved {
            self.feed.ping_trace(cx);
        }
        if ended {
            self.load_context(cx);
            // A turn may have changed the folder: the tree and the open files that nobody edited are read again.
            if self.files.list.is_some() {
                self.load_files(cx);
                self.reread_open_files(cx);
            }
        }
        // A decision made: "Creating" lasts until the Builder's turn ends, not for good.
        let idle = self.feed.log.borrow().turns.is_empty();
        if let Some(mode) = self.feed.builder.borrow_mut().as_mut()
            && mode.busy
            && idle
        {
            mode.busy = false;
        }
        if snapshot {
            self.feed.loaded.set(true);
            self.ensure_mention_files(cx);
            // Text already written when we arrive shows at once.
            let written: Vec<(String, usize)> = self
                .feed
                .log
                .borrow()
                .partial
                .iter()
                .map(|(turn, text)| (turn.clone(), text.chars().count()))
                .collect();
            for (turn, chars) in written {
                self.feed.signals_of(&turn).shown.set(chars);
            }
        } else if self.feed.loaded.get() {
            let log = self.feed.log.borrow();
            let mut fresh = self.feed.fresh.borrow_mut();
            for m in &log.messages {
                if !known.contains(&m.id) {
                    fresh.insert(m.id.clone());
                }
            }
            for turn in &log.turns {
                fresh.insert(turn.id.clone());
            }
        }
        self.settle_live();
        // The live replies read what is on screen before they draw again; a frame follows for what is still revealed.
        self.feed.sync_live_streams();
        self.relayout(cx);
        // The history arrived: rows drawn while loading (the empty chat's placeholder) change height with the same
        // identity, so measure them again.
        if snapshot {
            self.relayout_all(cx);
        }
        self.feed.clone().tick(cx);
        // A frame is only needed while some text is still to be revealed (an idle chat schedules nothing).
        if self.feed.behind() {
            self.feed.clone().schedule_frame(cx);
        }
        self.drain(cx);
        // Every row draws again with the chat: they observe it (live.rs, message.rs). A token never gets here.
        cx.notify();
    }

    /// The live entities follow the log: a turn that is over loses its entity, and its signals (feed.rs).
    fn settle_live(&mut self) {
        let turns: HashSet<String> = self.feed.log.borrow().turns.iter().map(|t| t.id.clone()).collect();
        self.live.retain(|turn, _| turns.contains(turn));
        self.feed.settle_signals(&turns);
    }

    /// Brings the rows and the list up to date (the rows are the feed's; the entities of the new ones are made here).
    fn relayout(&mut self, cx: &mut Context<Self>) {
        self.feed.place_rows(cx);
        self.refresh_row_views(cx);
    }

    /// The list's registry (see `RowView`): each entity row by index, with whether it just entered.
    fn refresh_row_views(&mut self, cx: &mut Context<Self>) {
        let rows = self.feed.rows.borrow().clone();
        let mut views = Vec::with_capacity(rows.len());
        for row in &rows {
            let view = match row {
                Row::Message(i) => {
                    let id = self.feed.log.borrow().messages[*i].id.clone();
                    let entity = self.message_entity(&id, cx);
                    Some(RowView {
                        view: entity.into(),
                        fresh: self.feed.fresh.borrow().contains(&id),
                        key: id,
                    })
                }
                Row::Live(turn) => {
                    let entity = self.live_entity(turn, cx);
                    Some(RowView {
                        view: entity.into(),
                        fresh: self.feed.fresh.borrow().contains(turn),
                        key: turn.clone(),
                    })
                }
                _ => None,
            };
            views.push(view);
        }
        *self.row_views.borrow_mut() = views;
    }

    /// A live turn's entity (made on first use, when its row first draws).
    fn live_entity(&mut self, turn: &str, cx: &mut Context<Self>) -> Entity<LiveReply> {
        if let Some(entity) = self.live.get(turn) {
            return entity.clone();
        }
        let (feed, signals, chat) = (self.feed.clone(), self.feed.signals_of(turn), cx.entity());
        let turn = turn.to_string();
        let entity = cx.new(|cx| LiveReply::new(feed, &chat, turn.clone(), signals, cx));
        self.live.insert(turn, entity.clone());
        entity
    }

    /// A finished message's entity (made on first use, when its row first draws).
    fn message_entity(&mut self, id: &str, cx: &mut Context<Self>) -> Entity<MessageRow> {
        if let Some(entity) = self.messages.get(id) {
            return entity.clone();
        }
        let (feed, chat) = (self.feed.clone(), cx.entity());
        let id = id.to_string();
        let entity = cx.new(|cx| MessageRow::new(feed, &chat, id.clone(), cx));
        self.messages.insert(id, entity.clone());
        entity
    }

    /// Opens the conversation at one message (a link to a reply, the Work tab's run): it is scrolled into view and
    /// marked for a moment, as the web's deep link does. Nothing happens when the message is not in the chat.
    pub fn reveal(&mut self, message: &str, cx: &mut Context<Self>) {
        let ix = {
            let log = self.feed.log.borrow();
            self.feed
                .rows
                .borrow()
                .iter()
                .position(|r| matches!(r, Row::Message(i) if log.messages.get(*i).is_some_and(|m| m.id == message)))
        };
        let Some(ix) = ix else {
            self.pending_reveal = Some(message.to_string());
            return;
        };
        self.pending_reveal = None;
        self.scroller.update(cx, |s, cx| {
            s.scroll_to_item(ix, cx);
        });
        *self.feed.marked.borrow_mut() = Some(message.to_string());
        cx.notify();
        cx.spawn(async move |this, cx| {
            cx.background_executor().timer(Duration::from_millis(2400)).await;
            let _ = this.update(cx, |this, cx| {
                *this.feed.marked.borrow_mut() = None;
                cx.notify();
            });
        })
        .detach();
    }

    fn copy(&mut self, id: String, text: String, cx: &mut Context<Self>) {
        cx.write_to_clipboard(ClipboardItem::new_string(text));
        *self.feed.copied.borrow_mut() = Some(id.clone());
        cx.notify();
        cx.spawn(async move |this, cx| {
            cx.background_executor().timer(Duration::from_millis(1200)).await;
            let _ = this.update(cx, |this, cx| {
                let shown = this.feed.copied.borrow().as_deref() == Some(&id);
                if shown {
                    *this.feed.copied.borrow_mut() = None;
                    cx.notify();
                }
            });
        })
        .detach();
    }

    fn toggle(&mut self, key: String, cx: &mut Context<Self>) {
        let was_open = self.feed.open.borrow_mut().remove(&key);
        if !was_open {
            self.feed.open.borrow_mut().insert(key);
        }
        self.relayout_all(cx);
    }

    /// Something inside a row changed size (a fold opened): every row is measured again.
    fn relayout_all(&mut self, cx: &mut Context<Self>) {
        let count = self.feed.rows.borrow().len();
        self.scroller.update(cx, |s, cx| s.remeasure_items(0..count, cx));
        cx.notify();
    }

    /// Who answers the next message (the web's followUpOf): the teammate the last message named with @, when it was the
    /// one that answered; None leaves it to the lead.
    fn follow_up_name(&self, cx: &App) -> Option<String> {
        let log = self.feed.log.borrow();
        let last = log.messages.iter().rposition(|m| m.role == MessageRole::User)?;
        let answered = log.messages[last + 1..]
            .iter()
            .rev()
            .find(|m| m.role != MessageRole::User)?
            .agent_id
            .clone();
        let text = log.messages[last].text.to_lowercase();
        let named = crate::state::crew::mentions(&text);
        let store = self.store.read(cx);
        let agents: Vec<&crate::net::types::Agent> = store
            .chat(&self.chat_id)?
            .agent_ids
            .iter()
            .filter_map(|id| store.agent(id))
            .collect();
        // The lead is the first agent; a teammate named (and answering) is one of the rest.
        agents
            .iter()
            .skip(1)
            .find(|a| {
                answered.as_deref() == Some(a.id.as_str()) && named.contains(&crate::state::crew::handle_of(&a.name))
            })
            .map(|a| a.name.clone())
    }

    /// Every route hit its usage limit: the chat goes on by itself at the reset, until you cancel or write (the web's
    /// resumesAt notice).
    fn resumes(&self, window: &mut Window, cx: &mut Context<Self>) -> Option<AnyElement> {
        let p = theme::palette(window);
        let at = self.store.read(cx).chat(&self.chat_id)?.resume_at?;
        let when = format::time(at, format::now_ms(), format::lang());
        Some(
            div()
                .flex()
                .items_center()
                .gap(px(space::X3))
                .px(px(space::X3))
                .py(px(space::X2))
                .rounded(px(tokens::RADIUS_CARD))
                .border_1()
                .border_color(p.border)
                .child(icon(IconName::Clock, icon::MD).text_color(p.warning))
                .child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .type_size(TypeScale::Body)
                        .text_color(p.text_secondary)
                        .child(t!("chat.resumesAt", time = when).into_owned()),
                )
                .child(
                    Button::new("chat-resume-cancel", t!("common.cancel").into_owned())
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(cx.listener(|this, _, _, cx| this.cancel_resume(cx))),
                )
                .into_any_element(),
        )
    }

    /// Cancels the timed resume (PATCH resumeAt null), then reads the chats again.
    fn cancel_resume(&mut self, cx: &mut Context<Self>) {
        let store = self.store.read(cx);
        let (http, path) = (store.http.clone(), format!("/api/chats/{}", self.chat_id));
        let reload = self.store.downgrade();
        cx.spawn(async move |_, cx| {
            let done = runtime::spawn(async move {
                http.patch::<_, serde_json::Value>(&path, &json!({ "resumeAt": null }))
                    .await
            })
            .await;
            if let Ok(Err(e)) = done {
                eprintln!("resume: {e}");
            }
            let _ = reload.update(cx, |s, cx| s.reload_chats(cx));
        })
        .detach();
    }

    /// The teammates an agent here waits on: a line each, and the task it gave, opened beside the chat (the web's waits).
    fn waits(&self, window: &mut Window, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let p = theme::palette(window);
        let store = self.store.read(cx);
        let Some(status) = store.status(&self.chat_id) else {
            return Vec::new();
        };
        status
            .waits
            .iter()
            .map(|wait| {
                let label = crate::labels::wait_label(wait, store);
                let task = wait.task_chat_id.clone();
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X3))
                    .px(px(space::X3))
                    .py(px(space::X2))
                    .rounded(px(tokens::RADIUS_CARD))
                    .border_1()
                    .border_color(p.border)
                    .child(icon(IconName::Clock, icon::MD).text_color(p.text_muted))
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .type_size(TypeScale::Body)
                            .text_color(p.text_secondary)
                            .child(label),
                    )
                    .children(task.map(|id| {
                        Button::new(
                            SharedString::from(format!("wait-task-{id}")),
                            t!("status.openTask").into_owned(),
                        )
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(cx.listener(move |this, _, window, cx| this.open_task(id.clone(), window, cx)))
                    }))
                    .into_any_element()
            })
            .collect()
    }

    /// What waits above the box: approvals and questions of this chat and the queue (Stop is in the reply and the box).
    fn bottom(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let p = theme::palette(window);
        // The Builder's proposal is its card in the timeline, not a second card here. A card whose decision this log
        // missed is not open any more: the store (refreshed with every status) is the list of what still waits.
        let store = self.store.read(cx);
        let approvals: Vec<_> = self
            .feed
            .log
            .borrow()
            .approvals
            .iter()
            .filter(|a| self.feed.builder.borrow().is_none() || a.tool != "zorel_create_agent")
            .filter(|a| store.is_open(&a.id))
            .cloned()
            .collect();
        // A shared channel: what waits on someone else reads as one line ("Aguardando Ana"), not as cards to decide.
        let chat_people = store.chat(&self.chat_id).map(|c| c.people.clone()).unwrap_or_default();
        let (approvals, waiting) =
            zorel_model::people::split_waiting(approvals, store.me.as_deref(), &chat_people, &store.people);
        let waiting: Vec<String> = waiting
            .into_iter()
            .map(|name| name.unwrap_or_else(|| t!("mobile.chat.someoneElse").into_owned()))
            .collect();
        let mut cards: Vec<AnyElement> = Vec::new();
        if !waiting.is_empty() {
            cards.push(
                div()
                    .id("approvals-waiting-on")
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .px(px(space::X3))
                    .type_step(TypeScale::Small)
                    .text_color(p.text_muted)
                    .child(icon(IconName::Clock, icon::XS))
                    .child(t!("mobile.chat.waitingOn", names = waiting.join(", ")).into_owned())
                    .into_any_element(),
            );
        }
        // A question keeps its card with the answer box; the yes-or-no decisions go to the tray, one at a time.
        let (questions, decisions): (Vec<_>, Vec<_>) = approvals.iter().cloned().partition(approval::is_question);
        let tray = self.tray(&decisions, window, cx);
        for a in &questions {
            let answer =
                approval::is_question(a).then(|| approval::answer_box(&mut self.answers, &a.id, 1, window, cx));
            let store = self.store.clone();
            let decide: approval::Decide = Rc::new(move |id, outcome, reason, _, cx| {
                store.update(cx, |s, cx| s.decide(id, outcome, reason, cx));
            });
            // Inside its chat: no chat name, no "Open the chat".
            let name = self.store.read(cx).agent_name(a.agent_id.as_deref());
            let details = approval::details(a, &name, window, cx);
            cards.push(motion::enter(
                approval::card(
                    a,
                    self.store.read(cx),
                    answer.as_ref(),
                    decide,
                    approval::Place {
                        open: None,
                        face: approval::CardFace::None,
                    },
                    &details,
                    window,
                ),
                SharedString::from(format!("tray-{}", a.id)),
                motion::ENTER_MS,
                8.,
            ));
        }
        if let Some(id) = self.approval_gone.clone() {
            cards.push(
                div()
                    .id(SharedString::from(format!("approval-gone-{id}")))
                    .test_support()
                    .px(px(space::X3))
                    .type_step(TypeScale::Small)
                    .text_color(p.text_muted)
                    .child(t!("chat.approvalGone").into_owned())
                    .into_any_element(),
            );
        }
        // The queue (the web's QueuePanel): how many replies are ahead, then each message with Send now (while a
        // reply runs), Edit (back to the box) and Remove.
        let busy = self.feed.busy();
        let ahead = self.feed.log.borrow().turns.len();
        let rows: Vec<AnyElement> = self
            .queue
            .iter()
            .enumerate()
            .map(|(n, d)| {
                let joins = self.joins_turn(d, cx);
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .min_h(px(tokens::CONTROL_H))
                    .py(px(space::X1))
                    .when(n > 0, |r| r.border_t_1().border_color(p.border))
                    .child(icon(IconName::CornerDownRight, icon::MD).text_color(p.text_muted))
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .truncate()
                            .text_color(p.text_secondary)
                            .child(d.text.clone()),
                    )
                    .when(busy, |r| {
                        r.child(
                            Button::new(
                                SharedString::from(format!("queue-now-{n}")),
                                t!("queue.sendNow").into_owned(),
                            )
                            .icon(IconName::CornerDownRight)
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .tooltip(
                                if joins {
                                    t!("queue.sendNowJoin")
                                } else {
                                    t!("queue.sendNowStop")
                                }
                                .into_owned(),
                            )
                            .on_click(cx.listener(move |this, _, _, cx| this.send_now(n, cx))),
                        )
                    })
                    .child(
                        Button::icon_only(
                            SharedString::from(format!("queue-edit-{n}")),
                            IconName::Pencil,
                            t!("queue.edit").into_owned(),
                        )
                        .size(Size::Xs)
                        .on_click(cx.listener(move |this, _, window, cx| {
                            if n < this.queue.len() {
                                let draft = this.queue.remove(n);
                                this.save_queue(cx);
                                this.composer.update(cx, |c, cx| c.set_draft(draft, window, cx));
                                cx.notify();
                            }
                        })),
                    )
                    .child(
                        Button::icon_only(
                            SharedString::from(format!("queue-remove-{n}")),
                            IconName::Trash,
                            t!("queue.remove").into_owned(),
                        )
                        .size(Size::Xs)
                        .on_click(cx.listener(move |this, _, _, cx| {
                            if n < this.queue.len() {
                                this.queue.remove(n);
                                this.save_queue(cx);
                                cx.notify();
                            }
                        })),
                    )
                    .into_any_element()
            })
            .collect();
        let queue = (!rows.is_empty()).then(|| {
            div()
                .flex()
                .flex_col()
                .px(px(space::X3))
                .rounded(px(tokens::RADIUS_CARD))
                .border_1()
                .border_color(p.border)
                .bg(p.bg_surface)
                .when(busy && ahead > 0, |c| {
                    c.child(
                        div()
                            .flex()
                            .items_center()
                            .min_h(px(tokens::CONTROL_H_SM))
                            .type_size(TypeScale::Small)
                            .text_color(p.text_dim)
                            .child(tn("queue.ahead", ahead as i64)),
                    )
                })
                .children(rows)
        });
        let sent = self.sent.map(|key| {
            div()
                .px(px(space::X3))
                .type_size(TypeScale::Small)
                .text_color(p.text_dim)
                .child(t!(key).into_owned())
        });
        // The agents working in a copy of their own: a row each (the web's AgentCopies). Nothing when no copy is to show
        // now: none exists, or each one's agent is still at work in this chat.
        let copies = self
            .store
            .read(cx)
            .chat(&self.chat_id)
            .cloned()
            .and_then(|chat| agents_copies::copies(self.store.clone(), chat, cx));
        let resumes = self.resumes(window, cx);
        let waits = self.waits(window, cx);
        self.composer.update(cx, |c, _| c.set_queueing(busy));
        // The web's order: approvals, copies, the resume notice, the waits, the sent note, the queue, who continues.
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .w_full()
            .max_w(px(crate::ui::layout::PAGE_W))
            .mx_auto()
            .px(px(space::X6))
            // The composer keeps the window card's inset from its bottom edge (its corners are concentric with the card's).
            .pb(px(crate::theme::tokens::INSET_CARD))
            .children(cards)
            .children(copies)
            .children(resumes)
            .children(waits)
            .children(sent)
            .children(queue)
            // Nobody to answer: the scene with "Add agent" stands in for the composer (and the tray it feeds).
            .map(|c| match self.who_continues(window, cx) {
                Some(none) => c.child(none),
                None => c.children(tray).child(self.composer.clone()),
            })
    }
}

impl Render for ChatScreen {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        bind::rendered("chat");
        crate::hot::call(|| self.view(window, cx))
    }
}

impl ChatScreen {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        // The box says who answers ("Message Ana"); a chat with nobody keeps the general hint.
        // While the Builder's proposal is out, the box asks for changes in it (the web's builder.changePlaceholder).
        let store = self.store.read(cx);
        let lead = store
            .chat(&self.chat_id)
            .and_then(|c| c.agent_ids.first())
            .and_then(|id| store.agent(id))
            .map(|a| a.name.clone());
        // Who answers the next message: the teammate the last message named, when it answered, else the lead.
        let hint = if self.feed.proposal().is_some() {
            t!("builder.changePlaceholder").into_owned()
        } else {
            match self.follow_up_name(cx).or_else(|| lead.clone()) {
                Some(name) => t!("chat.replyTo", name = name).into_owned(),
                None => t!("composer.placeholder").into_owned(),
            }
        };
        if self.placeholder_for.as_deref() != Some(hint.as_str()) {
            self.placeholder_for = Some(hint.clone());
            self.composer.update(cx, |c, cx| c.set_placeholder(hint, window, cx));
        }
        let bottom = self.bottom(window, cx);
        let editor = self.editor(window, cx);
        let crew = self.crew_drawer(window, cx);
        let viewer = self.viewer(window, cx);
        // The side panel slides in from the right as it opens (the crew drawer slides on its own: ui/drawer).
        let side = self.side_panel(window, cx).map(|el| {
            crate::ui::motion::slide_in(
                div().flex().flex_none().h_full().child(el),
                "chat-side-panel",
                crate::ui::motion::DRAWER_MS,
                24.,
            )
        });
        let task = self.task_panel(window, cx);
        let room = self.room.clone();
        // The conversation, and the side panel beside it when open (its left edge drags the width).
        div()
            .relative()
            .flex()
            .size_full()
            .child(
                canvas(move |b, _, _| room.set(f32::from(b.size.width)), |_, _, _, _| {})
                    .absolute()
                    .size_full(),
            )
            // No background of its own: the canvas card paints it, rounded (GPUI clips children to a square, so a
            // square fill here would show past the card's corners).
            .on_mouse_move(cx.listener(|this, e: &MouseMoveEvent, window, cx| {
                if e.dragging() {
                    this.resize_to(f32::from(e.position.x), window, cx);
                }
            }))
            .on_mouse_up(MouseButton::Left, cx.listener(|this, _, _, cx| this.end_resize(cx)))
            .on_mouse_up_out(MouseButton::Left, cx.listener(|this, _, _, cx| this.end_resize(cx)))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .flex_1()
                    .min_w_0()
                    .h_full()
                    .child(self.transcript.clone().cached(transcript::place()))
                    .child(bottom),
            )
            .children(side)
            .children(task)
            .children(editor)
            .children(crew)
            .children(viewer)
    }
}

/// A row control's slot: a plain element around the control that the UI tests can find and press (`test_support`). Its
/// id is the control's id with "-slot"; it adds no size of its own.
pub(super) fn test_slot<C: IntoElement>(id: &str, control: C) -> impl IntoElement + use<C> {
    div()
        .id(SharedString::from(format!("{id}-slot")))
        .test_support()
        .child(control)
}

/// The span of `old` that differs from `new` (common head and tail kept) and how many rows replace it.
fn changed_span<T: PartialEq>(old: &[T], new: &[T]) -> (std::ops::Range<usize>, usize) {
    let head = old.iter().zip(new).take_while(|(a, b)| a == b).count();
    let tail = old[head..]
        .iter()
        .rev()
        .zip(new[head..].iter().rev())
        .take_while(|(a, b)| a == b)
        .count();
    (head..old.len() - tail, new.len() - head - tail)
}

#[cfg(test)]
mod tests {
    use super::changed_span;

    #[test]
    fn changed_span_keeps_head_and_tail() {
        assert_eq!(changed_span(&[1, 2, 3], &[1, 2, 3, 4]), (3..3, 1)); // appended
        assert_eq!(changed_span(&[1, 2, 3], &[1, 9, 3]), (1..2, 1)); // replaced in the middle
        assert_eq!(changed_span(&[1, 2, 3], &[1, 3]), (1..2, 0)); // removed
        assert_eq!(changed_span(&[1, 1], &[1, 1, 1]), (2..2, 1)); // repeats never overlap
        assert_eq!(changed_span::<i32>(&[], &[1, 2]), (0..0, 2)); // first snapshot
    }

    #[test]
    fn a_dropped_copy_event_carries_its_agent() {
        use crate::net::types::SubscribeChatItem;
        let item: SubscribeChatItem = serde_json::from_value(serde_json::json!({
            "_tag": "worktree-removed",
            "agentId": "agent-1"
        }))
        .expect("a worktree-removed event");
        assert!(matches!(item, SubscribeChatItem::WorktreeRemoved { ref agent_id } if agent_id == "agent-1"));
    }
}

/// Draw counts (spec 022, SC-002): a token draws its live reply and nothing else.
#[cfg(test)]
mod draws {
    use std::time::Duration;

    use gpui_kit::{
        AnyWindowHandle, AppContext as _, Context, Entity, IntoElement, ParentElement as _, Render, Styled,
        TestAppContext, Window, div, test::TestWindowExt,
    };
    use serde_json::{Value, json};

    use super::{
        ChatScreen,
        feed::{FRAME, token_turn},
    };
    use crate::{
        bind::counts,
        net::{
            http::{Credential, Http},
            rpc::Rpc,
            types::SubscribeChatItem,
        },
        state::{prefs::Prefs, store::Store},
    };

    /// The address of an engine that accepts connections and never answers: a request then never ends during the test
    /// (one that ended would wake a task from the network thread, which GPUI's test scheduler rejects). Kept open for
    /// the life of the test process.
    fn silent_engine() -> String {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("a local port");
        let base = format!("http://{}", listener.local_addr().expect("the port's address"));
        std::mem::forget(listener);
        base
    }

    /// A store whose engine never answers: the test hands the chat its events itself.
    pub(super) fn store(cx: &mut TestAppContext) -> Entity<Store> {
        cx.update(|cx| {
            let base = silent_engine();
            let http = Http::new(&base, Credential::secret("test".to_string()));
            let rpc = Rpc::connect(&base, Credential::secret("test".to_string()));
            cx.new(|cx| Store::new(http, rpc, cx))
        })
    }

    /// The window's root, as the app's is: the chat is its child.
    pub(super) struct Host(pub(super) Entity<ChatScreen>);

    impl Render for Host {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            div().size_full().child(self.0.clone())
        }
    }

    /// Hands the chat one event, as its subscription would: a token goes to the shared state the way the events task
    /// sends it (the chat is not updated for it), anything else to the chat.
    pub(super) fn feed(cx: &mut TestAppContext, chat: &Entity<ChatScreen>, value: Value) {
        let item: SubscribeChatItem = serde_json::from_value(value).expect("a chat event");
        if token_turn(&item).is_some() {
            let feed = chat.read_with(cx, |screen, _| screen.feed.clone());
            cx.update(|cx| feed.token(item, cx));
        } else {
            cx.update(|cx| chat.update(cx, |screen, cx| screen.apply(item, cx)));
        }
    }

    /// One frame. `Window::draw` is the real frame: what changed draws again and the rest is reused (`render_frame`
    /// refreshes the whole window first, so it would count every view).
    pub(super) fn frame(cx: &mut TestAppContext, window: AnyWindowHandle) {
        cx.update_window(window, |_, window, cx| window.draw(cx).clear(cx))
            .expect("the chat window is open");
    }

    /// A full frame: the window refreshes before it draws, so the rows the list mounts draw. The harness does not always
    /// draw what a feed changed (its notify is not seen by the test window), so the tests that count mounted rows use this.
    pub(super) fn full_frame(cx: &mut TestAppContext, window: AnyWindowHandle) {
        cx.update_window(window, |_, window, cx| {
            window.refresh();
            window.draw(cx).clear(cx)
        })
        .expect("the chat window is open");
    }

    pub(super) fn message(id: &str, role: &str, text: &str) -> Value {
        json!({ "id": id, "chatId": "chat-1", "role": role, "text": text, "agentId": null, "accountId": null,
            "model": null, "turnId": "t0", "at": 1, "attachments": [], "changes": [], "steps": [], "switches": [],
            "inputTokens": 0, "outputTokens": 0, "cost": null, "durationMs": null, "error": null, "revertedAt": null, "roundOf": null })
    }

    pub(super) fn turn(state: &str) -> Value {
        json!({ "id": "t", "chatId": "chat-1", "state": state, "model": "anthropic/x", "agentId": null,
            "accountId": null, "clientId": null, "startedAt": null, "firstTokenAt": null, "endedAt": null,
            "error": null, "usage": { "inputTokens": 0, "outputTokens": 0, "cachedTokens": 0 } })
    }

    /// A chat with `messages` finished messages and no reply running, its rows settled: the draw counts start from here.
    pub(super) fn settled_chat(cx: &mut TestAppContext, messages: usize) -> (AnyWindowHandle, Entity<ChatScreen>) {
        cx.update(|cx| {
            gpui_kit::init(cx);
            crate::theme::install(cx);
            cx.set_global(Prefs::default());
        });
        let store = store(cx);
        let host =
            cx.add_window(|window, cx| Host(cx.new(|cx| ChatScreen::new("chat-1".to_string(), store, window, cx))));
        let window: AnyWindowHandle = host.into();
        let chat: Entity<ChatScreen> = host
            .read_with(cx, |host, _| host.0.clone())
            .expect("the window is open");
        for i in 0..messages {
            let role = if i % 2 == 0 { "user" } else { "assistant" };
            let text = format!("Finished message {i}.");
            feed(
                cx,
                &chat,
                json!({ "_tag": "message", "message": message(&format!("m{i}"), role, &text) }),
            );
        }
        // The rows are measured over a couple of frames; once they settle, only what changes draws again.
        full_frame(cx, window);
        full_frame(cx, window);
        (window, chat)
    }

    /// Adds a chat record to the store, as the engine sends it: `title` names a task's chip, `summary` and `until` fold
    /// the messages up to `until` (`summaryUntil`).
    pub(super) fn add_chat(
        cx: &mut TestAppContext,
        chat: &Entity<ChatScreen>,
        id: &str,
        title: &str,
        summary: &str,
        until: f64,
    ) {
        let record: crate::net::types::Chat = serde_json::from_value(json!({
            "id": id, "title": title, "createdAt": 0, "position": null, "lastAt": null, "parentId": null,
            "projectId": null, "agentIds": [], "model": "a/b", "accountId": null, "effort": null, "access": null,
            "agentWorktrees": {}, "learnedUntil": 0, "preview": null, "resumeAt": null,
            "summary": summary, "modelPinned": false, "visibility": "private", "people": [], "summaryUntil": until, "worktree": null
        }))
        .expect("a chat");
        let store = chat.read_with(cx, |c, _| c.store.clone());
        cx.update(|cx| {
            store.update(cx, |s, cx| {
                s.chats.chats.push(record);
                cx.notify();
            })
        });
    }

    /// Whether the last frame drew the element `id` (a `test_support` element).
    pub(super) fn drawn(cx: &mut TestAppContext, window: AnyWindowHandle, id: &str) -> bool {
        let id = id.to_string();
        cx.update_window(window, move |_, window, _| window.try_find(id).is_some())
            .expect("the chat window is open")
    }

    /// One frame of a streamed reply: `deltas` arrive together, and the frame's timer reads them (feed.rs
    /// `schedule_frame`). The window draws in `run_until_parked`, after each batch of notifies (the test platform draws
    /// when it is asked to); an extra `frame` on top would draw the window twice for one frame, which the app never does.
    fn frame_of_tokens(cx: &mut TestAppContext, chat: &Entity<ChatScreen>, deltas: &[&str]) {
        for delta in deltas {
            feed(cx, chat, json!({ "_tag": "text", "turnId": "t", "delta": delta }));
        }
        cx.executor().advance_clock(FRAME);
        cx.run_until_parked();
    }

    /// The draw counts that a streamed frame may move, as they stand now.
    fn draw_counts() -> [u32; 4] {
        [
            counts::of("chat"),
            counts::of("message"),
            counts::of("live"),
            counts::of("transcript"),
        ]
    }

    /// SC-002 (spec 022): a frame of a streamed reply draws its live reply and the list that hosts it, never the chat
    /// screen, and a finished row only in a frame that moves the list's window. Measured 2026-11-17 over 25 frames of one
    /// token each: the live reply once per frame; the list host twice (the frame's remeasure and the live row's wake are
    /// two notify batches, and the test window draws after each); the chat 0. Finished rows drew in two frames (0 and 21),
    /// the ones where the tail-follow offset moved by a line (27 px to 53 px) as the live row wrapped: the six visible rows
    /// draw again there (AGENTS.md, Signals: a residual of the list layer). Any row drawn in a frame that did not move the
    /// window fails the test. The spec's target, finished rows 0, holds for every other frame.
    #[gpui_kit::test]
    async fn a_frame_of_tokens_draws_only_its_live_reply_and_the_list(cx: &mut TestAppContext) {
        let (window, chat) = settled_chat(cx, 40);
        feed(cx, &chat, json!({ "_tag": "turn-started", "turn": turn("running") }));
        cx.run_until_parked();
        full_frame(cx, window);
        full_frame(cx, window);
        assert!(counts::of("live") >= 1, "the live reply drew when its turn started");
        let scroller = chat.read_with(cx, |c, _| c.scroller.clone());
        let window_top = |cx: &mut TestAppContext| {
            cx.update(|cx| {
                let top = scroller.read(cx).logical_scroll_top();
                (top.item_ix, top.offset_in_item)
            })
        };

        const FRAMES: u32 = 25;
        let before = draw_counts();
        let (mut still_frame_rows, mut moved_frames) = (0, 0);
        for _ in 0..FRAMES {
            let top = window_top(cx);
            counts::forget_rows();
            frame_of_tokens(cx, &chat, &["word "]);
            let drawn = counts::rows("message");
            if window_top(cx) == top {
                still_frame_rows += drawn.len();
            } else {
                moved_frames += 1;
                assert!(
                    drawn.values().all(|n| *n <= 2),
                    "a finished row draws at most once per notify batch: {drawn:?}"
                );
            }
        }
        let after = draw_counts();
        let [chat_now, messages, live, transcript] = std::array::from_fn(|i| after[i] - before[i]);
        eprintln!(
            "DRAWS over {FRAMES} frames of one token each: chat {chat_now}, message {messages} in {moved_frames} frames that moved the window, live {live}, transcript {transcript}"
        );
        assert_eq!(live, FRAMES, "the live reply draws once per frame");
        assert!(
            transcript <= 2 * FRAMES,
            "the list host draws once per notify batch of a frame (measured: twice)"
        );
        assert_eq!(chat_now, 0, "the chat screen does not redraw while a reply streams");
        assert_eq!(
            still_frame_rows, 0,
            "a finished row drew in a frame that did not move the list's window"
        );
        assert!(
            messages <= 6 * moved_frames,
            "a moving frame redraws the six visible rows at most (measured: 12 in 2 frames)"
        );

        // The tokens of one frame are one batch: one draw of the live reply for all of them.
        let live_before = counts::of("live");
        frame_of_tokens(cx, &chat, &["more ", "words ", "here "]);
        assert_eq!(
            counts::of("live") - live_before,
            1,
            "a frame's tokens draw the live reply once"
        );

        // An empty delta changes nothing: once the reveal has finished, no frame is scheduled and nothing draws.
        for _ in 0..40 {
            cx.executor().advance_clock(FRAME);
            cx.run_until_parked();
        }
        frame(cx, window);
        let before = draw_counts();
        feed(cx, &chat, json!({ "_tag": "text", "turnId": "t", "delta": "" }));
        cx.executor().advance_clock(FRAME);
        cx.run_until_parked();
        frame(cx, window);
        assert_eq!(draw_counts(), before, "an equal write draws nothing");
    }

    /// Two agents in the store and a chat `chat-1` of them: the Continue card names the members that wait.
    fn with_members(cx: &mut TestAppContext, chat: &Entity<ChatScreen>, ids: &[&str]) {
        let store = chat.read_with(cx, |c, _| c.store.clone());
        let agents: Vec<crate::net::types::Agent> = ids
            .iter()
            .map(|id| {
                serde_json::from_value(json!({
                    "id": id, "projectId": null, "name": format!("Agente {id}"), "title": "", "description": "", "instructions": "",
                    "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "workspace",
                    "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
                    "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
                }))
                .expect("an agent")
            })
            .collect();
        let record: crate::net::types::Chat = serde_json::from_value(json!({
            "id": "chat-1", "title": "Checkout", "createdAt": 0, "position": null, "lastAt": null, "parentId": null,
            "projectId": null, "agentIds": ids, "model": "a/b", "accountId": null, "effort": null, "access": null,
            "agentWorktrees": {}, "learnedUntil": 0, "preview": null, "resumeAt": null,
            "summary": "", "modelPinned": false, "visibility": "private", "people": [], "summaryUntil": 0, "worktree": null
        }))
        .expect("a chat");
        cx.update(|cx| {
            store.update(cx, |s, cx| {
                s.agents.extend(agents);
                s.chats.chats.push(record);
                cx.notify();
            })
        });
    }

    /// Spec 035 FR-1.5, the Continue card: a chain that stopped on its limit holds back the teammates it had, and
    /// Continue calls them again while they wait. Once you write on, the card is done and has no button.
    #[gpui_kit::test]
    async fn the_continue_card_calls_back_who_it_held_until_you_write_on(cx: &mut TestAppContext) {
        let (window, chat) = settled_chat(cx, 2);
        with_members(cx, &chat, &["a1", "a2"]);
        feed(
            cx,
            &chat,
            json!({ "_tag": "handoff", "turnId": "t", "from": "a1", "to": ["a2"], "via": "limit", "stop": "stall" }),
        );
        full_frame(cx, window);
        assert!(
            drawn(cx, window, "continue-0"),
            "the card offers Continue while a teammate it held back waits"
        );

        // A message of yours after the stop: the card says it was continued and draws no button.
        let mut written = message("m-after", "user", "ok");
        written["at"] = json!(9e15); // after the stop, whatever the clock says
        feed(cx, &chat, json!({ "_tag": "message", "message": written }));
        full_frame(cx, window);
        assert!(
            !drawn(cx, window, "continue-0"),
            "a card you went on past has no Continue"
        );
    }

    /// Spec 035 FR-1.5: pressing Continue starts sending (the card keeps its size, its button disabled), so a second
    /// press can't send the same words twice. The words are "@a continuem" (`rules::continue_text`, tested alone).
    #[gpui_kit::test]
    async fn pressing_continue_starts_sending_once(cx: &mut TestAppContext) {
        use super::trace::Sending;
        let (window, chat) = settled_chat(cx, 2);
        with_members(cx, &chat, &["a1", "a2"]);
        feed(
            cx,
            &chat,
            json!({ "_tag": "handoff", "turnId": "t", "from": "a1", "to": ["a2"], "via": "limit", "stop": "stall" }),
        );
        full_frame(cx, window);
        assert!(drawn(cx, window, "continue-0"), "the card offers Continue");
        cx.update_window(window, |_, window, cx| window.click("continue-0", cx))
            .expect("the window is open");
        cx.run_until_parked();
        let state = chat.read_with(cx, |c, _| c.feed.continuing.borrow().get(&0).copied());
        assert_eq!(state, Some(Sending::Sending), "the press marks the card as sending");
        // The send can't finish here (its engine never answers): the card keeps waiting, with one send in flight.
        full_frame(cx, window);
        assert!(
            drawn(cx, window, "continue-0"),
            "the card keeps its button while the words go out"
        );
    }

    /// Spec 035 FR-1.5: a stop that held nobody back (its last round had no one left to call) shows its text, no button.
    #[gpui_kit::test]
    async fn the_continue_card_has_no_button_when_nobody_waits(cx: &mut TestAppContext) {
        let (window, chat) = settled_chat(cx, 2);
        with_members(cx, &chat, &["a1", "a2"]);
        feed(
            cx,
            &chat,
            json!({ "_tag": "handoff", "turnId": "t", "from": "a1", "to": [], "via": "limit", "stop": "budget" }),
        );
        full_frame(cx, window);
        assert!(
            !drawn(cx, window, "continue-0"),
            "nobody is waiting: the card has no button"
        );
    }

    /// Spec 034, criterion 1: a memory the engine saved on its own (no agent named) never shows in the chat; it stays on
    /// Memória. A memory an agent kept in this chat still shows (its line has Undo).
    #[gpui_kit::test]
    async fn an_automatic_memory_stays_out_of_the_chat(cx: &mut TestAppContext) {
        use crate::net::types::Memory;

        // One message, so the chat has rows of its own: an empty chat shows a single placeholder row instead.
        let (_window, chat) = settled_chat(cx, 1);
        let store = chat.read_with(cx, |c, _| c.store.clone());
        let rows = |cx: &mut TestAppContext| chat.read_with(cx, |c, app| c.feed.wanted_rows(app).len());
        let base = rows(cx);
        let memory = |id: &str, agent: Value| -> Memory {
            serde_json::from_value(json!({
                "agentId": agent, "agents": [], "chatId": "chat-1", "confirmedAt": 0, "createdAt": 0, "essential": null,
                "id": id, "kind": "fact", "origin": "auto", "reason": null, "replaces": null, "scope": "agent:a1",
                "state": "active", "text": "Prefers short replies", "title": ""
            }))
            .expect("a memory the wire type reads")
        };
        let set = |cx: &mut TestAppContext, memories: Vec<Memory>| {
            cx.update(|cx| {
                store.update(cx, |s, cx| {
                    s.memories = memories;
                    cx.notify();
                })
            })
        };
        // The engine's memory alone adds no row; the agent's memory beside it adds exactly one.
        set(cx, vec![memory("auto1", Value::Null)]);
        assert_eq!(
            rows(cx),
            base,
            "a memory the engine saved on its own is not a row of the chat"
        );
        set(cx, vec![memory("auto1", Value::Null), memory("kept1", json!("a1"))]);
        assert_eq!(rows(cx), base + 1, "a memory an agent kept here is a row of the chat");
    }

    /// SC-001 (spec 022): an idle chat does no frame or timer work of its own. Its frame and elapsed-time ticker stop, and
    /// with the window out of focus (a focused caret blinks: visible motion) a minute of idle time draws no chat view and no
    /// finished row. The list host still redraws about twice a second: gpui-base's scrollbar re-arms an idle timer after each
    /// draw (measured 2026-11-17, not fixed here: AGENTS.md, Signals). The bound allows for it.
    #[gpui_kit::test]
    async fn an_idle_chat_schedules_no_frame_or_timer_work(cx: &mut TestAppContext) {
        let (window, chat) = settled_chat(cx, 40);
        cx.update_window(window, |_, window, cx| window.blur(cx))
            .expect("the chat window is open");
        // The scrollbar's fade and the jump button's transition end after the rows were measured.
        cx.executor().advance_clock(Duration::from_secs(5));
        cx.run_until_parked();
        frame(cx, window);
        let idle = |chat: &Entity<ChatScreen>, cx: &mut TestAppContext| {
            chat.read_with(cx, |c, _| (c.feed.frame_pending.get(), c.feed.ticking.get()))
        };
        assert_eq!(
            idle(&chat, cx),
            (false, false),
            "no frame or ticker runs once the chat has settled"
        );

        let before = draw_counts();
        cx.executor().advance_clock(Duration::from_secs(60));
        cx.run_until_parked();
        frame(cx, window);
        let [chat_now, messages, live, transcript] = std::array::from_fn(|i| draw_counts()[i] - before[i]);
        eprintln!("IDLE minute: chat {chat_now}, message {messages}, live {live}, transcript {transcript}");
        assert_eq!(chat_now, 0, "a minute of idle time draws no chat view");
        assert_eq!(messages, 0, "a minute of idle time draws no finished row");
        assert_eq!(live, 0, "a minute of idle time draws no live reply");
        assert!(
            transcript <= 40,
            "the list host redraws at most twice a second (the scrollbar's idle timer)"
        );
        assert_eq!(idle(&chat, cx), (false, false), "the chat still schedules nothing");
    }

    /// SC-003 (spec 022): a 500-message chat mounts only its visible rows and the overdraw around them, when it opens and
    /// when the reader scrolls to its middle (measured: 7 rows in both places).
    #[gpui_kit::test]
    async fn a_500_message_chat_mounts_only_its_visible_rows(cx: &mut TestAppContext) {
        const MESSAGES: usize = 500;
        let (window, chat) = settled_chat(cx, 2);
        for i in 0..MESSAGES {
            let role = if i % 2 == 0 { "user" } else { "assistant" };
            let text = format!("Finished message {i}.");
            feed(
                cx,
                &chat,
                json!({ "_tag": "message", "message": message(&format!("m{i}"), role, &text) }),
            );
        }
        let before = counts::of("message");
        full_frame(cx, window);
        let opened = counts::of("message") - before;

        let scroller = chat.read_with(cx, |c, _| c.scroller.clone());
        cx.update(|cx| scroller.update(cx, |s, cx| s.scroll_to_item(MESSAGES / 2, cx)));
        let before = counts::of("message");
        full_frame(cx, window);
        let middle = counts::of("message") - before;
        eprintln!("MOUNTED rows of {MESSAGES}: opened {opened}, scrolled to the middle {middle}");
        // The window shows a screen of rows and the list's overdraw above and below it: a few dozen, never the 500.
        for mounted in [opened, middle] {
            assert!((1..=60).contains(&mounted), "{mounted} of {MESSAGES} rows mounted");
        }
    }
}

/// The row controls' clicks (Task 5): a press runs the control's handler on the chat, without a borrow conflict. Kept out
/// of `draws` so the render-count test's skip does not take these with it.
#[cfg(test)]
mod controls {
    use std::path::PathBuf;

    use gpui_kit::{AnyWindowHandle, AppContext as _, Entity, TestAppContext, test::TestWindowExt};
    use serde_json::{Value, json};

    use super::{
        ChatScreen,
        draws::{Host, feed, frame, full_frame, message, settled_chat, store, turn},
    };
    use crate::{screens::composer::Draft, state::prefs::Prefs};

    /// A reply that ended early (its Continue control shows on the last row).
    fn failed_reply(id: &str, text: &str, error: &str) -> Value {
        let mut m = message(id, "assistant", text);
        m["error"] = json!(error);
        m["turnId"] = json!("t0");
        m
    }

    /// Presses the control with this id (a `test_slot` on the last frame). It must be on the frame.
    fn press(cx: &mut TestAppContext, window: AnyWindowHandle, id: &str) {
        let id = id.to_string();
        cx.update_window(window, move |_, window, cx| {
            assert!(window.try_find(id.to_string()).is_some(), "{id} is on the frame");
            window.click(id, cx);
        })
        .expect("the chat window is open");
    }

    /// The row controls (copy, Continue, Stop) run their handlers on the chat, and the chat draws and takes the next
    /// message after each. The feed is shared with the rows, so a re-entrant borrow of its state would panic here.
    #[gpui_kit::test]
    async fn a_row_control_runs_its_handler_without_a_borrow_conflict(cx: &mut TestAppContext) {
        cx.update(|cx| {
            gpui_kit::init(cx);
            crate::theme::install(cx);
            cx.set_global(Prefs::default());
        });
        let store = store(cx);
        let host =
            cx.add_window(|window, cx| Host(cx.new(|cx| ChatScreen::new("chat-1".to_string(), store, window, cx))));
        let window: AnyWindowHandle = host.into();
        let chat: Entity<ChatScreen> = host
            .read_with(cx, |host, _| host.0.clone())
            .expect("the window is open");

        feed(
            cx,
            &chat,
            json!({ "_tag": "message", "message": message("m1", "user", "Hello.") }),
        );
        feed(
            cx,
            &chat,
            json!({ "_tag": "message", "message": failed_reply("m2", "Half an answer", "reply_limit") }),
        );
        frame(cx, window);
        frame(cx, window);

        // Copy a message: the copy control is on its row, and the chat shows the check for a moment.
        press(cx, window, "copy-m1-slot");
        frame(cx, window);
        // Continue a reply that hit its limit: the control on the last row.
        press(cx, window, "retry-m2-slot");
        frame(cx, window);

        // Stop a live reply (its own turn while it is the only one, the chat's replies).
        feed(cx, &chat, json!({ "_tag": "turn-started", "turn": turn("running") }));
        cx.run_until_parked();
        frame(cx, window);
        press(cx, window, "live-stop-t-slot");
        cx.run_until_parked();
        frame(cx, window);

        // The chat still takes a message and draws it after the controls ran.
        feed(
            cx,
            &chat,
            json!({ "_tag": "message", "message": message("m3", "user", "Still there?") }),
        );
        frame(cx, window);
        assert!(
            cx.update_window(window, |_, window, _| window
                .try_find("copy-m3-slot".to_string())
                .is_some())
                .expect("the chat window is open"),
            "the new message draws its copy control"
        );
    }

    /// Edit on a queued message puts its text and its files back in the box, and takes it off the queue.
    #[gpui_kit::test]
    async fn editing_a_queued_message_brings_its_files_back(cx: &mut TestAppContext) {
        let (window, chat) = settled_chat(cx, 0);
        cx.update(|cx| {
            chat.update(cx, |c, _| {
                c.queue.push(Draft {
                    text: "revise o plano".to_string(),
                    files: vec![PathBuf::from("/tmp/plano.png")],
                })
            })
        });
        full_frame(cx, window);
        press(cx, window, "queue-edit-0");
        full_frame(cx, window);

        let shown = |cx: &mut TestAppContext, id: &str| {
            let id = id.to_string();
            cx.update_window(window, move |_, window, _| window.try_find(id).is_some())
                .expect("the chat window is open")
        };
        assert!(!shown(cx, "queue-edit-0"), "the message left the queue");
        assert!(shown(cx, "remove-file-0"), "its file is back in the box");
        let draft = cx.update(|cx| chat.read(cx).composer.read(cx).draft(cx));
        assert_eq!(draft.text, "revise o plano");
        assert_eq!(draft.files, [PathBuf::from("/tmp/plano.png")]);
    }
}

/// The chat's notes on a request and on a link (parity 2.8, 3.6): a decision that did not land says so in the tray, and
/// a link's message is marked once it is in the chat, even when it arrives after the link opened the chat.
#[cfg(test)]
mod notes {
    use gpui_kit::{AnyWindowHandle, AppContext as _, Entity, TestAppContext, test::TestWindowExt};
    use serde_json::json;

    use super::{
        ChatScreen,
        draws::{Host, feed, frame, message, store},
    };
    use crate::state::{
        prefs::Prefs,
        store::{DecisionMissed, Store},
    };

    fn open_chat(cx: &mut TestAppContext) -> (Entity<Store>, AnyWindowHandle, Entity<ChatScreen>) {
        cx.update(|cx| {
            gpui_kit::init(cx);
            crate::theme::install(cx);
            cx.set_global(Prefs::default());
        });
        let store = store(cx);
        let host = cx.add_window({
            let store = store.clone();
            move |window, cx| Host(cx.new(|cx| ChatScreen::new("chat-1".to_string(), store, window, cx)))
        });
        let window: AnyWindowHandle = host.into();
        let chat: Entity<ChatScreen> = host
            .read_with(cx, |host, _| host.0.clone())
            .expect("the window is open");
        (store, window, chat)
    }

    #[gpui_kit::test]
    async fn a_decision_that_did_not_land_says_its_request_is_gone(cx: &mut TestAppContext) {
        let (store, window, chat) = open_chat(cx);
        feed(
            cx,
            &chat,
            json!({ "_tag": "message", "message": message("m1", "user", "Hello.") }),
        );
        frame(cx, window);
        cx.update(|cx| {
            store.update(cx, |_, cx| {
                cx.emit(DecisionMissed {
                    approval_id: "ap1".to_string(),
                    chat_id: Some("chat-1".to_string()),
                })
            })
        });
        cx.run_until_parked();
        frame(cx, window);
        assert!(
            cx.update_window(window, |_, window, _| window
                .try_find("approval-gone-ap1".to_string())
                .is_some())
                .expect("the chat window is open"),
            "the tray says the request was already decided or expired"
        );
    }

    #[gpui_kit::test]
    async fn a_link_marks_its_message_once_the_message_is_in_the_chat(cx: &mut TestAppContext) {
        let (_, window, chat) = open_chat(cx);
        // The link opens the chat before its message has arrived: the mark waits for it.
        cx.update(|cx| chat.update(cx, |screen, cx| screen.reveal("m2", cx)));
        feed(
            cx,
            &chat,
            json!({ "_tag": "message", "message": message("m1", "user", "Hello.") }),
        );
        frame(cx, window);
        let marked = |cx: &mut TestAppContext| chat.read_with(cx, |screen, _| screen.feed.marked.borrow().clone());
        assert_eq!(marked(cx), None, "the message is not in the chat yet");
        feed(
            cx,
            &chat,
            json!({ "_tag": "message", "message": message("m2", "assistant", "Answer.") }),
        );
        frame(cx, window);
        assert_eq!(marked(cx).as_deref(), Some("m2"), "the link's message is marked");
    }
}

/// Sign in / Set up from the composer's model picker (parity 3.17, 6.17): a signed-out account opens its provider's
/// page in Settings, as a route.
#[cfg(test)]
mod sign_in {
    // The built-in #[test]: the chat module globs gpui_kit's items, which bring its `test` macro in.
    use core::prelude::v1::test;
    use std::cell::RefCell;
    use std::rc::Rc;

    use gpui_kit::{AppContext as _, Entity, TestAppContext, test::TestWindowExt as _};
    use serde_json::json;

    use crate::net::types::{Agent, Chat, ModelInfo, ProviderAccount};
    use crate::route::Route;
    use crate::screens::agents::testing::{frame, host, recording_engine, store_at};
    use crate::screens::chat::{ChatEvent, ChatScreen};
    use crate::screens::settings::Section;
    use crate::state::{prefs::Prefs, store::Store};

    fn agent() -> Agent {
        serde_json::from_value(json!({
            "id": "a1", "projectId": null, "name": "Atlas", "title": "", "description": "", "instructions": "",
            "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "workspace",
            "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
            "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
        }))
        .expect("an agent")
    }

    fn chat() -> Chat {
        serde_json::from_value(json!({
            "id": "chat-1", "projectId": null, "agentIds": ["a1"], "title": "Ideas", "parentId": null,
            "accountId": null, "effort": null, "access": null, "model": "claude-cli/sonnet", "summary": "",
            "modelPinned": false, "visibility": "private", "people": [], "summaryUntil": 0, "learnedUntil": 0, "position": null, "worktree": null, "agentWorktrees": {},
            "resumeAt": null, "preview": null, "lastAt": 5, "createdAt": 0
        }))
        .expect("a chat")
    }

    fn model(id: &str) -> ModelInfo {
        serde_json::from_value(json!({
            "id": id, "provider": "claude-cli", "kind": "subscription", "available": true,
            "hint": "", "name": null, "note": null
        }))
        .expect("a model")
    }

    fn signed_out() -> ProviderAccount {
        serde_json::from_value(json!({
            "id": "home", "label": "home", "kind": "subscription", "provider": "claude", "isDefault": true,
            "installed": true, "loggedIn": false, "loggingIn": false, "identity": null,
            "limitedUntil": null, "usage": null, "createdAt": 0
        }))
        .expect("an account")
    }

    fn the_composers_sign_in_opens_the_provider_page_checks(cx: &mut TestAppContext) {
        let (url, _sent) = recording_engine();
        cx.update(|cx| cx.set_global(Prefs::default()));
        let store: Entity<Store> = store_at(cx, &url, |s| {
            s.loaded = true;
            s.accounts = vec![signed_out()];
            s.models = vec![model("claude-cli/sonnet"), model("claude-cli/opus")];
            s.agents = vec![agent()];
            s.chats.chats = vec![chat()];
        });
        let slot: Rc<RefCell<Option<Entity<ChatScreen>>>> = Rc::new(RefCell::new(None));
        let keep = slot.clone();
        let window = host(cx, move |window, cx| {
            let view = cx.new(|cx| ChatScreen::new("chat-1".to_string(), store, window, cx));
            *keep.borrow_mut() = Some(view.clone());
            view
        });
        let view = slot.borrow().clone().expect("the chat is made");
        let routes: Rc<RefCell<Vec<Route>>> = Rc::default();
        let sink = routes.clone();
        cx.update(|cx| {
            cx.subscribe(&view, move |_, event: &ChatEvent, _| {
                if let ChatEvent::Navigate(route) = event {
                    sink.borrow_mut().push(route.clone());
                }
            })
            .detach();
        });
        let press = |cx: &mut TestAppContext, id: &str| {
            let id = id.to_string();
            cx.update_window(window.into(), move |_, window, cx| window.click(id, cx))
                .expect("the window is open");
        };
        press(cx, "model-trigger");
        frame(cx, window);
        let offered = cx
            .update_window(window.into(), |_, window: &mut gpui_kit::Window, _| {
                window.try_find("model-setup".to_string()).is_some()
            })
            .expect("the window is open");
        assert!(offered, "the signed-out account offers Sign in in the composer");
        assert!(
            cx.update_window(window.into(), |_, window: &mut gpui_kit::Window, _| {
                window.try_find("model-backups".to_string()).is_none()
            })
            .expect("the window is open"),
            "the picker no longer opens backups of the chat (owner, 2026-11-17)"
        );
        press(cx, "model-setup");
        assert_eq!(
            *routes.borrow(),
            vec![Route::Settings {
                section: Section::Providers,
                provider: Some("claude".to_string()),
                skill: None,
            }],
            "Sign in opens the Claude page of Settings › Providers"
        );
    }

    #[gpui_kit::test]
    async fn the_composers_sign_in_opens_the_provider_page(cx: &mut TestAppContext) {
        the_composers_sign_in_opens_the_provider_page_checks(cx);
    }
}

/// A chat nobody can answer: the "Add agent" scene stands in for the composer, so there is no send; once an agent
/// joins, the composer is back.
#[cfg(test)]
mod no_agent {
    use gpui_kit::TestAppContext;
    use serde_json::json;

    use super::draws::{add_chat, drawn, full_frame, settled_chat};

    #[gpui_kit::test]
    async fn a_chat_with_no_agent_offers_add_agent_and_no_send(cx: &mut TestAppContext) {
        let (window, chat) = settled_chat(cx, 0);
        add_chat(cx, &chat, "chat-1", "", "", 0.);
        let agent: crate::net::types::Agent = serde_json::from_value(json!({
            "id": "a", "projectId": null, "name": "Atlas", "title": "", "description": "", "instructions": "",
            "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "workspace",
            "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
            "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
        }))
        .expect("an agent");
        let store = chat.read_with(cx, |c, _| c.store.clone());
        cx.update(|cx| store.update(cx, |s, _| s.agents.push(agent)));
        full_frame(cx, window);
        assert!(drawn(cx, window, "chat-add-agent"), "the chat offers Add agent");
        assert!(!drawn(cx, window, "send"), "and has no send");

        cx.update(|cx| {
            store.update(cx, |s, cx| {
                s.chats
                    .chats
                    .iter_mut()
                    .for_each(|c| c.agent_ids = vec!["a".to_string()]);
                cx.notify();
            })
        });
        cx.update(|cx| chat.update(cx, |_, cx| cx.notify()));
        full_frame(cx, window);
        assert!(!drawn(cx, window, "chat-add-agent"), "an agent joined");
        assert!(drawn(cx, window, "send"), "the composer is back");
    }
}
