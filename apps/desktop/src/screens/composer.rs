// The message box (Home and the chat; prototype Inicio/Chat, the web app's src/features/composer.tsx): a raised card with
// the text (Enter sends, Shift+Enter breaks the line, grows to 8 lines), files to attach (+, up to 10, 20 MB each),
// the round send button, and under the box a tools slot (access, context, the model). It only collects: whoever owns it decides what sending means
// (create the chat, send, or queue) through `on_submit`, and can hand the text back when sending failed.
// Only two symbols (design spec phase 3 §2): @ opens what the screen offers (`set_sources`), an agent or a team (a
// chip in its hue, "@handle" in the text); + opens a menu with everything else: attach files (⌘U), call someone, use
// a skill (its list, searched as you type), and what the screen adds (`set_more`: summarize, a new chat, what
// changed…). # and $ are plain text again; / at a line's start opens the commands.
// ↑/↓ move, Enter or Tab pick, Esc closes; the list enters with motion. Files can be attached by the + menu, Ctrl+U
// (⌘U on macOS), a drop from the desktop, or a paste of files or an image.
use std::{
    cell::Cell,
    ops::Range,
    path::{Path, PathBuf},
    rc::Rc,
};

use gpui_kit::{
    assets::IconName,
    base::input::{
        InlineToken, InlineTokenContext, InputAccessibility, InputContent, InputEvent, Paste, Textarea, TextareaState,
    },
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;

use crate::ui::Action;
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    bind::{self, Binding},
    theme::{self, tokens},
    ui::{
        button::{Button, Size, Variant},
        face::{self, AgentFace},
        icon::{self, icon},
        layout,
        loader::Loader,
        motion, space,
    },
};

const MAX_FILES: usize = 10;
const MAX_FILE_BYTES: u64 = 20 * 1024 * 1024;
/// How many options a menu lists (the web's).
const MAX_OPTIONS: usize = 8;

/// A file on its way into the box: a path (a pick or a drop), or a picture from the clipboard, which is written to its
/// path first (the send uploads files by path).
enum Incoming {
    Path(PathBuf),
    Image(PathBuf, Vec<u8>),
}

/// Reads one incoming file (off the UI thread): a picture is written, then the file's size is read (0 when it can't be,
/// as before). None when a picture can't be written.
fn read_incoming(incoming: Incoming) -> Option<(PathBuf, u64)> {
    let path = match incoming {
        Incoming::Path(path) => path,
        Incoming::Image(path, bytes) => match std::fs::write(&path, &bytes) {
            Ok(()) => path,
            Err(e) => {
                eprintln!("paste: {e}");
                return None;
            }
        },
    };
    let size = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    Some((path, size))
}

/// What the person sends: the text and the files chosen.
#[derive(Clone)]
pub struct Draft {
    pub text: String,
    pub files: Vec<PathBuf>,
}

pub type OnSubmit = Rc<dyn Fn(Draft, &mut Window, &mut App) + 'static>;

/// Renders the tools slot (the model picker) each frame.
pub type Tools = Rc<dyn Fn(&mut Window, &mut App) -> AnyElement>;

/// What opens a menu.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Trigger {
    /// `@`: call or mention an agent or a team (on Home, the first one answers), or a project's file (the agent reads it).
    Mention,
    /// + › Use a skill: a skill (no symbol; the chip carries "$handle", as the server reads it).
    Skill,
    /// `/` at a line's start: a command.
    Command,
    /// The + button: what the box can do here.
    More,
}

impl Trigger {
    /// The symbol that opens a menu as it's typed: @ names someone, / runs a command.
    fn of(c: char) -> Option<Self> {
        match c {
            '@' => Some(Self::Mention),
            '/' => Some(Self::Command),
            _ => None,
        }
    }

    /// The symbol a chip carries for this trigger: "$" for a skill, "@" for an agent or a team.
    fn sigil(self) -> char {
        if self == Self::Skill { '$' } else { '@' }
    }
}

/// What an option shows before its name.
#[derive(Clone)]
pub enum Mark {
    Face(usize),
    Icon(IconName),
}

/// One option of a menu: its handle (what the text carries), name, a line beside it, and an action for Zorel's own
/// commands (run here instead of written).
#[derive(Clone)]
pub struct MenuOption {
    pub id: String,
    pub label: String,
    pub hint: Option<String>,
    pub mark: Mark,
    pub run: Option<Action>,
}

/// What the screen offers for a trigger.
pub type Sources = Rc<dyn Fn(Trigger, &App) -> Vec<MenuOption> + 'static>;

/// What the screen adds to the + menu (each option runs its action).
pub type More = Rc<dyn Fn(&App) -> Vec<MenuOption> + 'static>;

/// Why the box can't send what is typed (nobody is in the chat yet, say), or None when it can. Read on every frame.
pub type Blocked = Rc<dyn Fn(&str, &App) -> Option<String> + 'static>;

/// The menu open now: its trigger, where it began in the text (bytes), the options and the selected one.
struct Menu {
    trigger: Trigger,
    start: usize,
    options: Vec<MenuOption>,
    selected: usize,
}

/// The trigger the cursor is in: the run of non-space characters before it starts with @ (after a space or at the
/// start), or with / at the start of a line. Returns the trigger, where it starts and what's typed after it.
fn trigger_at(text: &str, cursor: usize) -> Option<(Trigger, usize, &str)> {
    let before = text.get(..cursor)?;
    let start = before
        .char_indices()
        .rev()
        .find(|(_, c)| c.is_whitespace())
        .map_or(0, |(i, c)| i + c.len_utf8());
    let word = &before[start..];
    let first = word.chars().next()?;
    let trigger = Trigger::of(first)?;
    if trigger == Trigger::Command && start > 0 && !before[..start].ends_with('\n') {
        return None;
    }
    Some((trigger, start, &word[first.len_utf8()..]))
}

/// What a screen reader is told about the box: a multiline text field named "Message", with the visible hint.
fn accessibility(placeholder: &str) -> InputAccessibility {
    InputAccessibility::new(Some(Role::MultilineTextInput))
        .with_label(Some(t!("composer.label").into_owned().into()))
        .with_placeholder(Some(placeholder.to_string().into()))
}

/// The options that match what's typed, best first (the handle starts with it, then a word of the name, then anywhere).
pub fn rank(options: Vec<MenuOption>, query: &str) -> Vec<MenuOption> {
    let q = query.to_lowercase();
    let score = |o: &MenuOption| {
        let id = o.id.to_lowercase();
        let words: Vec<String> = o.label.split([' ', '/']).map(str::to_lowercase).collect();
        if id.starts_with(&q) {
            0
        } else if words.iter().any(|w| w.starts_with(&q)) {
            1
        } else if id.contains(&q) || o.label.to_lowercase().contains(&q) {
            2
        } else {
            3
        }
    };
    let mut scored: Vec<(u8, MenuOption)> = options
        .into_iter()
        .map(|o| (score(&o), o))
        .filter(|(s, _)| *s < 3)
        .collect();
    scored.sort_by_key(|(s, _)| *s);
    scored.into_iter().map(|(_, o)| o).take(MAX_OPTIONS).collect()
}

pub struct Composer {
    text: Entity<TextareaState>,
    files: Vec<PathBuf>,
    error: Option<String>,
    /// What stops the box from sending (set by a screen that knows who answers); None: nothing does.
    blocked: Option<Blocked>,
    on_submit: OnSubmit,
    /// Under the box (the chat's access, context and model).
    tools: Option<Tools>,
    /// Inside the box's bottom bar, between + and send (Home: project, who answers, the model).
    bar: Option<Tools>,
    sources: Option<Sources>,
    more: Option<More>,
    menu: Option<Menu>,
    /// A list opened from + (a skill): it follows what's typed after where it opened, up to a space.
    forced: Option<(Trigger, usize)>,
    large: bool,
    /// A reply runs: the send button's name is the queue's (set_queueing).
    queueing: bool,
    /// Files being read into the box (a pick, a drop, a paste): the box says Attaching… and Send waits for them, as the
    /// web's composer waits for its uploads.
    attaching: usize,
    /// A file is dragged over the box (`on_drag_move`): the box says Drop files to attach.
    dropping: bool,
    _subscription: Subscription,
    /// Text to add at the end on the next frame (it needs the window to edit the box).
    pending_append: Option<String>,
    /// Enter while the menu is open picks (screens/composer.rs › new).
    _enter: Subscription,
    /// Draws the composer again when what its tools read changes (see `watch`).
    _watch: Option<Binding>,
    /// The box's top in window coordinates, measured in the last paint: the list opens above it only if it fits there.
    box_top: Rc<Cell<f32>>,
}

