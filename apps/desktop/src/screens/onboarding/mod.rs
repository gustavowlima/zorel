// The first run (spec 015; the owner's approved prototype "Primeira vez no Zorel"): one question per screen over the
// orbits of Zorel's mark, Enter going on everywhere. Hello (the mark draws itself; what should I call you; or an invite
// to a team), Scan (what this computer already has, found live: the AIs' sign-ins and local models), Ask (what do you
// want off your plate: the first agent assembles itself beside the words, from zorel-model's keyword table, no model
// call), Trust (how much it may do without asking: the engine's access levels and what each lets it do), Place (this
// is your space: the face lands on an orbit; the workspace's name). Finishing makes the agent, names the person and the
// first workspace, and lands on Home with the agent chosen in the composer.
//
// Motion (all through ui/motion, still under reduced motion, nothing scheduled at rest): a step slides out to the side
// it was left by and the next slides in from the other; the backdrop opens one more orbit and comes a little nearer
// per step; the agent's face is one element that travels between steps (born on Ask, shrinking to the top of Trust,
// flying onto its orbit on Place, where the Orbit carries it on); on finishing the stage settles into where Home's
// composer will be while the orbits open and dim.
use crate::ui::type_scale::{Step as TypeScale, TypeStep};
use std::{
    cell::{Cell, RefCell},
    collections::{HashMap, HashSet},
    rc::Rc,
    time::Instant,
};

use gpui_kit::{
    assets::IconName,
    component::input::{Input, InputEvent, InputState},
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use serde_json::{Value, json};
use zorel_model::onboarding::{SUGGESTIONS, Template, Trust, template_for};

use crate::{
    assets,
    route::Route,
    runtime,
    screens::settings::Section,
    state::{
        prefs::Prefs,
        store::{Method, Store},
    },
    theme::{
        self,
        tokens::{self, Palette},
    },
    ui::{
        brand,
        button::{Button, Size, Variant},
        face::AgentFace,
        icon::icon,
        layout,
        loader::Loader,
        mark::Mark,
        motion,
        orbit::Orbit,
        space,
    },
};

const FALLBACK_MODEL: &str = "claude-cli/sonnet";
/// The command Gemini's CLI runs in a terminal once (the first run copies it).
const AGY: &str = "agy";
/// How long "Copied" stays on its button (the web's copy feedback).
const COPIED_MS: u64 = 1200;
/// In-step elements cascade in this far apart.
const CASCADE_MS: u64 = 150;
/// How far a step slides in and out, and how far a cascading element rises.
const SLIDE_IN: f32 = space::X8;
const RISE: f32 = space::X2_5;
/// The backdrop's zoom per step, and on the way into Home.
const ZOOM_STEP: f32 = 0.03;
const ZOOM_HOME: f32 = 1.25;

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
enum Step {
    Hello,
    Scan,
    Ask,
    Trust,
    Perms,
    /// Whether to look at the person's accounts for ideas (spec 030): the last question before the agent is made.
    Suggest,
}

const STEPS: [Step; 6] = [
    Step::Hello,
    Step::Scan,
    Step::Ask,
    Step::Trust,
    Step::Perms,
    Step::Suggest,
];

impl Step {
    fn index(self) -> usize {
        self as usize
    }

    fn next(self) -> Option<Step> {
        STEPS.get(self.index() + 1).copied()
    }

    fn prev(self) -> Option<Step> {
        self.index().checked_sub(1).map(|i| STEPS[i])
    }

    /// The main button: its label and what it (and Enter) does.
    fn primary(self) -> (&'static str, Move) {
        match self {
            Step::Suggest => ("suggest.enable", Move::Suggest(true)),
            _ => ("firstRun.continue", Move::Advance),
        }
    }

    /// The ghost button left of the main one: its id, label and move.
    fn secondary(self) -> Option<(&'static str, &'static str, Move)> {
        match self {
            Step::Perms => Some(("onboarding-later", "firstRun.permLater", Move::Later)),
            Step::Suggest => Some(("onboarding-suggest-no", "suggest.skip", Move::Suggest(false))),
            _ => None,
        }
    }

    /// Hello shows the ↵ hint beside its button.
    fn enter_hint(self) -> bool {
        self == Step::Hello
    }

    /// The small line under the footer.
    fn footnote(self) -> Option<&'static str> {
        (self == Step::Suggest).then_some("suggest.later")
    }

    /// The steps without a field: the window's key handler takes Enter (and Trust's arrows).
    fn takes_keys(self) -> bool {
        matches!(self, Step::Scan | Step::Trust | Step::Perms | Step::Suggest)
    }
}