impl Composer {
    pub fn new(
        placeholder: String,
        large: bool,
        on_submit: OnSubmit,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let text = cx.new(|cx| {
            let mut state = TextareaState::new(window, cx).placeholder(placeholder.clone());
            state.set_auto_grow(if large { 2 } else { 1 }, 8, cx);
            // A screen reader hears a multiline text field named "Message", with the hint as its placeholder.
            state.set_accessibility(accessibility(&placeholder));
            state
        });
        let sub = cx.subscribe_in(&text, window, |this, _, event: &InputEvent, window, cx| match event {
            InputEvent::PressEnter { shift: false, .. } => {
                if this.menu.is_some() {
                    this.pick(None, window, cx);
                } else {
                    this.submit(window, cx);
                }
            }
            InputEvent::Change => this.follow(cx),
            InputEvent::Blur => {
                this.menu = None;
                cx.notify();
            }
            _ => {}
        });
        // Enter with the menu open picks. It's taken before any key binding sees it: the box binds Enter to "send"
        // and bindings run before key listeners, so a listener on the box never gets it.
        let me = cx.entity().downgrade();
        let enter = cx.intercept_keystrokes(move |event, window, cx| {
            let k = &event.keystroke;
            if k.key != "enter" || k.modifiers.shift || k.modifiers.platform || k.modifiers.control {
                return;
            }
            let Some(me) = me.upgrade() else { return };
            let open = {
                let c = me.read(cx);
                c.menu.is_some() && c.text.read(cx).focus_handle(cx).is_focused(window)
            };
            if open {
                me.update(cx, |this, cx| this.pick(None, window, cx));
                cx.stop_propagation();
            }
        });
        Self {
            text,
            files: Vec::new(),
            error: None,
            blocked: None,
            on_submit,
            tools: None,
            bar: None,
            sources: None,
            more: None,
            menu: None,
            forced: None,
            large,
            queueing: false,
            attaching: 0,
            dropping: false,
            _subscription: sub,
            _enter: enter,
            pending_append: None,
            _watch: None,
            // Unknown until the first paint: the list opens above, as it always did.
            box_top: Rc::new(Cell::new(f32::MAX)),
        }
    }

    /// While a reply runs, the send button says the message joins the queue (the web's composer.queue).
    pub fn set_queueing(&mut self, queueing: bool) {
        self.queueing = queueing;
    }

    /// Draws the composer again whenever what `read` reads changes. The tools row reads the chat's signals this way, so
    /// the composer depends on those and on nothing else of the chat.
    pub fn watch(&mut self, cx: &mut Context<Self>, read: impl FnMut() + 'static) {
        self._watch = Some(bind::watch(cx, read));
    }

    pub fn set_tools(&mut self, tools: Tools) {
        self.tools = Some(tools);
    }

    /// What sits inside the bottom bar, after + (it takes the room up to send).
    pub fn set_bar(&mut self, bar: Tools) {
        self.bar = Some(bar);
    }

    /// The hint shown while the box is empty (a chat names who answers: "Message Ana").
    pub fn set_placeholder(&mut self, text: String, window: &mut Window, cx: &mut Context<Self>) {
        self.text.update(cx, |t, cx| {
            t.set_accessibility(accessibility(&text));
            t.set_placeholder(text, window, cx);
        });
    }

    /// What stops the box from sending: its reason is shown under the box, and Send and Enter wait for it to clear.
    pub fn set_blocked(&mut self, blocked: Blocked) {
        self.blocked = Some(blocked);
    }

    /// The reason the box can't send what is typed, if any.
    fn blocked_by(&self, typed: &str, cx: &App) -> Option<String> {
        self.blocked.as_ref().and_then(|b| b(typed, cx))
    }

    /// What the menus offer here.
    pub fn set_sources(&mut self, sources: Sources) {
        self.sources = Some(sources);
    }

    /// What the + menu adds here (the chat: summarize, a new chat, what changed, the commands run).
    pub fn set_more(&mut self, more: More) {
        self.more = Some(more);
    }

    /// Focus the text (Home autofocuses it).
    pub fn focus(&self, window: &mut Window, cx: &mut App) {
        self.text.update(cx, |t, cx| t.focus(window, cx));
    }

    /// Sending failed: the text comes back and the reason shows under the box.
    /// Adds a paragraph at the end of the box (a file's path, a terminal's selection) and focuses it.
    pub fn append(&mut self, text: String, cx: &mut Context<Self>) {
        self.pending_append = Some(text);
        cx.notify();
    }

    /// Puts text in the box (a rewound message) and focuses it.
    pub fn set_text(&mut self, text: String, window: &mut Window, cx: &mut Context<Self>) {
        let content = self.content_with_chips(&text, cx);
        self.text.update(cx, |t, cx| t.set_value(content, window, cx));
        self.error = None;
        self.focus(window, cx);
        cx.notify();
    }

    /// Puts a queued message back in the box, its text and its files, and focuses it. The files replace the box's
    /// (as the text does), so a message edited from the queue comes back whole.
    pub fn set_draft(&mut self, draft: Draft, window: &mut Window, cx: &mut Context<Self>) {
        for path in &self.files {
            release_picture(path, cx);
        }
        self.files = draft.files;
        self.set_text(draft.text, window, cx);
    }

    /// What the box holds now: its text and its files (read by the tests).
    #[cfg(test)]
    pub fn draft(&self, cx: &App) -> Draft {
        Draft {
            text: self.text.read(cx).value().to_string(),
            files: self.files.clone(),
        }
    }

    pub fn restore(&mut self, text: String, error: String, window: &mut Window, cx: &mut Context<Self>) {
        let content = self.content_with_chips(&text, cx);
        self.text.update(cx, |t, cx| t.set_value(content, window, cx));
        self.error = Some(error);
        cx.notify();
    }

    /// The text as a typed message holds it: each `@handle` or `$handle` that the screen offers becomes its chip again.
    /// A queued, edited or returned message keeps only its text, so its chips come back from what the screen offers now.
    fn content_with_chips(&self, text: &str, cx: &App) -> InputContent {
        let mut content = InputContent::new(text.to_string());
        let Some(sources) = self.sources.as_ref() else {
            return content;
        };
        for trigger in [Trigger::Mention, Trigger::Skill] {
            let sigil = trigger.sigil();
            for option in sources(trigger, cx) {
                for range in handle_spans(text, sigil, &option.id) {
                    // A span that overlaps a chip already placed stays plain text.
                    if let Ok(next) = content.clone().with_token(range, mention_token(trigger, &option)) {
                        content = next;
                    }
                }
            }
        }
        content
    }

    /// The text changed: open, narrow or close the menu for the trigger under the cursor.
    fn follow(&mut self, cx: &mut Context<Self>) {
        let state = self.text.read(cx);
        let (value, cursor) = (state.value().to_string(), state.cursor());
        // A list opened from + keeps following what's typed after it opened, until a space ends it.
        let forced = self.forced.and_then(|(trigger, start)| {
            let typed = value.get(start..cursor)?;
            (!typed.chars().any(char::is_whitespace)).then(|| (trigger, start, typed.to_string()))
        });
        if forced.is_none() {
            self.forced = None;
        }
        let found = self
            .sources
            .clone()
            .zip(forced.or_else(|| trigger_at(&value, cursor).map(|(t, s, q)| (t, s, q.to_string()))));
        self.menu = found.and_then(|(sources, (trigger, start, query))| {
            let options = rank(sources(trigger, cx), &query);
            let selected = self
                .menu
                .as_ref()
                .filter(|m| m.trigger == trigger)
                .map_or(0, |m| m.selected.min(options.len().saturating_sub(1)));
            (!options.is_empty()).then_some(Menu {
                trigger,
                start,
                options,
                selected,
            })
        });
        cx.notify();
    }

    fn step(&mut self, by: isize, cx: &mut Context<Self>) {
        if let Some(menu) = &mut self.menu {
            let n = menu.options.len() as isize;
            menu.selected = (menu.selected as isize + by).rem_euclid(n) as usize;
            cx.notify();
        }
    }

    /// Puts the option in the text (a chip for agents, teams and skills; "/name " for an engine command) or runs
    /// Zorel's command.
    fn pick(&mut self, at: Option<usize>, window: &mut Window, cx: &mut Context<Self>) {
        let Some(menu) = self.menu.take() else { return };
        let Some(option) = menu.options.get(at.unwrap_or(menu.selected)).cloned() else {
            return;
        };
        let end = self.text.read(cx).cursor();
        let range = menu.start..end;
        self.text.update(cx, |t, cx| {
            match (&option.run, menu.trigger) {
                (Some(_), _) => {
                    // Zorel's command runs; its "/word" leaves the text.
                    let value = t.value().to_string();
                    let cleaned = format!("{}{}", &value[..range.start], &value[range.end.min(value.len())..]);
                    t.set_value(cleaned, window, cx);
                }
                (None, Trigger::Command) => {
                    let value = t.value().to_string();
                    let next = format!(
                        "{}/{} {}",
                        &value[..range.start],
                        option.id,
                        &value[range.end.min(value.len())..]
                    );
                    t.set_value(next, window, cx);
                }
                (None, trigger) => {
                    if t.replace_range_with_token(range, mention_token(trigger, &option), window, cx)
                        .is_ok()
                    {
                        t.insert(" ", window, cx);
                    }
                }
            }
        });
        self.forced = None;
        // After this update ends: the option may update the composer itself (+ › Call someone, Attach), and an entity
        // cannot be updated while it is being updated (that closed the app).
        if let Some(run) = option.run {
            window.defer(cx, move |window, cx| run(window, cx));
        }
        cx.notify();
    }

    /// The + menu: attach, call someone, use a skill, then what the screen adds. Pressed again, it closes.
    fn open_more(&mut self, cx: &mut Context<Self>) {
        if self.menu.as_ref().is_some_and(|m| m.trigger == Trigger::More) {
            self.menu = None;
            cx.notify();
            return;
        }
        let me = cx.entity().downgrade();
        let action = |f: fn(&mut Self, &mut Window, &mut Context<Self>)| -> Action {
            let me = me.clone();
            Rc::new(move |window, cx| {
                let _ = me.update(cx, |this, cx| f(this, window, cx));
            })
        };
        let mut options = vec![
            MenuOption {
                id: "attach".into(),
                label: t!("composer.more.attach").into_owned(),
                hint: Some(t!("composer.more.attachHint").into_owned()),
                mark: Mark::Icon(IconName::File),
                run: Some(action(|this, _, cx| this.attach(cx))),
            },
            MenuOption {
                id: "call".into(),
                label: t!("composer.more.call").into_owned(),
                hint: None,
                mark: Mark::Icon(IconName::Users),
                run: Some(action(Self::call)),
            },
        ];
        let has_skills = self.sources.as_ref().is_some_and(|s| !s(Trigger::Skill, cx).is_empty());
        if has_skills {
            options.push(MenuOption {
                id: "skill".into(),
                label: t!("composer.more.skill").into_owned(),
                hint: None,
                mark: Mark::Icon(IconName::Zap),
                run: Some(action(Self::open_skills)),
            });
        }
        if let Some(more) = &self.more {
            options.extend(more(cx));
        }
        let start = self.text.read(cx).cursor();
        self.menu = Some(Menu {
            trigger: Trigger::More,
            start,
            options,
            selected: 0,
        });
        cx.notify();
    }

    /// + › Call someone: an @ at the cursor, which opens the list.
    fn call(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.text.update(cx, |t, cx| {
            let (value, cursor) = (t.value().to_string(), t.cursor());
            let after_space = value[..cursor].chars().last().is_none_or(char::is_whitespace);
            t.insert(if after_space { "@" } else { " @" }, window, cx);
        });
        self.focus(window, cx);
    }

    /// + › Use a skill: the skills' list at the cursor, searched by what's typed next.
    fn open_skills(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let start = self.text.read(cx).cursor();
        self.forced = Some((Trigger::Skill, start));
        self.focus(window, cx);
        self.follow(cx);
    }

    fn submit(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        // Files still being read are not in the message yet: Send (and Enter) wait for them.
        if self.attaching > 0 {
            return;
        }
        let typed = self.text.read(cx).value().trim().to_string();
        if typed.is_empty() && self.files.is_empty() {
            return;
        }
        if self.blocked_by(&typed, cx).is_some() {
            return;
        }
        // Files alone still say something.
        let text = if typed.is_empty() {
            t!("composer.seeAttachments").into_owned()
        } else {
            typed
        };
        let files = std::mem::take(&mut self.files);
        for path in &files {
            release_picture(path, cx);
        }
        self.error = None;
        self.menu = None;
        self.text.update(cx, |t, cx| t.set_value("", window, cx));
        cx.notify();
        // After this update ends: the owner may hand the text back (`restore`: nobody to answer), which updates the
        // composer, and an entity cannot be updated while it is being updated (that closed the app).
        let on_submit = self.on_submit.clone();
        window.defer(cx, move |window, cx| on_submit(Draft { text, files }, window, cx));
    }

    fn attach(&mut self, cx: &mut Context<Self>) {
        let picked = cx.prompt_for_paths(PathPromptOptions {
            files: true,
            directories: false,
            multiple: true,
            prompt: None,
        });
        cx.spawn(async move |this, cx| {
            let Ok(Ok(Some(paths))) = picked.await else { return };
            let _ = this.update(cx, |this, cx| {
                this.attach_incoming(paths.into_iter().map(Incoming::Path).collect(), cx)
            });
        })
        .detach();
    }

    /// Takes files into the message (the picker, a drop, a paste). They are read off the UI thread, and the box says
    /// Attaching… and holds Send until they are in. The send still uploads them by path (the chat may not exist before
    /// it), as before.
    fn attach_incoming(&mut self, incoming: Vec<Incoming>, cx: &mut Context<Self>) {
        self.attaching += 1;
        cx.notify();
        cx.spawn(async move |this, cx| {
            let read = cx
                .background_executor()
                .spawn(async move { incoming.into_iter().filter_map(read_incoming).collect::<Vec<_>>() })
                .await;
            let _ = this.update(cx, |this, cx| {
                this.attaching -= 1;
                this.add_files(read, cx);
            });
        })
        .detach();
    }

    /// Adds the files read (up to MAX_FILES; one over MAX_FILE_BYTES is refused by name).
    fn add_files(&mut self, read: Vec<(PathBuf, u64)>, cx: &mut Context<Self>) {
        for (path, size) in read {
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            if size > MAX_FILE_BYTES {
                self.error = Some(t!("composer.tooBig", name = name).into_owned());
            } else if self.files.len() < MAX_FILES && !self.files.contains(&path) {
                self.files.push(path);
            }
        }
        cx.notify();
    }