/// What a footer button or Enter does on a step.
#[derive(Clone, Copy)]
enum Move {
    Advance,
    /// "Do it later" on the permissions: nothing allowed, then on.
    Later,
    /// The suggestions answer, then the first run finishes.
    Suggest(bool),
}

/// What the person allowed on the permissions step (applied when the first run finishes, except the notice, which is
/// sent when it is allowed). "Do it later" is the default: nothing.
#[derive(Clone, Default)]
struct Perms {
    notifications: bool,
    /// Open when the computer starts.
    login: bool,
    /// The work folder the first agent's project is made on.
    folder: Option<String>,
}

pub enum OnboardingEvent {
    Navigate(Route),
    /// The first agent exists: Home, with it chosen and the composer focused.
    Finished(String),
    /// "Skip" on any step: Home, with no agent made (the preference keeps the first run from coming back).
    Skipped,
}

impl EventEmitter<OnboardingEvent> for Onboarding {}

/// The face that travels between steps: where it is now (centre and side, window pixels), and where the steps want it
/// (their slots, measured as laid out).
#[derive(Default)]
struct Traveller {
    at: Option<(Pixels, Pixels, Pixels)>,
    last: Option<Instant>,
    /// When it was born (it pops in once, on Ask).
    born: Option<Instant>,
    anchors: Rc<RefCell<HashMap<Step, Bounds<Pixels>>>>,
    root: Rc<Cell<Option<Bounds<Pixels>>>>,
}

/// The stage settling into Home's composer: since when, and from where.
struct Settling {
    since: Instant,
}

pub struct Onboarding {
    store: Entity<Store>,
    step: Step,
    /// 1 forward, -1 back: the way steps slide.
    dir: f32,
    /// The step sliding out, before the next comes in.
    leaving: Option<Step>,
    /// Arrivals so far: each one plays its cascade again.
    visits: u32,
    orbit: Entity<Orbit>,
    mark: Entity<Mark>,
    focus: FocusHandle,
    /// The step's field takes the caret on the next draw.
    focus_pending: bool,
    person: Option<Entity<InputState>>,
    invite: Option<Entity<InputState>>,
    invite_open: bool,
    wish: Option<Entity<InputState>>,
    /// The first agent the words make now, the one giving way to it (fading out), and how many swaps so far.
    template: Option<Template>,
    was: Option<Template>,
    swaps: u32,
    level: Trust,
    perms: Perms,
    /// The answer to the suggestions step (sent when the first run finishes); none until it is given.
    suggest: Option<bool>,
    traveller: Traveller,
    settling: Option<Settling>,
    /// The CLIs being installed now.
    installing: HashSet<&'static str>,
    /// Each CLI's version on this computer (none: not installed), once read.
    cli: Option<Value>,
    cli_read: bool,
    /// Each provider's sign-in page, as the engine gave it when the sign-in began (open again while it waits).
    links: HashMap<&'static str, String>,
    copied: bool,
    error: Option<String>,
    busy: bool,
    _poll: Option<Task<()>>,
    _copied: Option<Task<()>>,
    _leave: Option<Task<()>>,
    _swap: Option<Task<()>>,
}

impl Onboarding {
    pub fn new(store: Entity<Store>, cx: &mut Context<Self>) -> Self {
        cx.observe(&store, |_, _, cx| cx.notify()).detach();
        let mut this = Self {
            store,
            step: Step::Hello,
            dir: 1.,
            leaving: None,
            visits: 0,
            orbit: cx.new(|cx| {
                let mut orbit = Orbit::opening(true, false, cx);
                orbit.stage(stage_rings(Step::Hello), 1., cx);
                orbit
            }),
            mark: cx.new(|cx| {
                let mut mark = Mark::new(true, cx);
                mark.busy(true, cx);
                mark
            }),
            focus: cx.focus_handle(),
            focus_pending: true,
            person: None,
            invite: None,
            invite_open: false,
            wish: None,
            template: None,
            was: None,
            swaps: 0,
            level: Trust::default(),
            perms: Perms {
                login: true,
                folder: default_folder(),
                ..Perms::default()
            },
            suggest: None,
            traveller: Traveller::default(),
            settling: None,
            installing: HashSet::new(),
            cli: None,
            cli_read: false,
            links: HashMap::new(),
            copied: false,
            error: None,
            busy: false,
            _poll: None,
            _copied: None,
            _leave: None,
            _swap: None,
        };
        this.read_cli(cx);
        this.poll(cx);
        this
    }