    /// A paste of files or of a copied image attaches them. It returns true when the text paste must be left out: only
    /// for files, whose names come as text too. A picture keeps its text (a copy from a page or an office app may carry
    /// both, and the text must not be lost). A clipboard with nothing to attach returns false and the paste is text.
    fn paste_files(&mut self, cx: &mut Context<Self>) -> bool {
        let Some(item) = cx.read_from_clipboard() else {
            return false;
        };
        let mut incoming = Vec::new();
        for entry in item.entries {
            match entry {
                ClipboardEntry::ExternalPaths(files) => {
                    incoming.extend(files.paths().iter().cloned().map(Incoming::Path));
                }
                ClipboardEntry::Image(image) => {
                    let extension = match image.format {
                        ImageFormat::Png => "png",
                        ImageFormat::Jpeg => "jpg",
                        ImageFormat::Webp => "webp",
                        ImageFormat::Gif => "gif",
                        ImageFormat::Tiff => "tiff",
                        ImageFormat::Bmp => "bmp",
                        _ => "img",
                    };
                    let path = std::env::temp_dir().join(format!("zorel-paste-{}.{extension}", image.id));
                    incoming.push(Incoming::Image(path, image.bytes));
                }
                ClipboardEntry::String(_) => {}
            }
        }
        // A clipboard with only text is left to the box.
        if incoming.is_empty() {
            return false;
        }
        let has_paths = incoming.iter().any(|item| matches!(item, Incoming::Path(_)));
        self.attach_incoming(incoming, cx);
        has_paths
    }

    /// The open menu, floating above the box.
    fn menu_view(&self, window: &mut Window, cx: &mut Context<Self>) -> Option<AnyElement> {
        let menu = self.menu.as_ref()?;
        let p = theme::palette(window);
        let rows: Vec<AnyElement> = menu
            .options
            .iter()
            .enumerate()
            .map(|(i, o)| {
                let on = i == menu.selected;
                let mark: AnyElement = match o.mark {
                    Mark::Face(tone) => AgentFace::new(SharedString::from(format!("menu-face-{}", o.id)), tone)
                        .size(icon::MD)
                        .into_any_element(),
                    Mark::Icon(name) => icon(name, icon::MD)
                        .text_color(if on { p.accent_text } else { p.text_muted })
                        .into_any_element(),
                };
                div()
                    .id(SharedString::from(format!("menu-option-{i}")))
                    .test_support()
                    .role(if menu.trigger == Trigger::More {
                        Role::MenuItem
                    } else {
                        Role::ListBoxOption
                    })
                    .aria_selected(on)
                    .flex()
                    .items_center()
                    .gap(px(space::X2_5))
                    .min_h(px(tokens::CONTROL_H))
                    .px(px(space::X2_5))
                    .py(px(space::X1))
                    .rounded(px(tokens::RADIUS_ITEM))
                    .when(on, |r| r.bg(p.bg_control))
                    .text_color(if on { p.text } else { p.text_secondary })
                    .child(div().flex_none().w(px(icon::MD)).flex().justify_center().child(mark))
                    // The label, and what it does under it (two lines, so a long hint is read whole).
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .flex_1()
                            .min_w_0()
                            .child(div().truncate().child(o.label.clone()))
                            .when_some(o.hint.clone(), |c, h| {
                                c.child(div().type_size(Step::Small).text_color(p.text_muted).child(h))
                            }),
                    )
                    .on_mouse_move(cx.listener(move |this, _, _, cx| {
                        if let Some(m) = &mut this.menu
                            && m.selected != i
                        {
                            m.selected = i;
                            cx.notify();
                        }
                    }))
                    .on_mouse_down(
                        MouseButton::Left,
                        cx.listener(move |this, _, window, cx| {
                            cx.stop_propagation();
                            this.pick(Some(i), window, cx);
                        }),
                    )
                    .into_any_element()
            })
            .collect();
        let key = format!("composer-menu-{:?}", menu.trigger);
        // The + menu is a menu of actions; the others list what to put in the text.
        let role = if menu.trigger == Trigger::More {
            Role::Menu
        } else {
            Role::ListBox
        };
        // Floating above the box: the absolute box places it (out of the flow, nothing moves); the panel inside
        // enters with motion (motion::enter sets its own position, so it never goes on the absolute box).
        let panel = layout::panel("composer-menu", p)
            .w_full()
            .max_h(px(tokens::MENU_MAX_H))
            .overflow_y_scroll()
            .flex()
            .flex_col()
            .role(role)
            .children(rows);
        // Above the box when the capped list fits over it (its top, from the last paint), else below.
        let above = self.box_top.get() >= tokens::MENU_MAX_H + space::X1_5;
        // Deferred: the list paints over what comes after the composer (a home card, the transcript), not under it.
        Some(
            deferred(
                div()
                    .absolute()
                    .left_0()
                    .map(|d| {
                        if above {
                            d.bottom_full().mb(px(space::X1_5))
                        } else {
                            d.top_full().mt(px(space::X1_5))
                        }
                    })
                    .map(|d| {
                        if menu.trigger == Trigger::More {
                            d.w(px(layout::LIST_W + space::X10))
                        } else {
                            d.w(px(layout::LIST_W))
                        }
                    })
                    .max_w_full()
                    .child(motion::enter(panel, SharedString::from(key), motion::MENU_IN_MS, -4.)),
            )
            .with_priority(1)
            .into_any_element(),
        )
    }
}

/// The box while a file is dragged over it: the hint in its middle, over the text (the web's dropHere).
fn drop_hint(p: &tokens::Palette) -> AnyElement {
    div()
        .id("composer-drop")
        .test_support()
        .absolute()
        .inset_0()
        .flex()
        .items_center()
        .justify_center()
        .rounded(px(tokens::RADIUS_CARD))
        .bg(p.bg_raised)
        .type_size(Step::Body)
        .text_color(p.text_secondary)
        .child(t!("composer.dropHere").into_owned())
        .into_any_element()
}

/// Whether a file is a picture, by its extension: the box previews it. A picture that will not load shows the file icon.
fn is_picture(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|e| e.to_str())
            .map(str::to_ascii_lowercase)
            .as_deref(),
        Some("png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "tif" | "tiff")
    )
}

/// Drops a picture the box no longer holds from the asset cache, so its decoded pixels do not stay in memory.
fn release_picture(path: &Path, cx: &mut App) {
    if is_picture(path) {
        ImageSource::from(path.to_path_buf()).remove_asset(cx);
    }
}

/// The preview of a picture the box holds, drawn from its file. Any other file has none and is a chip.
fn picture_preview(i: usize, path: &Path, p: &tokens::Palette) -> Option<AnyElement> {
    is_picture(path).then(|| {
        div()
            .id(SharedString::from(format!("file-preview-{i}")))
            .test_support()
            .size(px(space::X14))
            .rounded(px(tokens::RADIUS_ITEM))
            .overflow_hidden()
            .border_1()
            .border_color(p.border)
            .bg(p.bg_control)
            .child(
                img(path.to_path_buf())
                    .size_full()
                    .object_fit(ObjectFit::Cover)
                    .with_fallback(|| {
                        div()
                            .flex()
                            .items_center()
                            .justify_center()
                            .size_full()
                            .child(icon(IconName::File, icon::MD))
                            .into_any_element()
                    }),
            )
            .into_any_element()
    })
}

/// The chip shown while files are being read into the box: a spinning mark and the word (the web's Attaching…).
fn attaching_chip(p: &tokens::Palette) -> AnyElement {
    div()
        .id("composer-attaching")
        .test_support()
        .flex()
        .items_center()
        .gap(px(space::X1_5))
        .h(px(tokens::CONTROL_H_SM))
        .px(px(space::X2_5))
        .rounded_full()
        .bg(p.bg_control)
        .type_size(Step::Small)
        .text_color(p.text_muted)
        .child(
            Loader::new("composer-attaching-mark")
                .size(icon::XS)
                .color(p.text_muted),
        )
        .child(t!("composer.attaching").into_owned())
        .into_any_element()
}

/// The chip a pick makes of an option: its id carries the hue (`face:<tone>|handle`, or `plain|handle`), its text is the
/// sigil and the handle, and a skill's label says what it is.
fn mention_token(trigger: Trigger, option: &MenuOption) -> InlineToken {
    let sigil = trigger.sigil();
    let mark = match option.mark {
        Mark::Face(tone) => format!("face:{tone}"),
        Mark::Icon(_) => "plain".to_string(),
    };
    // A skill's chip says what it is ("Skill: Post de lançamento"); the text keeps "$handle".
    let label = if trigger == Trigger::Skill {
        t!("composer.skillChip", name = option.label).into_owned()
    } else {
        option.label.clone()
    };
    InlineToken::new(format!("{mark}|{}", option.id), format!("{sigil}{}", option.id)).with_label(label)
}

/// Where `sigil` + `handle` stands in `text` as a word of its own: after a space or at the start, and not run on by the
/// rest of a handle (so `@at` is not inside `@atlas` or `@tech-leader`, and `@tech.` at a sentence's end still is one).
fn handle_spans(text: &str, sigil: char, handle: &str) -> Vec<Range<usize>> {
    if handle.is_empty() {
        return Vec::new();
    }
    let needle = format!("{sigil}{handle}");
    text.match_indices(&needle)
        .map(|(start, _)| start)
        .filter(|&start| {
            let before = text[..start].chars().next_back();
            before.is_none_or(char::is_whitespace) && !continues_handle(&text[start + needle.len()..])
        })
        .map(|start| start..start + needle.len())
        .collect()
}

/// Whether the text after a handle goes on with it: a letter, a digit, `-` or `_`, or a `.` that a word follows.
fn continues_handle(rest: &str) -> bool {
    let mut chars = rest.chars();
    match chars.next() {
        Some(c) if c.is_alphanumeric() || c == '-' || c == '_' => true,
        Some('.') => chars.next().is_some_and(char::is_alphanumeric),
        _ => false,
    }
}

/// A mention or skill chip inside the text: the agent's hue (or a neutral wash), its name.
fn chip(ctx: &InlineTokenContext, window: &mut Window, _: &mut App) -> AnyElement {
    let p = theme::palette(window);
    let id = ctx.token().id().to_string();
    let tone = id
        .strip_prefix("face:")
        .and_then(|rest| rest.split('|').next())
        .and_then(|t| t.parse::<usize>().ok());
    let (bg, fg) = match tone {
        Some(tone) => {
            let hue = face::hue(p, tone);
            (face::mix(hue, 0.18, p.bg_raised), hue)
        }
        None => (p.bg_control, p.text),
    };
    div()
        .px(px(space::X1))
        .rounded(px(tokens::RADIUS_CONTROL_SM / 2.))
        .bg(if ctx.is_selected() { p.accent_soft } else { bg })
        .text_color(fg)
        .child(ctx.token().text().clone())
        .into_any_element()
}

impl Render for Composer {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl Composer {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        if let Some(more) = self.pending_append.take() {
            let now = self.text.read(cx).value().trim_end().to_string();
            let next = if now.is_empty() {
                more
            } else {
                format!("{now}\n\n{more}")
            };
            self.text.update(cx, |t, cx| t.set_value(next, window, cx));
            self.focus(window, cx);
        }
        let p = theme::palette(window);
        let mut chips: Vec<AnyElement> = self
            .files
            .iter()
            .enumerate()
            .map(|(i, path)| {
                let name = path
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default();
                let remove = Button::icon_only(
                    SharedString::from(format!("remove-file-{i}")),
                    IconName::Close,
                    t!("composer.removeFile", name = name.clone()).into_owned(),
                )
                .size(Size::Xs)
                .on_click(cx.listener(move |this, _, _, cx| {
                    let removed = this.files.remove(i);
                    release_picture(&removed, cx);
                    cx.notify();
                }));
                match picture_preview(i, path, p) {
                    // A picture is shown as itself, its remove control over the corner, on an opaque control fill so it
                    // stays visible over a light screenshot.
                    Some(preview) => div()
                        .relative()
                        .child(preview)
                        .child(
                            div()
                                .absolute()
                                .top(px(space::X1))
                                .right(px(space::X1))
                                .child(remove.variant(Variant::Secondary)),
                        )
                        .into_any_element(),
                    None => div()
                        .flex()
                        .items_center()
                        .gap(px(space::X1_5))
                        .h(px(tokens::CONTROL_H_SM))
                        .pl(px(space::X2_5))
                        .pr(px(space::X1))
                        .rounded_full()
                        .bg(p.bg_control)
                        .type_size(Step::Small)
                        .text_color(p.text_secondary)
                        .child(icon(IconName::File, icon::XS))
                        .child(div().max_w(px(180.)).truncate().child(name))
                        .child(remove)
                        .into_any_element(),
                }
            })
            .collect();
        if self.attaching > 0 {
            chips.push(attaching_chip(p));
        }
        let tools = self.tools.clone().map(|f| f(window, cx));
        let bar = self.bar.clone().map(|f| f(window, cx));
        let typed = self.text.read(cx).value().trim().to_string();
        let blocked = self.blocked_by(&typed, cx);
        let can_send = self.attaching == 0 && (!typed.is_empty() || !self.files.is_empty()) && blocked.is_none();
        // Over the box, with a file dragged in the window (a drag that left it, or ended, shows nothing).
        let dropping = self.dropping && cx.has_active_drag();
        let menu = self.menu_view(window, cx);
        let open = self.menu.is_some();
        div()
            .relative()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            // With a menu open, the arrows, Tab and Esc are the menu's (Enter: see `new`).
            .capture_key_down(cx.listener(move |this, event: &KeyDownEvent, window, cx| {
                if !open {
                    return;
                }
                match event.keystroke.key.as_str() {
                    "down" => this.step(1, cx),
                    "up" => this.step(-1, cx),
                    // Enter here too: with the + menu open, the focus is on the + button, not the text.
                    "tab" | "enter" => this.pick(None, window, cx),
                    "escape" => {
                        this.menu = None;
                        this.forced = None;
                        cx.notify();
                    }
                    _ => return,
                }
                cx.stop_propagation();
            }))
            // A paste of files or a picture attaches it before the box pastes text. It is the Paste action, so ⌘V, Ctrl+V,
            // Edit › Paste and the right-click menu all reach it (a key listener missed the last two).
            .capture_action(cx.listener(|this, _: &Paste, _, cx| {
                if this.paste_files(cx) {
                    cx.stop_propagation();
                }
            }))
            // Ctrl+U or ⌘U attaches files without opening the menu (the + menu names the key for the platform).
            .on_key_down(cx.listener(|this, event: &KeyDownEvent, _, cx| {
                let k = &event.keystroke;
                if k.key == "u" && (k.modifiers.platform || k.modifiers.control) && !k.modifiers.shift {
                    this.attach(cx);
                    cx.stop_propagation();
                }
            }))
            .children(menu)
            .child(
                div()
                    .id("composer-box")
                    .test_support()
                    .relative()
                    // The box's top, every frame: the open list picks above or below by it.
                    .child(
                        canvas(
                            {
                                let top = self.box_top.clone();
                                move |b, _, _| top.set(f32::from(b.origin.y))
                            },
                            |_, _, _, _| {},
                        )
                        .absolute()
                        .size_full()
                        .top_0()
                        .left_0(),
                    )
                    // The prototype's box: a card (18) on the surface, 14 above the text and 12 under the bar, 16 at the sides.
                    .rounded(px(tokens::RADIUS_CARD))
                    .bg(p.bg_surface)
                    .border_1()
                    .border_color(p.border_strong)
                    .px(px(space::X4))
                    .pt(px(space::X3) + px(space::X0_5))
                    .pb(px(space::X3))
                    .flex()
                    .flex_col()
                    .gap(px(space::X3))
                    // Files dropped from the desktop attach; while they are over the box, its edge and tone show the drop
                    // (the web's dragging state) and the hint says what dropping does.
                    .drag_over::<ExternalPaths>({
                        let (line, faint) = (p.accent_line, p.accent_faint);
                        move |style, _, _, _| style.border_color(line).bg(faint)
                    })
                    .on_drag_move::<ExternalPaths>(cx.listener(|this, event: &DragMoveEvent<ExternalPaths>, _, cx| {
                        let over = event.bounds.contains(&event.event.position);
                        if this.dropping != over {
                            this.dropping = over;
                            cx.notify();
                        }
                    }))
                    .on_drop(cx.listener(|this, paths: &ExternalPaths, _, cx| {
                        this.dropping = false;
                        this.attach_incoming(paths.paths().iter().cloned().map(Incoming::Path).collect(), cx);
                    }))
                    // A 1px light along the top edge (the prototype's raised piece), clear of the rounded corners.
                    .child(
                        div()
                            .absolute()
                            .top_0()
                            .left(px(tokens::RADIUS_CARD))
                            .right(px(tokens::RADIUS_CARD))
                            .h_px()
                            .bg(p.highlight),
                    )
                    .when(!chips.is_empty(), |c| {
                        c.child(
                            div()
                                .flex()
                                .flex_wrap()
                                .gap(px(space::X1_5))
                                .pb(px(space::X2))
                                .children(chips),
                        )
                    })
                    .child(
                        div()
                            .type_size(if self.large { Step::Lead } else { Step::Body })
                            .text_color(p.text)
                            .child(Textarea::new(&self.text).token(chip)),
                    )
                    .child(
                        div()
                            .flex()
                            .flex_wrap()
                            .items_center()
                            .gap(px(space::X1))
                            .child(
                                Button::icon_only("more", IconName::Plus, t!("composer.more.label").into_owned())
                                    .menu(self.menu.as_ref().is_some_and(|m| m.trigger == Trigger::More))
                                    .on_click(cx.listener(|this, _, _, cx| this.open_more(cx))),
                            )
                            .child(div().flex_1().min_w_0().children(bar))
                            .child(
                                Button::icon_only(
                                    "send",
                                    IconName::ArrowUp,
                                    if self.queueing {
                                        t!("composer.queue").into_owned()
                                    } else {
                                        t!("composer.send").into_owned()
                                    },
                                )
                                // Muted (the control fill, a dim arrow) while there is nothing to send, blue once there is.
                                .variant(if can_send { Variant::Primary } else { Variant::Secondary })
                                .disabled(!can_send)
                                .on_click(cx.listener(|this, _, window, cx| this.submit(window, cx))),
                            ),
                    )
                    // Last, so the hint covers the box while a file is dragged over it (the web's "Drop files to attach").
                    .when(dropping, |c| c.child(drop_hint(p))),
            )
            // The tools (access, context, model) sit under the box, so the box holds only the text, + and send; on a
            // narrow screen they wrap.
            .when_some(tools, |c, t| c.child(div().w_full().px(px(space::X1)).child(t)))
            .when_some(blocked, |c, why| {
                c.child(
                    div()
                        .px(px(space::X1))
                        .type_size(Step::Body)
                        .text_color(p.text_muted)
                        .child(why),
                )
            })
            .when_some(self.error.clone(), |c, e| {
                c.child(
                    div()
                        .px(px(space::X1))
                        .type_size(Step::Body)
                        .text_color(p.danger)
                        .child(e),
                )
            })
    }
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::rc::Rc;