    /// While a sign-in finishes in the browser, the accounts and models are read again every 2 s.
    fn poll(&mut self, cx: &mut Context<Self>) {
        self._poll = Some(cx.spawn(async move |this, cx| {
            loop {
                cx.background_executor().timer(std::time::Duration::from_secs(2)).await;
                let Ok(waiting) = this.update(cx, |this, cx| {
                    let s = this.store.read(cx);
                    s.accounts.iter().any(|a| a.logging_in) || !this.installing.is_empty()
                }) else {
                    break;
                };
                if waiting {
                    let _ = this.update(cx, |this, cx| {
                        this.store.update(cx, |s, cx| s.load(cx));
                        this.read_cli(cx);
                    });
                }
            }
        }));
    }

    fn read_cli(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Value>("/api/cli").await }).await;
            let _ = this.update(cx, |this, cx| {
                this.cli_read = true;
                if let Ok(Ok(v)) = got {
                    this.cli = Some(v);
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// What the person asked to be called (empty: nothing typed).
    fn name(&self, cx: &App) -> String {
        self.person
            .as_ref()
            .map(|i| i.read(cx).value().trim().to_string())
            .unwrap_or_default()
    }

    /// The first agent's name as the questions say it ("your agent" before there is one).
    fn agent_name(&self) -> String {
        self.template.map(|t| t.name.to_string()).unwrap_or_default()
    }

    /// Whether the step may go on: Scan once an AI is ready, Ask once the words make an agent.
    fn can_advance(&self, cx: &App) -> bool {
        match self.step {
            Step::Scan => self.ready(cx),
            Step::Ask => self.template.is_some(),
            _ => true,
        }
    }

    /// An AI the agents can run on is ready (the Builder's pick).
    fn ready(&self, cx: &App) -> bool {
        crate::screens::builder::builder_model(&self.store.read(cx).models).is_some()
    }

    /// Enter: the step's main move.
    fn advance(&mut self, cx: &mut Context<Self>) {
        if self.busy || self.leaving.is_some() || !self.can_advance(cx) {
            return;
        }
        match self.step.next() {
            Some(next) => self.go(next, cx),
            None => self.finish(cx),
        }
    }

    fn run(&mut self, to: Move, cx: &mut Context<Self>) {
        match to {
            Move::Advance => self.advance(cx),
            Move::Later => {
                self.perms = Perms::default();
                self.advance(cx)
            }
            Move::Suggest(enabled) => self.answer_suggestions(enabled, cx),
        }
    }

    fn back(&mut self, cx: &mut Context<Self>) {
        if let Some(prev) = self.step.prev() {
            self.go(prev, cx);
        }
    }

    /// "Skip" on any step: no agent is made, and the first run is not shown again. A name typed so far is kept (Home
    /// greets by it); an empty field keeps the name already saved.
    fn skip(&mut self, cx: &mut Context<Self>) {
        if self.busy {
            return;
        }
        let name = self.name(cx);
        if !name.is_empty() {
            Prefs::update(cx, |p| p.person_name = name);
        }
        Prefs::update(cx, |p| p.first_run_skipped = true);
        cx.emit(OnboardingEvent::Skipped);
    }

    /// Leaves this step (it slides out to the side it was left by) and, once it is gone, arrives at `to`.
    fn go(&mut self, to: Step, cx: &mut Context<Self>) {
        if self.busy || self.leaving.is_some() || to == self.step {
            return;
        }
        self.dir = if to.index() > self.step.index() { 1. } else { -1. };
        if cx.reduce_motion() {
            self.arrive(to, cx);
            return;
        }
        self.leaving = Some(self.step);
        self._leave = Some(cx.spawn(async move |this, cx| {
            cx.background_executor().timer(motion::ms(motion::STEP_OUT_MS)).await;
            let _ = this.update(cx, |this, cx| this.arrive(to, cx));
        }));
        cx.notify();
    }

    fn arrive(&mut self, to: Step, cx: &mut Context<Self>) {
        self.leaving = None;
        self.step = to;
        self.visits += 1;
        self.focus_pending = true;
        let zoom = 1. + ZOOM_STEP * to.index() as f32;
        self.orbit.update(cx, |o, cx| o.stage(stage_rings(to), zoom, cx));
        cx.notify();
    }

    /// The words changed: the agent they make now. A different one swaps in: the old content fades out first.
    fn wish_changed(&mut self, cx: &mut Context<Self>) {
        let text = self
            .wish
            .as_ref()
            .map(|i| i.read(cx).value().to_string())
            .unwrap_or_default();
        let next = template_for(&text);
        if next.map(|t| t.key) == self.template.map(|t| t.key) {
            return;
        }
        let before = self.template;
        self.template = next;
        if next.is_none() {
            // Gone: the next agent is born again (with its pop).
            self.traveller.at = None;
        }
        if before.is_some() && next.is_some() && !cx.reduce_motion() {
            self.was = before;
            self.swaps += 1;
            self._swap = Some(cx.spawn(async move |this, cx| {
                cx.background_executor().timer(motion::ms(motion::SWAP_OUT_MS)).await;
                let _ = this.update(cx, |this, cx| {
                    this.was = None;
                    cx.notify();
                });
            }));
        } else {
            self.was = None;
            self.swaps += 1;
        }
        cx.notify();
    }

    /// Installs a CLI from its official source. A failure shows the engine's reason (its error says it in `message`).
    fn install(&mut self, cli: &'static str, name: String, cx: &mut Context<Self>) {
        self.installing.insert(cli);
        self.error = None;
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let path = format!("/api/cli/{cli}/install");
            let got = runtime::spawn(async move { http.post::<_, Value>(&path, &json!({})).await }).await;
            let _ = this.update(cx, |this, cx| {
                this.installing.remove(cli);
                match got {
                    Ok(Ok(_)) => {}
                    Ok(Err(e)) => this.error = Some(install_failed(e.message(), &name)),
                    Err(_) => this.error = Some(install_failed(None, &name)),
                }
                this.read_cli(cx);
                this.store.update(cx, |s, cx| s.load(cx));
            });
        })
        .detach();
    }

    /// Starts a sign-in. Its page opens once, and the link is kept so that it can be opened again while it waits.
    fn sign_in(&mut self, provider: &'static str, account: String, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        self.error = None;
        cx.spawn(async move |this, cx| {
            let path = format!("/api/accounts/{account}/login");
            let got = runtime::spawn(async move { http.post::<_, Value>(&path, &json!({})).await }).await;
            let _ = this.update(cx, |this, cx| {
                match got {
                    Ok(Ok(v)) => {
                        if let Some(url) = v["url"].as_str() {
                            this.links.insert(provider, url.to_string());
                            cx.open_url(url);
                        }
                    }
                    _ => this.error = Some(t!("accounts.busy").into_owned()),
                }
                this.store.update(cx, |s, cx| s.load(cx));
            });
        })
        .detach();
    }

    /// Copies the `agy` command, and says "Copied" for a moment.
    fn copy_agy(&mut self, cx: &mut Context<Self>) {
        cx.write_to_clipboard(ClipboardItem::new_string(AGY.to_string()));
        self.copied = true;
        self._copied = Some(cx.spawn(async move |this, cx| {
            cx.background_executor()
                .timer(std::time::Duration::from_millis(COPIED_MS))
                .await;
            let _ = this.update(cx, |this, cx| {
                this.copied = false;
                cx.notify();
            });
        }));
        cx.notify();
    }

    /// The new agent as the engine takes it: the template's name, role and instructions, the access chosen on Trust
    /// and the AI the Builder would use.
    fn agent_body(&self, project: Option<&str>, cx: &App) -> Value {
        let t = self.template.unwrap_or(zorel_model::onboarding::GENERAL);
        let model = crate::screens::builder::builder_model(&self.store.read(cx).models)
            .unwrap_or_else(|| FALLBACK_MODEL.into());
        json!({
            "projectId": project, "name": t.name, "title": t.role(), "description": "", "instructions": t.instructions,
            "model": model, "accountId": null, "effort": null, "access": self.level.access(),
            // The hue it was drawn in here, so Home and every other screen show the same agent.
            "color": zorel_model::hue::KEYS.get(t.tone).copied(),
        })
    }

    /// "Enter Zorel": the person's name, the workspace's, the agent; the stage settles into the composer while the
    /// orbits open and dim; then Home.
    fn finish(&mut self, cx: &mut Context<Self>) {
        if self.busy {
            return;
        }
        self.busy = true;
        self.error = None;
        let name = self.name(cx);
        Prefs::update(cx, |p| p.person_name = name);
        let started = cx.background_executor().now();
        self.settling = Some(Settling { since: started });
        self.orbit.update(cx, |o, cx| {
            o.stage(5, ZOOM_HOME, cx);
            o.dim(0., cx);
        });
        cx.notify();
        let folder = self.perms.folder.clone();
        let setting = self.suggest.map(|enabled| {
            self.store.update(cx, |s, cx| {
                s.write(
                    Method::Put,
                    "/api/suggestions/setting".to_string(),
                    json!({ "enabled": enabled }),
                    cx,
                )
            })
        });
        let project = folder.map(|path| {
            let name = std::path::Path::new(&path)
                .file_name()
                .map_or(path.clone(), |n| n.to_string_lossy().into_owned());
            let body = json!({ "name": name, "brief": "", "path": path });
            self.store
                .update(cx, |s, cx| s.write(Method::Post, "/api/projects".to_string(), body, cx))
        });
        #[cfg(not(test))]
        if self.perms.login {
            crate::shell::login_item::set(true);
        }
        cx.spawn(async move |this, cx| {
            let project_id = match project {
                Some(made) => made.await.and_then(|v| v["id"].as_str().map(str::to_string)),
                None => None,
            };
            let sent = this.update(cx, |this, cx| {
                let body = this.agent_body(project_id.as_deref(), cx);
                this.store
                    .update(cx, |s, cx| s.write(Method::Post, "/api/agents".to_string(), body, cx))
            });
            let made = match sent {
                Ok(sent) => sent.await,
                Err(_) => None,
            };
            if let Some(setting) = setting {
                setting.await;
            }
            // The settle plays out before Home takes the window.
            let waited = cx.background_executor().now().saturating_duration_since(started);
            if let Some(rest) = motion::ms(motion::TRAVEL_MS).checked_sub(waited) {
                cx.background_executor().timer(rest).await;
            }
            let _ = this.update(cx, |this, cx| {
                this.busy = false;
                match made.as_ref().and_then(|v| v["id"].as_str().map(str::to_string)) {
                    Some(id) => {
                        // Known at once (the store's reload follows): the first run gives way to Home now.
                        if let Some(agent) = made.and_then(|v| serde_json::from_value(v).ok()) {
                            this.store.update(cx, |s, cx| {
                                if !s.agents.iter().any(|a| a.id == id) {
                                    s.agents.push(agent);
                                    cx.notify();
                                }
                            });
                        }
                        cx.emit(OnboardingEvent::Finished(id));
                    }
                    None => {
                        this.settling = None;
                        this.error = Some(t!("common.loadFailed").into_owned());
                        this.orbit.update(cx, |o, cx| {
                            o.stage(
                                stage_rings(STEPS[STEPS.len() - 1]),
                                1. + ZOOM_STEP * (STEPS.len() - 1) as f32,
                                cx,
                            );
                            o.dim(1., cx);
                        });
                    }
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn settings(&self, provider: Option<&str>, cx: &mut Context<Self>) {
        cx.emit(OnboardingEvent::Navigate(Route::Settings {
            section: Section::Providers,
            provider: provider.map(str::to_string),
            skill: None,
        }))
    }

    /// A field of the flow, made once with the window; Enter does `on_enter`, a change `on_change`.
    fn field(
        &mut self,
        slot: fn(&mut Self) -> &mut Option<Entity<InputState>>,
        placeholder: String,
        on_enter: fn(&mut Self, &mut Window, &mut Context<Self>),
        on_change: Option<fn(&mut Self, &mut Context<Self>)>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Entity<InputState> {
        if let Some(input) = slot(self) {
            return input.clone();
        }
        let input = cx.new(|cx| InputState::new(window, cx).placeholder(placeholder));
        cx.subscribe_in(&input, window, move |this, _, e: &InputEvent, window, cx| match e {
            InputEvent::PressEnter { .. } => on_enter(this, window, cx),
            InputEvent::Change => {
                if let Some(changed) = on_change {
                    changed(this, cx)
                }
            }
            _ => {}
        })
        .detach();
        *slot(self) = Some(input.clone());
        input
    }

    /// Opens the pairing dialog with the invite pasted (Settings › Servers' own flow).
    fn use_invite(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let link = self
            .invite
            .as_ref()
            .map(|i| i.read(cx).value().trim().to_string())
            .unwrap_or_default();
        if !link.is_empty() {
            crate::screens::settings::places::open_invite(link, window, cx);
        }
    }

    /// The AIs step, everything known (the app's tests).
    #[cfg(test)]
    pub(crate) fn show_other_ways_for_test(&mut self, cx: &mut Context<Self>) {
        self.step = Step::Scan;
        self.cli_read = true;
        cx.notify();
    }

    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        // The fields exist from the first draw (they need the window), so the caret can land in the step's own.
        let person = self.field(
            |s| &mut s.person,
            t!("firstRun.namePlaceholder").into_owned(),
            |this, _, cx| this.advance(cx),
            None,
            window,
            cx,
        );
        let wish = self.field(
            |s| &mut s.wish,
            t!("firstRun.askPlaceholder").into_owned(),
            |this, _, cx| this.advance(cx),
            Some(|this, cx| this.wish_changed(cx)),
            window,
            cx,
        );
        self.field(
            |s| &mut s.invite,
            t!("firstRun.invitePlaceholder").into_owned(),
            |this, window, cx| this.use_invite(window, cx),
            None,
            window,
            cx,
        );
        if self.focus_pending && self.leaving.is_none() {
            self.focus_pending = false;
            let field = match self.step {
                Step::Hello => Some(&person),
                Step::Ask => Some(&wish),
                Step::Scan | Step::Trust | Step::Perms | Step::Suggest => None,
            };
            match field {
                Some(f) => f.read(cx).focus_handle(cx).focus(window, cx),
                None => self.focus.focus(window, cx),
            }
        }
        let shown = self.leaving.unwrap_or(self.step);
        let content = self.step_view(shown, p, window, cx);
        let key = SharedString::from(format!("onb-stage-{}", self.visits));
        // The steps place their blocks on the prototype's grid from the window's top; the pill and the footer are over them.
        let stage = div().absolute().inset_0().child(content);
        let stage = match (self.leaving, &self.settling) {
            (Some(_), _) => motion::slide_out(stage, key, motion::STEP_OUT_MS, px(space::X7) * -self.dir),
            (None, Some(s)) => self.settle(stage, s.since, p, window, cx),
            (None, None) => motion::slide_in(stage, key, motion::STEP_IN_MS, SLIDE_IN * self.dir),
        };
        let root = self.traveller.root.clone();
        let face = self.traveller(p, window, cx);
        div()
            .id("onboarding")
            .track_focus(&self.focus)
            .on_key_down(cx.listener(|this, e: &KeyDownEvent, _, cx| this.key(e, cx)))
            .relative()
            .size_full()
            .bg(p.bg_frame)
            .overflow_hidden()
            .child(
                div()
                    .absolute()
                    .inset_0()
                    .child(canvas(move |b, _, _| root.set(Some(b)), |_, _, _, _| {}).size_full()),
            )
            .child(div().absolute().inset_0().child(self.orbit.clone()))
            .child(stage)
            .children(face)
            .children(self.trust_badge(p))
            .child(self.island(p, window, cx))
            // Not in the prototype: the way out the first run always had, kept small in the corner.
            .child(
                div()
                    .absolute()
                    .top(px(tokens::ONB_ISLAND_TOP))
                    .right(px(space::X6))
                    .child(
                        Button::new("onboarding-skip", t!("firstRun.skip").into_owned())
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .disabled(self.busy)
                            .on_click(cx.listener(|this, _, _, cx| this.skip(cx))),
                    ),
            )
            .child(self.footer(p, cx))
            .children(self.step.footnote().filter(|_| self.settling.is_none()).map(|key| {
                div()
                    .absolute()
                    .bottom(px(space::X3))
                    .left_0()
                    .right_0()
                    .flex()
                    .justify_center()
                    .type_size(TypeScale::Small)
                    .text_color(p.text_dim)
                    .child(t!(key).into_owned())
            }))
            .into_any_element()
    }

    /// Keys on the steps without a field (the AIs, trust, permissions): Enter goes on; on Trust, ←/→ move the level.
    fn key(&mut self, e: &KeyDownEvent, cx: &mut Context<Self>) {
        if !self.step.takes_keys() {
            return;
        }
        let at = Trust::ALL.iter().position(|l| *l == self.level).unwrap_or(1);
        match e.keystroke.key.as_str() {
            "enter" => self.run(self.step.primary().1, cx),
            "left" if self.step == Step::Trust => self.level = Trust::ALL[at.saturating_sub(1)],
            "right" if self.step == Step::Trust => self.level = Trust::ALL[(at + 1).min(2)],
            _ => return,
        }
        cx.stop_propagation();
        cx.notify();
    }

    /// The stage on the way into Home: it shrinks toward where Home's composer will stand and its content fades, as
    /// the orbits open and dim behind it.
    fn settle(&self, stage: Div, since: Instant, p: &Palette, window: &mut Window, cx: &App) -> AnyElement {
        let Some(root) = self.traveller.root.get() else {
            return stage.into_any_element();
        };
        let to = composer_rect(root.size);
        let k = if cx.reduce_motion() {
            1.
        } else {
            let t = cx
                .background_executor()
                .now()
                .saturating_duration_since(since)
                .as_secs_f32()
                / motion::ms(motion::TRAVEL_MS).as_secs_f32();
            if t < 1. {
                window.request_animation_frame();
            }
            motion::ease_out_cubic(t.min(1.))
        };
        let lerp = |a: Pixels, b: Pixels| a + (b - a) * k;
        div()
            .absolute()
            .left(lerp(Pixels::ZERO, to.origin.x))
            .top(lerp(Pixels::ZERO, to.origin.y))
            .w(lerp(root.size.width, to.size.width))
            .h(lerp(root.size.height, to.size.height))
            .rounded(px(tokens::RADIUS_CARD) * k)
            .border_1()
            .border_color(motion::fade(p.border_strong, k))
            .bg(motion::fade(p.bg_surface, k))
            .overflow_hidden()
            .child(div().size_full().opacity(1. - k).child(stage))
            .into_any_element()
    }
}

/// How many orbits a step shows: one more per step, from two.
fn stage_rings(step: Step) -> usize {
    step.index() + 2
}

/// Where Home's composer stands in a `w`×`h` window: right of the sidebar, on the page column, under the greeting and
/// title. ponytail: estimated from Home's layout constants, not measured (Home isn't drawn yet); measure Home's box
/// once a shared transition layer exists.
fn composer_rect(window: gpui_kit::Size<Pixels>) -> Bounds<Pixels> {
    let side = Pixels::from(crate::screens::sidebar::OPEN_WIDTH);
    let room = (window.width - side).max(Pixels::ZERO);
    let width = (room - px(space::X7) * 2.).min(px(layout::PAGE_W)).max(Pixels::ZERO);
    let top = Pixels::from(crate::ui::header::HEIGHT) + px(space::X14) + px(space::X12) + px(space::X5);
    Bounds::new(
        point(side + (room - width) / 2., top.min(window.height)),
        size(width, px(tokens::CONTROL_H_LG) * 2.),
    )
}

impl Onboarding {
    /// An element of the step cascading in, `n` places down the cascade (played again on each visit).
    fn cascade(&self, el: impl IntoElement + Styled + 'static, part: &str, n: u64) -> AnyElement {
        motion::enter_after(
            el,
            SharedString::from(format!("onb-{}-{part}", self.visits)),
            CASCADE_MS * n,
            motion::RISE_MS,
            RISE,
        )
    }

    /// The step's headline and the line under it, on the grid, cascading in.
    fn head(&self, title: String, lede: String, p: &Palette) -> Div {
        at(
            tokens::ONB_HEAD_TOP,
            tokens::ONB_HEAD_W,
            div()
                .flex()
                .flex_col()
                .items_center()
                .text_center()
                .child(self.cascade(div().type_step(TypeScale::Headline).child(title), "head-title", 1))
                .child(
                    self.cascade(
                        div()
                            .mt(px(space::X2))
                            .type_step(TypeScale::Lead)
                            .font_weight(FontWeight::NORMAL)
                            .text_color(p.text_muted)
                            .child(lede),
                        "head-lede",
                        2,
                    ),
                ),
        )
    }

    fn step_view(&mut self, step: Step, p: &Palette, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        match step {
            Step::Hello => self.hello(p, cx),
            Step::Scan => self.scan(p, window, cx),
            Step::Ask => self.ask(p, cx),
            Step::Trust => self.trust(p, cx),
            Step::Perms => self.perms(p, window, cx),
            Step::Suggest => self.suggest(p),
        }
    }
}

/// `el` fading and rising in after `delay` ms of an animation `delay + RISE_MS` long (`k` its progress).
fn fade_after<E: Styled>(el: E, k: f32, delay: u64) -> E {
    let total = (delay + motion::RISE_MS) as f32;
    let t = ((k * total - delay as f32) / motion::RISE_MS as f32).clamp(0., 1.);
    let t = motion::ease_out_cubic(t);
    el.opacity(t).relative().top(px(space::X2_5) * (1. - t))
}

/// A big field standing alone (Hello's name, Ask's words): a pill 52 px high with the action blue's edge and its soft ring,
/// the text centred when `center`.
fn big_field(input: impl IntoElement, center: bool, p: &Palette) -> Div {
    div()
        .w_full()
        .h(px(tokens::ONB_FIELD_H))
        .flex()
        .items_center()
        .px(px(space::X5))
        .rounded_full()
        .border_1()
        .border_color(p.accent)
        .bg(p.bg_canvas)
        .shadow(vec![BoxShadow {
            color: p.accent_soft.into(),
            offset: point(px(0.), px(0.)),
            blur_radius: px(0.),
            spread_radius: px(space::X1),
            inset: false,
        }])
        .map(|d| {
            if center {
                d.type_size(TypeScale::Title)
                    .font_weight(FontWeight::MEDIUM)
                    .text_center()
            } else {
                d.type_size(TypeScale::Lead).font_weight(FontWeight::NORMAL)
            }
        })
        .child(div().flex_1().min_w_0().child(input))
}

/// `~/Projetos` when this computer has it: the usual place people keep their projects.
fn default_folder() -> Option<String> {
    let dir = dirs::home_dir()?.join("Projetos");
    dir.is_dir().then(|| dir.to_string_lossy().into_owned())
}

/// A suggestion under the field: a 30 px pill, on a hairline; the one the words match is washed.
fn chip(id: SharedString, label: String, chosen: bool, p: &Palette) -> Stateful<Div> {
    div()
        .id(id)
        .h(px(tokens::CONTROL_H_SM))
        .px(px(space::X3))
        .flex()
        .items_center()
        .rounded_full()
        .border_1()
        .border_color(p.border)
        .bg(if chosen { p.select } else { p.bg_hover })
        .text_color(if chosen { p.text } else { p.text_secondary })
        .type_size(TypeScale::Small)
        .cursor_pointer()
        .hover(|d| d.bg(p.select))
        .child(label)
}

/// One row of a first-run card: a tile, the name (and a small "Optional" pill), what it says under it, a control at the end.
fn row(
    p: &Palette,
    tile: AnyElement,
    title: String,
    optional: bool,
    hint: String,
    control: AnyElement,
    min_h: f32,
) -> AnyElement {
    div()
        .flex()
        .items_center()
        .gap(px(space::X3))
        .min_h(px(min_h))
        .pl(px(space::X4))
        .pr(px(space::X3_5))
        .py(px(space::X2_5))
        .child(tile)
        .child(
            div()
                .flex_1()
                .min_w_0()
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X2))
                        .type_size(TypeScale::Body)
                        .font_weight(FontWeight::MEDIUM)
                        .child(title)
                        .when(optional, |d| {
                            d.child(
                                div()
                                    .px(px(space::X1_5))
                                    .rounded_full()
                                    .bg(p.bg_hover)
                                    .type_size(TypeScale::Label)
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .text_color(p.text_muted)
                                    .child(t!("firstRun.permOptional").into_owned()),
                            )
                        }),
                )
                .child(
                    div()
                        .type_size(TypeScale::Small)
                        .text_color(p.text_muted)
                        .truncate()
                        .child(hint),
                ),
        )
        .child(control)
        .into_any_element()
}

/// The card of a first-run list: rows on the card ground, a hairline between them starting at the text.
fn card_rows(rows: Vec<AnyElement>, p: &Palette) -> Div {
    div()
        .w_full()
        .rounded(px(tokens::RADIUS_CARD))
        .border_1()
        .border_color(p.border)
        .bg(p.bg_surface)
        .overflow_hidden()
        .children(rows.into_iter().enumerate().map(|(i, r)| {
            div()
                .relative()
                .when(i > 0, |d| {
                    d.child(
                        div()
                            .absolute()
                            .top_0()
                            .left(px(tokens::ONB_ROW_INSET))
                            .right(px(space::X4))
                            .h(px(tokens::HAIRLINE))
                            .bg(p.border),
                    )
                })
                .child(r)
        }))
}

/// A block of a step at `top` px from the window's top, `width` wide and centred (the prototype's grid).
fn at(top: f32, width: f32, child: impl IntoElement) -> Div {
    div()
        .absolute()
        .top(px(top))
        .left_0()
        .right_0()
        .flex()
        .justify_center()
        .child(div().w(px(width)).child(child))
}

/// A headline and the line under it on the grid (the ready screen, which animates it as one block).
fn head_block(title: String, lede: String, p: &Palette) -> Div {
    div()
        .flex()
        .flex_col()
        .items_center()
        .text_center()
        .child(div().type_step(TypeScale::Headline).child(title))
        .child(
            div()
                .mt(px(space::X2))
                .type_step(TypeScale::Lead)
                .font_weight(FontWeight::NORMAL)
                .text_color(p.text_muted)
                .child(lede),
        )
}

/// The hero: the illustration's box on the grid, its content centred.
fn hero(child: impl IntoElement) -> Div {
    div()
        .h(px(tokens::ONB_HERO_H))
        .flex()
        .items_center()
        .justify_center()
        .child(child)
}

/// Why an install failed: the engine's reason (its error's `message`), else "Couldn't install {name}.".
fn install_failed(message: Option<String>, name: &str) -> String {
    message.unwrap_or_else(|| t!("providers.installFailed", name = name).into_owned())
}

impl Render for Onboarding {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

mod chrome;
use chrome::{face_ask, face_trust, footer, island};
mod ready;
mod steps;
pub(crate) use ready::ready;
#[cfg(test)]
mod tests;