    use std::path::PathBuf;

    use super::{Composer, Mark, MenuOption, Sources, Trigger, handle_spans, rank, trigger_at};
    use crate::screens::agents::testing::{frame, host};
    use crate::state::prefs::Prefs;
    use crate::ui::space;
    use gpui_kit::assets::IconName;
    use gpui_kit::{
        AppContext as _, ClipboardEntry, ClipboardItem, ClipboardString, Entity, ExternalPaths, FileDropEvent, Image,
        ImageFormat, PlatformInput, TestAppContext, WindowHandle, base::Root, base::input::Paste, point, px,
        test::TestWindowExt as _,
    };

    #[test]
    fn triggers_open_where_the_cursor_is() {
        assert_eq!(
            trigger_at("hi @at", 6).map(|t| (t.0, t.1, t.2)),
            Some((Trigger::Mention, 3, "at"))
        );
        assert_eq!(trigger_at("mail me@x", 9), None); // not after a space
        // # and $ are text: "post com #promoção", "R$ 50".
        assert_eq!(trigger_at("post com #promo", 15), None);
        assert_eq!(trigger_at("R$ 50 ok $sk", 12), None);
        // / opens the commands only at a line's start.
        assert_eq!(trigger_at("/comp", 5).map(|t| t.2), Some("comp"));
        assert_eq!(trigger_at("a /comp", 7), None);
        assert_eq!(trigger_at("a\n/new", 6).map(|t| t.0), Some(Trigger::Command));
    }

    #[test]
    fn a_handle_is_a_mention_only_as_a_word_of_its_own() {
        // "@at" is not inside "@atlas"; a handle after a letter ("mail@atlas") and a skill's "$" are not a mention.
        assert_eq!(handle_spans("oi @atlas, e @at", '@', "atlas"), vec![3..9]);
        assert!(handle_spans("mail@atlas", '@', "atlas").is_empty());
        assert!(handle_spans("$atlas", '@', "atlas").is_empty());
        assert!(handle_spans("@atlas", '@', "").is_empty());
        // A handle that goes on with "-", "_" or a word after a "." is another handle; a "." that ends a sentence is not.
        assert!(handle_spans("@tech-leader", '@', "tech").is_empty());
        assert!(handle_spans("@tech_x", '@', "tech").is_empty());
        assert!(handle_spans("@tech.leader", '@', "tech").is_empty());
        assert_eq!(handle_spans("@tech-leader", '@', "tech-leader"), vec![0..12]);
        assert_eq!(handle_spans("fale com @tech.", '@', "tech"), vec![9..14]);
    }

    #[test]
    fn options_rank_by_handle_then_name() {
        let o = |id: &str, label: &str| MenuOption {
            id: id.into(),
            label: label.into(),
            hint: None,
            mark: Mark::Icon(IconName::Search),
            run: None,
        };
        let ranked = rank(
            vec![o("rosa", "Rosa"), o("atlas", "Atlas"), o("nova", "Nova Atlas")],
            "at",
        );
        let ids: Vec<&str> = ranked.iter().map(|o| o.id.as_str()).collect();
        assert_eq!(ids, ["atlas", "nova"]);
    }

    /// A composer in a window; its menu offers two commands for "/" and nothing for the other triggers.
    fn composer_in(cx: &mut TestAppContext) -> (WindowHandle<Root>, Entity<Composer>) {
        let slot: Rc<RefCell<Option<Entity<Composer>>>> = Rc::default();
        let keep = slot.clone();
        let window = host(cx, move |window, cx| {
            let composer = cx.new(|cx| Composer::new("Message".to_string(), false, Rc::new(|_, _, _| {}), window, cx));
            *keep.borrow_mut() = Some(composer.clone());
            composer
        });
        let composer = slot.borrow().clone().expect("the composer is made");
        let sources: Sources = Rc::new(|trigger, _| {
            if trigger != Trigger::Command {
                return Vec::new();
            }
            ["compact", "new"]
                .into_iter()
                .map(|id| MenuOption {
                    id: id.into(),
                    label: format!("/{id}"),
                    hint: None,
                    mark: Mark::Icon(IconName::Search),
                    run: None,
                })
                .collect()
        });
        composer.update(cx, |c, _| c.set_sources(sources));
        (window, composer)
    }

    /// Focuses the box, types "/comp" at its start, and says whether the commands menu opened.
    fn typing_a_slash_opens_the_commands(
        cx: &mut TestAppContext,
        window: WindowHandle<Root>,
        composer: &Entity<Composer>,
    ) -> bool {
        let composer = composer.clone();
        cx.update_window(window.into(), move |_, window, cx| {
            composer.update(cx, |c, cx| c.focus(window, cx));
        })
        .expect("the window is open");
        cx.update_window(window.into(), |_, window, cx| window.input("/comp", cx))
            .expect("the window is open");
        frame(cx, window);
        cx.update_window(window.into(), |_, window, _| {
            window.try_find("menu-option-0".to_string()).is_some()
        })
        .expect("the window is open")
    }

    // "/" at the start opens the commands.
    #[gpui_kit::test]
    async fn a_slash_opens_the_commands(cx: &mut TestAppContext) {
        cx.update(|cx| cx.set_global(Prefs::default()));
        let (window, composer) = composer_in(cx);
        assert!(typing_a_slash_opens_the_commands(cx, window, &composer));
    }

    // + › Call someone puts "@" in the box. The option updates the composer itself, so it must not run inside the
    // update that picks it (an entity cannot be updated while it is being updated: that closed the app).
    #[gpui_kit::test]
    async fn the_plus_menus_call_someone_puts_an_at_in_the_box_without_a_nested_update(cx: &mut TestAppContext) {
        cx.update(|cx| cx.set_global(Prefs::default()));
        let (window, composer) = composer_in(cx);
        let open = composer.clone();
        cx.update_window(window.into(), move |_, window, cx| {
            open.update(cx, |c, cx| {
                c.focus(window, cx);
                c.open_more(cx);
            });
        })
        .expect("the window is open");
        frame(cx, window);
        let pick = composer.clone();
        cx.update_window(window.into(), move |_, window, cx| {
            // Call someone is the second option; picking it runs inside the composer's own update.
            pick.update(cx, |c, cx| c.pick(Some(1), window, cx));
        })
        .expect("the window is open");
        frame(cx, window);
        let typed = cx
            .update_window(window.into(), move |_, _, cx| {
                composer.read(cx).text.read(cx).value().to_string()
            })
            .expect("the window is open");
        assert_eq!(typed, "@");
    }

    // Send with nobody to answer: the owner hands the text back (`restore`, as the chat and Home do). Send runs inside the
    // composer's own update (Enter), so the owner must hear of it after that update ends (that closed the app).
    #[gpui_kit::test]
    async fn a_send_handed_back_by_its_owner_returns_to_the_box_without_a_nested_update(cx: &mut TestAppContext) {
        cx.update(|cx| cx.set_global(Prefs::default()));
        let slot: Rc<RefCell<Option<Entity<Composer>>>> = Rc::default();
        let keep = slot.clone();
        let window = host(cx, move |window, cx| {
            let me = keep.clone();
            let on_submit: super::OnSubmit = Rc::new(move |draft, window, cx| {
                let composer = me.borrow().clone().expect("the composer is made");
                composer.update(cx, |c, cx| c.restore(draft.text, "nobody".into(), window, cx));
            });
            let composer = cx.new(|cx| Composer::new("Message".to_string(), false, on_submit, window, cx));
            *keep.borrow_mut() = Some(composer.clone());
            composer
        });
        let composer = slot.borrow().clone().expect("the composer is made");
        let send = composer.clone();
        cx.update_window(window.into(), move |_, window, cx| {
            send.update(cx, |c, cx| {
                c.set_text("oi".into(), window, cx);
                c.submit(window, cx);
            });
        })
        .expect("the window is open");
        frame(cx, window);
        let (typed, error) = cx
            .update_window(window.into(), move |_, _, cx| {
                let c = composer.read(cx);
                (c.text.read(cx).value().to_string(), c.error.clone())
            })
            .expect("the window is open");
        assert_eq!((typed.as_str(), error.as_deref()), ("oi", Some("nobody")));
    }

    /// Draws the window now, without the background work a frame would run (what the box shows while files are read).
    fn draw_now(cx: &mut TestAppContext, window: WindowHandle<Root>) {
        cx.update_window(window.into(), |_, window, cx| window.render_frame(cx))
            .expect("the window is open");
    }

    /// Whether the element with this id is on the window's last frame.
    fn shows(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &'static str) -> bool {
        cx.update_window(window.into(), move |_, window, _| {
            window.try_find(id.to_string()).is_some()
        })
        .expect("the window is open")
    }

    /// Whether the send button is disabled on the last frame.
    fn send_is_disabled(cx: &mut TestAppContext, window: WindowHandle<Root>) -> Option<bool> {
        cx.update_window(window.into(), |_, window, _| {
            window.try_find("send".to_string()).and_then(|e| e.disabled())
        })
        .expect("the window is open")
    }

    /// Files in a path list that does not exist (their size reads as 0, so they are attached as they are).
    fn paths(name: &str) -> Vec<PathBuf> {
        vec![PathBuf::from(format!("/nonexistent/zorel-test/{name}"))]
    }

    #[gpui_kit::test]
    async fn dropped_files_show_the_hint_then_attach_once_they_are_read(cx: &mut TestAppContext) {
        let (window, _composer) = composer_in(cx);
        let (at, beside) = cx
            .update_window(window.into(), |_, window, _| {
                let bounds = window.find("composer-box".to_string()).bounds();
                // Just outside the box's top-left corner: the box sits at the window's origin in this test.
                (bounds.center(), bounds.origin - point(px(space::X1), px(space::X1)))
            })
            .expect("the window is open");
        let dropped = ExternalPaths(paths("drop.txt").into_iter().collect());
        let file_drop = |cx: &mut TestAppContext, event: FileDropEvent| {
            cx.update_window(window.into(), move |_, window, cx| {
                window.dispatch_event(PlatformInput::FileDrop(event), cx);
            })
            .expect("the window is open");
        };
        draw_now(cx, window);
        file_drop(
            cx,
            FileDropEvent::Entered {
                position: at,
                paths: dropped,
            },
        );
        file_drop(cx, FileDropEvent::Pending { position: at });
        draw_now(cx, window);
        assert!(
            shows(cx, window, "composer-drop"),
            "the hint shows while a file is over the box"
        );
        file_drop(cx, FileDropEvent::Pending { position: beside });
        draw_now(cx, window);
        assert!(
            !shows(cx, window, "composer-drop"),
            "the hint goes when the file leaves the box"
        );
        file_drop(cx, FileDropEvent::Pending { position: at });
        draw_now(cx, window);

        file_drop(cx, FileDropEvent::Submit { position: at });
        draw_now(cx, window);
        assert!(
            !shows(cx, window, "composer-drop"),
            "the hint goes once the file is dropped"
        );
        assert!(
            shows(cx, window, "composer-attaching"),
            "the box says Attaching… while the file is read"
        );
        assert_eq!(send_is_disabled(cx, window), Some(true), "Send waits for the file");

        cx.run_until_parked();
        draw_now(cx, window);
        assert!(!shows(cx, window, "composer-attaching"), "the file is in");
        assert!(shows(cx, window, "remove-file-0"), "the file is a chip of the message");
        assert_ne!(
            send_is_disabled(cx, window),
            Some(true),
            "Send is on with a file to send"
        );
    }

    #[gpui_kit::test]
    async fn pasted_files_attach_and_a_paste_of_text_is_left_to_the_box(cx: &mut TestAppContext) {
        let (window, composer) = composer_in(cx);
        let focused = composer.clone();
        cx.update_window(window.into(), move |_, window, cx| {
            focused.update(cx, |c, cx| c.focus(window, cx))
        })
        .expect("the window is open");
        cx.update(|cx| {
            cx.write_to_clipboard(ClipboardItem {
                entries: vec![ClipboardEntry::ExternalPaths(ExternalPaths(
                    paths("paste.txt").into_iter().collect(),
                ))],
            })
        });
        cx.update_window(window.into(), |_, window, cx| window.press(PASTE_KEY, cx))
            .expect("the window is open");
        cx.run_until_parked();
        draw_now(cx, window);
        assert!(shows(cx, window, "remove-file-0"), "a paste of files attaches them");

        // Text is not a file: the paste goes on as text, and nothing is attached.
        cx.update(|cx| cx.write_to_clipboard(ClipboardItem::new_string("texto".to_string())));
        cx.update_window(window.into(), |_, window, cx| window.press(PASTE_KEY, cx))
            .expect("the window is open");
        cx.run_until_parked();
        draw_now(cx, window);
        assert!(!shows(cx, window, "remove-file-1"), "a paste of text attaches nothing");
        assert!(!shows(cx, window, "composer-attaching"));
        let (_, text) = files_and_text(cx, &composer);
        assert_eq!(text, "texto", "the text lands in the box");
    }

    // A picture in the box is drawn as itself; another file stays a chip. Both keep their remove control.
    #[gpui_kit::test]
    async fn a_picture_in_the_box_is_previewed_and_another_file_is_a_chip(cx: &mut TestAppContext) {
        cx.update(|cx| cx.set_global(Prefs::default()));
        let (window, composer) = composer_in(cx);
        cx.update(|cx| {
            composer.update(cx, |c, cx| {
                c.files.push(PathBuf::from("/nonexistent/zorel-test/shot.png"));
                c.files.push(PathBuf::from("/nonexistent/zorel-test/notes.txt"));
                cx.notify();
            })
        });
        draw_now(cx, window);
        assert!(shows(cx, window, "file-preview-0"), "a picture is previewed");
        assert!(
            !shows(cx, window, "file-preview-1"),
            "a file that is not a picture is a chip"
        );
        assert!(shows(cx, window, "remove-file-0"), "a previewed picture can be removed");
        assert!(shows(cx, window, "remove-file-1"), "a chip can be removed");
    }

    /// The key gpui binds to Paste on this platform (⌘V on macOS, where Ctrl+V is not a paste).
    const PASTE_KEY: &str = if cfg!(target_os = "macos") { "cmd-v" } else { "ctrl-v" };

    /// A picture's bytes. The paste names its file by the bytes, so each test uses its own `tag` (tests run in parallel).
    fn picture_bytes(tag: &str) -> Vec<u8> {
        [b"\x89PNG\r\n\x1a\n".as_slice(), tag.as_bytes()].concat()
    }

    /// The picture as gpui reads it from the clipboard.
    fn picture(tag: &str) -> Image {
        Image::from_bytes(ImageFormat::Png, picture_bytes(tag))
    }

    /// Focuses the box, so a paste goes to it.
    fn focus_box(cx: &mut TestAppContext, window: WindowHandle<Root>, composer: &Entity<Composer>) {
        let composer = composer.clone();
        cx.update_window(window.into(), move |_, window, cx| {
            composer.update(cx, |c, cx| c.focus(window, cx));
        })
        .expect("the window is open");
    }

    /// The files the box holds and its text, read from the app (not from the last frame).
    fn files_and_text(cx: &mut TestAppContext, composer: &Entity<Composer>) -> (Vec<PathBuf>, String) {
        cx.update(|cx| {
            let composer = composer.read(cx);
            (composer.files.clone(), composer.text.read(cx).value().to_string())
        })
    }

    /// A picture pressed in with ⌘V/Ctrl+V attaches as a PNG file; the file holds the picture's bytes.
    #[gpui_kit::test]
    async fn a_pasted_picture_attaches_as_a_png_file(cx: &mut TestAppContext) {
        let (window, composer) = composer_in(cx);
        focus_box(cx, window, &composer);
        cx.update(|cx| {
            cx.write_to_clipboard(ClipboardItem {
                entries: vec![ClipboardEntry::Image(picture("key"))],
            })
        });
        cx.update_window(window.into(), |_, window, cx| window.press(PASTE_KEY, cx))
            .expect("the window is open");
        cx.run_until_parked();
        draw_now(cx, window);
        assert!(
            shows(cx, window, "remove-file-0"),
            "a pasted picture is a file of the message"
        );
        let (files, text) = files_and_text(cx, &composer);
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].extension().and_then(|e| e.to_str()), Some("png"));
        assert_eq!(
            std::fs::read(&files[0]).expect("the picture is written"),
            picture_bytes("key")
        );
        assert!(text.is_empty(), "a picture is not pasted as text");
        let _ = std::fs::remove_file(&files[0]);
    }

    /// A copied picture that also carries text (its link from a browser, or the cells of an office app) attaches, and
    /// the text is pasted too: neither is lost.
    #[gpui_kit::test]
    async fn a_picture_with_text_on_the_clipboard_attaches_and_the_text_comes_too(cx: &mut TestAppContext) {
        let (window, composer) = composer_in(cx);
        focus_box(cx, window, &composer);
        cx.update(|cx| {
            cx.write_to_clipboard(ClipboardItem {
                entries: vec![
                    ClipboardEntry::String(ClipboardString::new("https://example.com/cat.png".to_string())),
                    ClipboardEntry::Image(picture("text")),
                ],
            })
        });
        cx.update_window(window.into(), |_, window, cx| window.press(PASTE_KEY, cx))
            .expect("the window is open");
        cx.run_until_parked();
        draw_now(cx, window);
        let (files, text) = files_and_text(cx, &composer);
        assert_eq!(
            files.len(),
            1,
            "the picture attaches although the clipboard has text too"
        );
        assert_eq!(
            text, "https://example.com/cat.png",
            "the text that came with the picture is pasted too"
        );
        let _ = std::fs::remove_file(&files[0]);
    }

    /// A composer whose @ offers one agent, Atlas, in hue 2.
    fn composer_with_an_agent(cx: &mut TestAppContext) -> (WindowHandle<Root>, Entity<Composer>) {
        let (window, composer) = composer_in(cx);
        let sources: Sources = Rc::new(|trigger, _| {
            if trigger != Trigger::Mention {
                return Vec::new();
            }
            vec![MenuOption {
                id: "atlas".into(),
                label: "Atlas".into(),
                hint: None,
                mark: Mark::Face(2),
                run: None,
            }]
        });
        composer.update(cx, |c, _| c.set_sources(sources));
        (window, composer)
    }

    /// A message that goes back to the box (a queued one, edited) keeps its @agent as the chip a typed one has; a handle
    /// the screen does not offer stays plain text.
    #[gpui_kit::test]
    async fn an_edited_message_brings_its_mention_back_as_a_chip(cx: &mut TestAppContext) {
        let (window, composer) = composer_with_an_agent(cx);
        cx.update_window(window.into(), |_, window, cx| {
            composer.update(cx, |c, cx| {
                c.set_text("ola @atlas bom dia @nobody".to_string(), window, cx)
            });
        })
        .expect("the window is open");
        let (text, chips) = cx.update(|cx| {
            let state = composer.read(cx).text.read(cx);
            let chips: Vec<(std::ops::Range<usize>, String, String)> = state
                .tokens()
                .iter()
                .map(|span| {
                    (
                        span.range(),
                        span.token().id().to_string(),
                        span.token().text().to_string(),
                    )
                })
                .collect();
            (state.value().to_string(), chips)
        });
        assert_eq!(text, "ola @atlas bom dia @nobody", "the words are the same");
        assert_eq!(
            chips,
            vec![(4..10, "face:2|atlas".to_string(), "@atlas".to_string())],
            "@atlas is a chip again, @nobody is not"
        );
    }

    /// Edit › Paste and the right-click menu run the Paste action, not a key press: a picture still attaches.
    #[gpui_kit::test]
    async fn a_paste_from_the_menu_attaches_a_picture(cx: &mut TestAppContext) {
        let (window, composer) = composer_in(cx);
        focus_box(cx, window, &composer);
        cx.update(|cx| {
            cx.write_to_clipboard(ClipboardItem {
                entries: vec![ClipboardEntry::Image(picture("menu"))],
            })
        });
        cx.update_window(window.into(), |_, window, cx| {
            window.dispatch_action(Box::new(Paste), cx)
        })
        .expect("the window is open");
        cx.run_until_parked();
        draw_now(cx, window);
        let (files, text) = files_and_text(cx, &composer);
        assert_eq!(files.len(), 1, "a paste from the menu attaches the picture");
        assert!(text.is_empty());
        let _ = std::fs::remove_file(&files[0]);
    }
}
