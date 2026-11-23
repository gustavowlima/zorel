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
use zorel_model::onboarding::{SUGGESTIONS, Template, Trust, consequences, template_for};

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
        segmented::Segmented,
        space,
    },
};

const FALLBACK_MODEL: &str = "claude-cli/sonnet";
/// The command Gemini's CLI runs in a terminal once (the first run copies it).
const AGY: &str = "agy";
/// How long "Copied" stays on its button (the web's copy feedback).
const COPIED_MS: u64 = 1200;
/// Scan: each thing found comes in this long after the one before it.
const SCAN_EACH_MS: u64 = 500;
/// How near (pixels, x + y + size) the flying face must come to its orbit point to hand over to the Orbit.
const LANDED_PX: f32 = 4.;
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
    Place,
}

const STEPS: [Step; 5] = [Step::Hello, Step::Scan, Step::Ask, Step::Trust, Step::Place];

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
    /// It is on its orbit now: the Orbit draws it.
    landed: bool,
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
    /// The first workspace's name, asked on Place; empty is "Local".
    workspace_name: Option<Entity<InputState>>,
    /// "I don't subscribe to anything" shows the other ways.
    no_sub: bool,
    /// When Scan last began (its rows come in one after another from then).
    scan_at: Instant,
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
        let now = cx.background_executor().now();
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
            workspace_name: None,
            no_sub: false,
            scan_at: now,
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
        let from = self.step;
        self.leaving = None;
        self.step = to;
        self.visits += 1;
        self.focus_pending = true;
        if to == Step::Scan {
            self.scan_at = cx.background_executor().now();
        }
        // Off the orbit again: the face leaves it from where it is circling now.
        if from == Step::Place && self.traveller.landed {
            self.traveller.landed = false;
            self.traveller.at = self.traveller.root.get().map(|r| {
                let still = cx.reduce_motion();
                let now = cx.background_executor().now();
                let orbit = self.orbit.read(cx);
                let ((x, y), radius) = orbit.guest_at(f32::from(r.size.width), f32::from(r.size.height), now, still);
                (
                    r.origin.x + Pixels::from(x),
                    r.origin.y + Pixels::from(y),
                    Pixels::from(2. * radius),
                )
            });
            self.orbit.update(cx, |o, cx| o.guest(None, cx));
        }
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
                    Ok(Err(e)) => this.error = Some(install_failed(e.body_json(), &name)),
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

    /// Finishing: the first workspace takes the name typed on Place; left empty, "Local".
    fn name_workspace(&self, cx: &mut Context<Self>) {
        let typed = self
            .workspace_name
            .as_ref()
            .map(|i| i.read(cx).value().trim().to_string())
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| t!("workspaces.firstName").into_owned());
        let first = crate::shell::workspaces::first(cx);
        if let Err(e) = crate::shell::workspaces::Workspaces::update(cx, |w| w.rename(&first, &typed)) {
            eprintln!("onboarding: couldn't name the first workspace: {e:?}");
        }
    }

    /// The new agent as the engine takes it: the template's name, role and instructions, the access chosen on Trust
    /// and the AI the Builder would use.
    fn agent_body(&self, cx: &App) -> Value {
        let t = self.template.unwrap_or(zorel_model::onboarding::GENERAL);
        let model = crate::screens::builder::builder_model(&self.store.read(cx).models)
            .unwrap_or_else(|| FALLBACK_MODEL.into());
        json!({
            "projectId": null, "name": t.name, "title": t.role(), "description": "", "instructions": t.instructions,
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
        self.name_workspace(cx);
        let started = cx.background_executor().now();
        self.settling = Some(Settling { since: started });
        self.orbit.update(cx, |o, cx| {
            o.stage(5, ZOOM_HOME, cx);
            o.dim(0., cx);
        });
        let body = self.agent_body(cx);
        let sent = self
            .store
            .update(cx, |s, cx| s.write(Method::Post, "/api/agents".to_string(), body, cx));
        cx.notify();
        cx.spawn(async move |this, cx| {
            let made = sent.await;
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
                                stage_rings(Step::Place),
                                1. + ZOOM_STEP * Step::Place.index() as f32,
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

    /// Scan, everything known, with "I don't subscribe to anything" open (the app's tests).
    #[cfg(test)]
    pub(crate) fn show_other_ways_for_test(&mut self, cx: &mut Context<Self>) {
        self.step = Step::Scan;
        self.cli_read = true;
        self.no_sub = true;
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
        let place = self.field(
            |s| &mut s.workspace_name,
            t!("workspaces.firstName").into_owned(),
            |this, _, cx| this.advance(cx),
            None,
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
                Step::Place => Some(&place),
                Step::Scan | Step::Trust => None,
            };
            match field {
                Some(f) => f.read(cx).focus_handle(cx).focus(window, cx),
                None => self.focus.focus(window, cx),
            }
        }
        let shown = self.leaving.unwrap_or(self.step);
        let content = self.step_view(shown, p, window, cx);
        let key = SharedString::from(format!("onb-stage-{}", self.visits));
        // Below the band: the progress marks and the mark sit in it, never over a step's own title.
        let stage = div()
            .absolute()
            .top(px(tokens::BAND_H))
            .left_0()
            .right_0()
            .bottom_0()
            .child(content);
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
            .bg(p.bg_canvas)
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
            .child(self.band(p, window, cx))
            .into_any_element()
    }

    /// Keys on the steps without a field: Enter goes on; on Trust, ←/→ move the level.
    fn key(&mut self, e: &KeyDownEvent, cx: &mut Context<Self>) {
        if !matches!(self.step, Step::Scan | Step::Trust) {
            return;
        }
        let at = Trust::ALL.iter().position(|l| *l == self.level).unwrap_or(1);
        match e.keystroke.key.as_str() {
            "enter" => self.advance(cx),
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

/// The agent's face on Ask's card (twice the largest face) and over Trust's question (the largest).
fn face_ask() -> Pixels {
    px(crate::ui::face::FACE_XL * 2.)
}

fn face_trust() -> Pixels {
    px(crate::ui::face::FACE_XL)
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

    fn step_view(&mut self, step: Step, p: &Palette, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        match step {
            Step::Hello => self.hello(p, cx),
            Step::Scan => self.scan(p, window, cx),
            Step::Ask => self.ask(p, cx),
            Step::Trust => self.trust(p, cx),
            Step::Place => self.place(p, cx),
        }
    }

    /// The anchor the travelling face aims for on `step`: an empty slot of `side` px, measured as laid out.
    fn slot(&self, step: Step, side: Pixels) -> Div {
        let anchors = self.traveller.anchors.clone();
        div().flex_none().size(side).child(
            canvas(
                move |b, _, _| {
                    anchors.borrow_mut().insert(step, b);
                },
                |_, _, _, _| {},
            )
            .size_full(),
        )
    }

    /// Hello: the mark draws itself; who are you; or an invite to a team.
    fn hello(&mut self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let person = self.person.clone().expect("made on the first draw");
        let invite = self.invite.clone().expect("made on the first draw");
        let go = Button::icon_only("hello-next", IconName::ArrowRight, t!("firstRun.continue").into_owned())
            .variant(Variant::Primary)
            .round()
            .on_click(cx.listener(|this, _, _, cx| this.advance(cx)));
        div()
            .size_full()
            .flex()
            .flex_col()
            .items_center()
            .justify_center()
            .gap(px(space::X7))
            .child(div().flex_none().size(px(space::X12 * 2.)).child(self.mark.clone()))
            .child(
                self.cascade(
                    div()
                        .type_step(TypeScale::Display)
                        .child(t!("firstRun.helloTitle").into_owned()),
                    "hello-title",
                    1,
                ),
            )
            .child(
                self.cascade(
                    div()
                        .type_step(TypeScale::Lead)
                        .font_weight(FontWeight::NORMAL)
                        .text_color(p.text_secondary)
                        .child(t!("firstRun.helloLede").into_owned()),
                    "hello-lede",
                    3,
                ),
            )
            .child(self.cascade(
                big_field(Input::new(&person).appearance(false), Some(go.into_any_element()), p),
                "hello-field",
                5,
            ))
            .child(
                self.cascade(
                    div().child(
                        Button::new("hello-invite", t!("firstRun.haveInvite").into_owned())
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.invite_open = !this.invite_open;
                                cx.notify();
                            })),
                    ),
                    "hello-invite",
                    7,
                ),
            )
            .when(self.invite_open, |d| {
                d.child(motion::enter(
                    div()
                        .w(px(layout::INSPECTOR_W))
                        .child(crate::ui::field::frame(Input::new(&invite).appearance(false), p)),
                    "hello-invite-field",
                    motion::ENTER_MS,
                    RISE,
                ))
            })
            .into_any_element()
    }

    /// Scan: what this computer has, each thing as soon as it is known, one after another; then on.
    fn scan(&mut self, p: &Palette, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let name = self.name(cx);
        let title = if name.is_empty() {
            t!("firstRun.scanTitleAnon").into_owned()
        } else {
            t!("firstRun.scanTitle", name = name).into_owned()
        };
        let (claude, codex, loaded) = {
            let store = self.store.read(cx);
            let account = |provider: &str| {
                store
                    .accounts
                    .iter()
                    .find(|a| a.provider == provider && a.is_default)
                    .cloned()
            };
            (account("claude"), account("codex"), store.loaded)
        };
        let rows = vec![
            self.subscription("claude", "claude", claude, loaded, p, cx),
            self.subscription("codex", "codex", codex, loaded, p, cx),
            self.antigravity(p, cx),
            self.local(loaded, p, cx),
        ];
        let count = rows.len() as u64;
        let known = loaded && self.cli_read;
        let elapsed = cx
            .background_executor()
            .now()
            .saturating_duration_since(self.scan_at)
            .as_millis() as u64;
        let visits = self.visits;
        let list = div()
            .w(px(layout::INSPECTOR_W))
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .children(rows.into_iter().enumerate().map(|(i, r)| {
                motion::enter_after(
                    div().child(r),
                    SharedString::from(format!("onb-scan-row-{visits}-{i}")),
                    (SCAN_EACH_MS * i as u64).saturating_sub(elapsed),
                    motion::RISE_MS,
                    8.,
                )
            }));
        // The closing words and Continue rise in together, once the last row has come in and settled.
        let close_after = (SCAN_EACH_MS * (count - 1) + motion::RISE_MS).saturating_sub(elapsed);
        let close = known.then(|| {
            let ready = self.ready(cx);
            motion::enter_after(
                div()
                    .flex()
                    .flex_col()
                    .items_center()
                    .gap(px(space::X3))
                    .child(
                        div()
                            .text_color(p.text_secondary)
                            .child(t!("firstRun.scanPaid").into_owned()),
                    )
                    .child(
                        Button::new("scan-continue", t!("firstRun.continue").into_owned())
                            .trailing(IconName::ArrowRight)
                            .variant(Variant::Primary)
                            .size(Size::Lg)
                            .disabled(!ready)
                            .on_click(cx.listener(|this, _, _, cx| this.advance(cx))),
                    )
                    .child(
                        Button::new("scan-no-sub", t!("firstRun.noSubscription").into_owned())
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.no_sub = !this.no_sub;
                                cx.notify();
                            })),
                    )
                    .when(self.no_sub, |d| {
                        d.child(motion::enter(
                            div()
                                .flex()
                                .gap(px(space::X2))
                                .child(
                                    Button::new("scan-api-key", t!("firstRun.useKey").into_owned())
                                        .size(Size::Sm)
                                        .on_click(cx.listener(|this, _, _, cx| this.settings(None, cx))),
                                )
                                .child(
                                    Button::new("scan-local", t!("firstRun.useLocal").into_owned())
                                        .size(Size::Sm)
                                        .on_click(cx.listener(|this, _, _, cx| this.settings(Some("ollama"), cx))),
                                ),
                            "scan-no-sub-ways",
                            motion::ENTER_MS,
                            RISE,
                        ))
                    }),
                SharedString::from(format!("onb-scan-close-{visits}")),
                close_after,
                motion::RISE_MS,
                RISE,
            )
        });
        let _ = window;
        div()
            .size_full()
            .flex()
            .flex_col()
            .items_center()
            .justify_center()
            .gap(px(space::X6))
            .child(self.cascade(
                div().type_step(TypeScale::Display).text_center().child(title),
                "scan-title",
                0,
            ))
            .child(list)
            .when_some(self.error.clone(), |d, e| {
                d.child(div().type_size(TypeScale::Body).text_color(p.danger).child(e))
            })
            .children(close)
            .into_any_element()
    }

    /// Ask: the question on the left, the agent the words make on the right, assembling as they are typed.
    fn ask(&mut self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let wish = self.wish.clone().expect("made on the first draw");
        let name = self.name(cx);
        let title = if name.is_empty() {
            t!("firstRun.askTitleAnon").into_owned()
        } else {
            t!("firstRun.askTitle", name = name).into_owned()
        };
        let typed = wish.read(cx).value().to_string();
        let pills = SUGGESTIONS.map(|key| {
            let label = t!(format!("firstRun.suggestions.{key}")).into_owned();
            let on = typed == label;
            let text = label.clone();
            Button::new(SharedString::from(format!("ask-pill-{key}")), label)
                .variant(if on { Variant::Chosen } else { Variant::Secondary })
                .size(Size::Sm)
                .round()
                .on_click(cx.listener(move |this, _, window, cx| {
                    if let Some(input) = this.wish.clone() {
                        input.update(cx, |i, cx| i.set_value(text.clone(), window, cx));
                    }
                    this.wish_changed(cx);
                }))
        });
        let left = div()
            .flex_1()
            .max_w(px(layout::INSPECTOR_W))
            .flex()
            .flex_col()
            .gap(px(space::X5))
            .child(self.cascade(div().type_step(TypeScale::Display).child(title), "ask-title", 0))
            .child(self.cascade(big_field(Input::new(&wish).appearance(false), None, p), "ask-field", 1))
            .child(self.cascade(
                div().flex().flex_wrap().gap(px(space::X2)).children(pills),
                "ask-pills",
                2,
            ))
            // The same continue as the other steps: Enter goes on too, but the step shows its move.
            .child(
                Button::new("ask-continue", t!("firstRun.continue").into_owned())
                    .trailing(IconName::ArrowRight)
                    .variant(Variant::Primary)
                    .size(Size::Lg)
                    .disabled(self.template.is_none())
                    .on_click(cx.listener(|this, _, _, cx| this.advance(cx))),
            );
        div()
            .size_full()
            .flex()
            .items_center()
            .justify_center()
            .gap(px(space::X14))
            .px(px(space::X10 * 2.))
            .child(left)
            .child(self.cascade(self.card(p), "ask-card", 2))
            .into_any_element()
    }

    /// The first agent, assembling: its face's slot (the travelling face sits on it), name, role and what it does. A
    /// new template's content swaps in: the old fades out, the new cascades in.
    fn card(&self, p: &Palette) -> Div {
        let frame = div()
            .flex_none()
            .w(px(layout::LIST_W))
            .min_h(px(layout::INSPECTOR_W))
            .rounded(px(theme::tokens::RADIUS_SHEET))
            .border_1();
        let Some(t) = self.template else {
            return frame
                .border_color(p.border)
                .flex()
                .flex_col()
                .items_center()
                .justify_center()
                .p(px(space::X10))
                .text_center()
                .type_size(TypeScale::Body)
                .text_color(p.text_muted)
                .child(t!("firstRun.askEmpty").into_owned());
        };
        let swap = self.swaps;
        let body = |t: Template| {
            let lines = t.does().into_iter().enumerate().map(move |(i, line)| {
                div()
                    .flex()
                    .items_start()
                    .gap(px(space::X2))
                    .text_color(p.text_secondary)
                    .child(icon(IconName::Check, 15.).text_color(p.success).mt(px(space::X0_5)))
                    .child(line)
                    .with_animation(
                        SharedString::from(format!("onb-card-line-{swap}-{i}")),
                        Animation::new(motion::ms(motion::RISE_MS + 350 + CASCADE_MS * i as u64)),
                        move |el, k| fade_after(el, k, 350 + CASCADE_MS * i as u64),
                    )
            });
            div()
                .flex()
                .flex_col()
                .items_center()
                .gap(px(space::X5))
                .w_full()
                .child(
                    div()
                        .text_center()
                        .child(div().type_step(TypeScale::Title).child(t.name))
                        .child(div().text_color(p.text_muted).child(t.role()))
                        .with_animation(
                            SharedString::from(format!("onb-card-name-{swap}")),
                            Animation::new(motion::ms(motion::RISE_MS + 200)),
                            |el, k| fade_after(el, k, 200),
                        ),
                )
                .child(div().w_full().flex().flex_col().gap(px(space::X2)).children(lines))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X1_5))
                        .type_size(TypeScale::Small)
                        .text_color(p.text_dim)
                        // The Builder is Zorel, the built-in agent: it made this one.
                        .child(svg().path(assets::LOGO).size(px(space::X3)).text_color(p.text_muted))
                        .child(t!("firstRun.askBorn", name = t.name).into_owned())
                        .with_animation(
                            SharedString::from(format!("onb-card-born-{swap}")),
                            Animation::new(motion::ms(motion::RISE_MS + 900)),
                            |el, k| fade_after(el, k, 900),
                        ),
                )
        };
        let content = match self.was {
            Some(old) => motion::slide_out(
                body(old),
                SharedString::from(format!("onb-card-out-{swap}")),
                motion::SWAP_OUT_MS,
                px(-space::X2_5),
            ),
            None => body(t).into_any_element(),
        };
        frame
            .border_color(p.border_strong)
            .bg(p.bg_surface)
            .shadow_lg()
            .flex()
            .flex_col()
            .items_center()
            .gap(px(space::X5))
            .px(px(space::X7))
            .py(px(space::X8))
            .child(self.slot(Step::Ask, face_ask()))
            .child(content)
    }

    /// Trust: how much the agent may do without asking, and what that means, rule by rule.
    fn trust(&mut self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let at = Trust::ALL.iter().position(|l| *l == self.level).unwrap_or(1);
        let view = cx.entity().downgrade();
        let labels = Trust::ALL
            .map(|l| {
                let label = t!(format!("firstRun.trust.{}", l.key())).into_owned();
                SharedString::from(if l == Trust::default() {
                    format!("{label} ★")
                } else {
                    label
                })
            })
            .to_vec();
        let choice = Segmented::new(
            "trust-level",
            t!("firstRun.trustName").into_owned(),
            labels,
            at,
            std::rc::Rc::new(move |i, _, cx| {
                let _ = view.update(cx, |this, cx| {
                    this.level = Trust::ALL[i];
                    cx.notify();
                });
            }),
        )
        .large();
        let rules = consequences(self.level).map(|(rule, yes)| {
            let tone = if yes { p.success } else { p.warning };
            let id = ElementId::from(SharedString::from(format!("trust-rule-{rule}")));
            div()
                .flex()
                .items_center()
                .gap(px(space::X2_5))
                .text_color(if yes { p.text } else { p.text_muted })
                .child(
                    div()
                        .id(id)
                        .flex()
                        .flex_none()
                        .items_center()
                        .justify_center()
                        .size(px(space::X5))
                        .rounded_full()
                        .bg(motion::fade(tone, 0.16))
                        .text_color(tone)
                        .type_size(TypeScale::Label)
                        .font_weight(FontWeight::SEMIBOLD)
                        .child(if yes {
                            icon(IconName::Check, 13.).text_color(tone).into_any_element()
                        } else {
                            div().child("?").into_any_element()
                        }),
                )
                .child(t!(format!("firstRun.rules.{rule}")).into_owned())
        });
        div()
            .size_full()
            .flex()
            .flex_col()
            .items_center()
            .justify_center()
            .gap(px(space::X7))
            .child(self.slot(Step::Trust, face_trust()))
            .child(
                self.cascade(
                    div()
                        .type_step(TypeScale::Display)
                        .text_center()
                        .child(t!("firstRun.trustTitle", name = self.agent_name()).into_owned()),
                    "trust-title",
                    0,
                ),
            )
            .child(self.cascade(div().w(px(layout::MENU_W * 2.)).child(choice), "trust-choice", 1))
            .child(self.cascade(
                {
                    let [a, b, c, d, e, f] = rules;
                    let column = || div().flex_1().flex().flex_col().gap(px(space::X2_5));
                    div()
                        .w(px(layout::MENU_W * 2.))
                        .flex()
                        .gap(px(space::X6))
                        .child(column().child(a).child(b).child(c))
                        .child(column().child(d).child(e).child(f))
                },
                "trust-rules",
                2,
            ))
            .child(
                self.cascade(
                    div().child(
                        Button::new("trust-ok", t!("firstRun.trustOk").into_owned())
                            .trailing(IconName::ArrowRight)
                            .variant(Variant::Primary)
                            .size(Size::Lg)
                            .on_click(cx.listener(|this, _, _, cx| this.advance(cx))),
                    ),
                    "trust-ok",
                    3,
                ),
            )
            .into_any_element()
    }

    /// Place: the agent's face circles its orbit; the workspace's name; in.
    fn place(&mut self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let name = self.workspace_name.clone().expect("made on the first draw");
        let label = div()
            .flex_none()
            .type_size(TypeScale::Small)
            .text_color(p.text_muted)
            .child(t!("workspaces.firstNameShort").into_owned());
        div()
            .size_full()
            .flex()
            .flex_col()
            .items_center()
            .justify_end()
            .pb(px(space::X12 * 2.))
            .gap(px(space::X4))
            .child(
                self.cascade(
                    div()
                        .type_step(TypeScale::Display)
                        .child(t!("firstRun.placeTitle").into_owned()),
                    "place-title",
                    0,
                ),
            )
            .child(
                self.cascade(
                    div()
                        .text_color(p.text_secondary)
                        .child(t!("workspaces.firstPlaceLede", name = self.agent_name()).into_owned()),
                    "place-lede",
                    1,
                ),
            )
            .child(
                self.cascade(
                    div().w(px(layout::INSPECTOR_W)).child(crate::ui::field::frame(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X2_5))
                            .child(label)
                            .child(div().flex_1().min_w_0().child(Input::new(&name).appearance(false))),
                        p,
                    )),
                    "place-field",
                    2,
                ),
            )
            .when_some(self.error.clone(), |d, e| {
                d.child(div().type_size(TypeScale::Body).text_color(p.danger).child(e))
            })
            .child(
                self.cascade(
                    div().child(
                        Button::new("place-enter", t!("firstRun.enter").into_owned())
                            .trailing(IconName::ArrowRight)
                            .variant(Variant::Primary)
                            .size(Size::Lg)
                            .disabled(self.busy)
                            .on_click(cx.listener(|this, _, _, cx| this.advance(cx))),
                    ),
                    "place-enter",
                    3,
                ),
            )
            .into_any_element()
    }

    /// The travelling face: eases toward the step's slot (on Place, its point on the orbit, where it lands and the
    /// Orbit carries it on). Born with a pop on Ask; its hue eases when the agent changes.
    fn traveller(&mut self, p: &Palette, window: &mut Window, cx: &mut Context<Self>) -> Option<AnyElement> {
        let t = self.template?;
        let still = cx.reduce_motion();
        let now = cx.background_executor().now();
        let root = self.traveller.root.get();
        let target = match self.step {
            _ if self.leaving.is_some() || self.settling.is_some() => None,
            Step::Ask | Step::Trust => {
                let side = if self.step == Step::Ask {
                    face_ask()
                } else {
                    face_trust()
                };
                self.traveller.anchors.borrow().get(&self.step).map(|b| {
                    let c = b.center();
                    (c.x, c.y, side)
                })
            }
            Step::Place => root.map(|r| {
                let orbit = self.orbit.read(cx);
                let ((x, y), radius) = orbit.guest_at(f32::from(r.size.width), f32::from(r.size.height), now, still);
                // The orbit's own geometry (box pixels), not a size written here.
                (
                    r.origin.x + Pixels::from(x),
                    r.origin.y + Pixels::from(y),
                    Pixels::from(2. * radius),
                )
            }),
            _ => {
                self.traveller.at = None;
                return None;
            }
        };
        let hue = crate::ui::face::hue(p, t.tone);
        if self.traveller.landed {
            return None;
        }
        let tr = &mut self.traveller;
        match (tr.at, target) {
            (None, None) => {
                window.request_animation_frame();
                return None;
            }
            (None, Some(to)) => {
                tr.at = Some(to);
                tr.born = (self.step == Step::Ask && !still).then_some(now);
            }
            (Some(at), Some(to)) => {
                let dt = tr
                    .last
                    .map_or(0., |l| now.saturating_duration_since(l).as_secs_f32().min(0.1));
                // A critically damped follow: about a third of the gap closes per `TRAVEL_MS / 3`.
                let k = if still {
                    1.
                } else {
                    1. - (-dt / (motion::ms(motion::TRAVEL_MS).as_secs_f32() / 3.)).exp()
                };
                tr.at = Some((
                    at.0 + (to.0 - at.0) * k,
                    at.1 + (to.1 - at.1) * k,
                    at.2 + (to.2 - at.2) * k,
                ));
            }
            (Some(_), None) => {}
        }
        tr.last = Some(now);
        let (x, y, side) = tr.at?;
        let gap = target.map_or(0., |to| {
            f32::from((to.0 - x).abs() + (to.1 - y).abs() + (to.2 - side).abs())
        });
        // On Place, once it has arrived, the Orbit draws it from here on (no frame of ours while it circles). The orbit
        // moves, so the follow trails it by a pixel or two: that is close enough to hand over.
        if self.step == Step::Place && target.is_some() && gap < LANDED_PX {
            tr.landed = true;
            let landed = motion::color_over(&ElementId::from("onb-face"), "hue", hue, motion::TRAVEL_MS, window, cx);
            self.orbit.update(cx, |o, cx| o.guest(Some(landed), cx));
            return None;
        }
        let pop = tr.born.map_or(1., |b| {
            let s = now.saturating_duration_since(b).as_secs_f32() / motion::ms(motion::RISE_MS).as_secs_f32();
            crate::ui::mark::pop(s.min(1.)).max(0.)
        });
        if gap > 0.5 || target.is_none() || pop < 1. {
            window.request_animation_frame();
        }
        let side = side * pop;
        let origin = root.map_or(Point::default(), |r| r.origin);
        let color = motion::color_over(&ElementId::from("onb-face"), "hue", hue, motion::TRAVEL_MS, window, cx);
        Some(
            div()
                .absolute()
                .left(x - origin.x - side / 2.)
                .top(y - origin.y - side / 2.)
                .child(
                    AgentFace::new("onb-face", t.tone)
                        .size(f32::from(side))
                        .solid(color, p.bg_canvas),
                )
                .into_any_element(),
        )
    }

    /// Over the steps: the small mark and name, where you are (a pill per step, the current one long), Back.
    fn band(&self, p: &Palette, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let at = self.step.index();
        let pills = STEPS.iter().enumerate().map(|(i, _)| {
            let id = ElementId::from(SharedString::from(format!("onb-pill-{i}")));
            let width = gpui_kit::base::spring(
                SharedString::from(format!("onb-pill-w-{i}")),
                if i == at { px(space::X7) } else { px(space::X3) },
                motion::settle(motion::SLIDE_MS),
                window,
                cx,
            );
            let tone = match i.cmp(&at) {
                std::cmp::Ordering::Less => motion::fade(p.accent, 0.45),
                std::cmp::Ordering::Equal => p.accent,
                std::cmp::Ordering::Greater => p.border_strong,
            };
            let color = motion::color(&id, "bg", tone, window, cx);
            div().id(id).h(px(space::X1)).w(width).rounded_full().bg(color)
        });
        let band = div()
            .absolute()
            .top_0()
            .left_0()
            .right_0()
            .h(px(tokens::BAND_H))
            .px(px(space::X7))
            .flex()
            .items_center()
            .child(
                div()
                    .flex_1()
                    .flex()
                    .items_center()
                    .gap(px(space::X2_5))
                    .child(svg().path(assets::LOGO).size(px(space::X5)).text_color(p.text))
                    .child(
                        div()
                            .font_weight(FontWeight::SEMIBOLD)
                            .child(t!("firstRun.brand").into_owned()),
                    ),
            )
            .child(
                div()
                    .id("onb-progress")
                    .role(Role::ProgressIndicator)
                    .aria_label(SharedString::from(
                        t!("firstRun.progress", n = at + 1, total = STEPS.len()).into_owned(),
                    ))
                    .flex()
                    .items_center()
                    .gap(px(space::X1_5))
                    .children(pills),
            )
            .child(
                div()
                    .flex_1()
                    .flex()
                    .justify_end()
                    .items_center()
                    .gap(px(space::X2))
                    .when(at > 0, |d| {
                        d.child(
                            Button::new("onboarding-back", t!("firstRun.back").into_owned())
                                .icon(IconName::ChevronLeft)
                                .variant(Variant::Ghost)
                                .size(Size::Sm)
                                .disabled(self.busy)
                                .on_click(cx.listener(|this, _, _, cx| this.back(cx))),
                        )
                    })
                    .child(
                        Button::new("onboarding-skip", t!("firstRun.skip").into_owned())
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .disabled(self.busy)
                            .on_click(cx.listener(|this, _, _, cx| this.skip(cx))),
                    ),
            );
        // On the way into Home, the band goes with the stage.
        match &self.settling {
            Some(_) => band
                .with_animation(
                    "onb-band-out",
                    Animation::new(motion::ms(motion::STEP_OUT_MS)),
                    |el, k| el.opacity(1. - k),
                )
                .into_any_element(),
            None => band.into_any_element(),
        }
    }

    /// Claude or ChatGPT: found and signed in, or installed and signed out (Sign in), or missing (Install).
    fn subscription(
        &mut self,
        provider: &'static str,
        cli: &'static str,
        account: Option<crate::net::types::ProviderAccount>,
        loaded: bool,
        p: &Palette,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let installing = self.installing.contains(cli);
        let state = match &account {
            None if loaded => "missing",
            None => "reading",
            Some(a) if a.logged_in => "ready",
            Some(a) if a.logging_in => "signingIn",
            Some(a) if a.installed => "signedOut",
            Some(_) => "missing",
        };
        let status = match (installing, state) {
            (true, _) => t!("firstRun.installing").into_owned(),
            (_, "ready") => account
                .as_ref()
                .and_then(|a| a.identity.clone())
                .unwrap_or_else(|| t!("accounts.signedIn").into_owned()),
            (_, s) => t!(format!("firstRun.engineState.{s}")).into_owned(),
        };
        let engine = t!(format!("firstRun.engines.{provider}")).into_owned();
        let install_name = engine.clone();
        let action: AnyElement = match state {
            "ready" => done_check(provider, p),
            "missing" => Button::new(
                SharedString::from(format!("install-{cli}")),
                t!("providers.install").into_owned(),
            )
            .icon(IconName::ArrowUp)
            .variant(Variant::Secondary)
            .size(Size::Sm)
            .disabled(installing || account.is_none())
            .on_click(cx.listener(move |this, _, _, cx| this.install(cli, install_name.clone(), cx)))
            .into_any_element(),
            "signedOut" | "signingIn" => {
                let id = account.as_ref().map(|a| a.id.clone()).unwrap_or_default();
                let sign_in = Button::new(
                    SharedString::from(format!("signin-{provider}")),
                    t!("accounts.signIn").into_owned(),
                )
                .variant(Variant::Secondary)
                .size(Size::Sm)
                .disabled(state == "signingIn")
                .on_click(cx.listener(move |this, _, _, cx| this.sign_in(provider, id.clone(), cx)))
                .into_any_element();
                // While the sign-in waits, its page can be opened again.
                match self.links.get(provider) {
                    Some(url) if state == "signingIn" => {
                        let url = url.clone();
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X2))
                            .child(
                                Button::new(
                                    SharedString::from(format!("signin-link-{provider}")),
                                    t!("accounts.openLogin").into_owned(),
                                )
                                .variant(Variant::Secondary)
                                .size(Size::Sm)
                                .on_click(cx.listener(move |_, _, _, cx| cx.open_url(&url))),
                            )
                            .child(sign_in)
                            .into_any_element()
                    }
                    _ => sign_in,
                }
            }
            _ => Loader::new(SharedString::from(format!("engine-{provider}-reading"))).into_any_element(),
        };
        engine_line(provider, engine, status, state == "ready", action, p)
    }

    /// Gemini (Antigravity): no sign-in command; it asks for the Google account the first time `agy` runs.
    fn antigravity(&mut self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let ready = self
            .store
            .read(cx)
            .models
            .iter()
            .any(|m| m.provider == "antigravity" && m.available);
        let cli = self.cli.as_ref().and_then(|v| {
            v.as_array()
                .and_then(|l| l.iter().find(|c| c["id"] == "antigravity").cloned())
        });
        let installing = self.installing.contains("antigravity");
        let state = match (&cli, ready) {
            (_, true) => "ready",
            (None, _) if !self.cli_read => "reading",
            (Some(c), _) if c["version"].is_string() => "terminal",
            _ => "missing",
        };
        let status = if installing {
            t!("firstRun.installing")
        } else {
            t!(format!("firstRun.engineState.{state}"))
        }
        .into_owned();
        let engine = t!("firstRun.engines.antigravity").into_owned();
        let install_name = engine.clone();
        let action: AnyElement = match state {
            "ready" => done_check("antigravity", p),
            "missing" => Button::new("install-antigravity", t!("providers.install").into_owned())
                .icon(IconName::ArrowUp)
                .variant(Variant::Secondary)
                .size(Size::Sm)
                .disabled(installing)
                .on_click(cx.listener(move |this, _, _, cx| this.install("antigravity", install_name.clone(), cx)))
                .into_any_element(),
            "terminal" => {
                let copy_label = if self.copied {
                    t!("firstRun.copied")
                } else {
                    t!("firstRun.copy")
                }
                .into_owned();
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .child(
                        Button::new("agy-copy", copy_label)
                            .icon(if self.copied { IconName::Check } else { IconName::Copy })
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .on_click(cx.listener(|this, _, _, cx| this.copy_agy(cx))),
                    )
                    .child(
                        Button::new("agy-again", t!("firstRun.checkAgain").into_owned())
                            .icon(IconName::RefreshCw)
                            .variant(Variant::Secondary)
                            .size(Size::Sm)
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.read_cli(cx);
                                this.store.update(cx, |s, cx| s.load(cx));
                            })),
                    )
                    .into_any_element()
            }
            _ => Loader::new("engine-antigravity-reading").into_any_element(),
        };
        engine_line("antigravity", engine, status, state == "ready", action, p)
    }

    /// Local models (Ollama, LM Studio): running on this computer, as the engine's model list says.
    fn local(&mut self, loaded: bool, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let mut found: Vec<String> = Vec::new();
        for m in self.store.read(cx).models.iter() {
            if ["ollama", "lmstudio"].contains(&m.provider.as_str()) && m.available {
                let label = zorel_model::labels::provider_label(&m.provider);
                if !found.contains(&label) {
                    found.push(label);
                }
            }
        }
        let (status, action) = match (loaded, found.is_empty()) {
            (false, _) => (
                t!("firstRun.engineState.reading").into_owned(),
                Loader::new("engine-local-reading").into_any_element(),
            ),
            (true, true) => (t!("firstRun.localNone").into_owned(), div().into_any_element()),
            (true, false) => (
                t!("firstRun.localFound", names = found.join(", ")).into_owned(),
                done_check("local", p),
            ),
        };
        engine_line(
            "ollama",
            t!("firstRun.localModels").into_owned(),
            status,
            loaded && !found.is_empty(),
            action,
            p,
        )
    }
}

/// `el` fading and rising in after `delay` ms of an animation `delay + RISE_MS` long (`k` its progress).
fn fade_after<E: Styled>(el: E, k: f32, delay: u64) -> E {
    let total = (delay + motion::RISE_MS) as f32;
    let t = ((k * total - delay as f32) / motion::RISE_MS as f32).clamp(0., 1.);
    let t = motion::ease_out_cubic(t);
    el.opacity(t).relative().top(px(space::X2_5) * (1. - t))
}

/// A big field standing alone (Hello's name, Ask's words): the field's frame at the large control height, with an
/// optional round button inside its end.
fn big_field(input: impl IntoElement, end: Option<AnyElement>, p: &Palette) -> Div {
    div()
        .w(px(layout::INSPECTOR_W))
        .flex()
        .items_center()
        .gap(px(space::X2_5))
        .h(px(tokens::CONTROL_H_LG))
        .pl(px(space::X4))
        .pr(px(space::X2))
        .rounded(px(tokens::RADIUS_CARD))
        .border_1()
        .border_color(p.accent_line)
        .bg(p.bg_field)
        .type_size(TypeScale::Lead)
        .child(div().flex_1().min_w_0().child(input))
        .children(end)
}

/// Why an install failed: the engine's reason (its error's `message`), else "Couldn't install {name}.".
fn install_failed(body: Option<Value>, name: &str) -> String {
    body.and_then(|v| v["message"].as_str().map(str::to_string))
        .unwrap_or_else(|| t!("providers.installFailed", name = name).into_owned())
}

/// An AI that is ready: a green disc with a check that pops in when it gets there.
fn done_check(provider: &str, p: &Palette) -> AnyElement {
    const SIZE: f32 = 26.;
    let (bg, fg) = (p.success, p.bg_canvas);
    div()
        .flex()
        .flex_none()
        .items_center()
        .justify_center()
        .size(px(SIZE))
        .child(
            div()
                .flex()
                .items_center()
                .justify_center()
                .rounded_full()
                .bg(bg)
                .size(px(SIZE))
                .child(icon(IconName::Check, 14.).text_color(fg))
                .with_animation(
                    SharedString::from(format!("ready-check-{provider}")),
                    Animation::new(motion::ms(motion::RISE_MS)),
                    |el, t| el.size(px(SIZE * crate::ui::mark::pop(t).max(0.))).opacity(t),
                ),
        )
        .into_any_element()
}

/// One AI on "Connect an AI": its mark, name and where it stands, and the one move that fits.
fn engine_line(
    provider: &str,
    name: String,
    status: String,
    ready: bool,
    action: AnyElement,
    p: &Palette,
) -> AnyElement {
    let mark = assets::provider_mark(provider);
    div()
        .flex()
        .items_center()
        .gap(px(space::X3))
        .min_h(px(64.))
        .px(px(space::X3))
        .py(px(space::X2_5))
        .rounded(px(theme::tokens::RADIUS_CARD - 4.))
        .when(ready, |d| d.bg(p.success_faint))
        .child(brand::tile(mark, &name, assets::provider_tint(mark.unwrap_or("")), 40.))
        .child(
            div()
                .flex()
                .flex_col()
                .flex_1()
                .min_w_0()
                .child(div().font_weight(FontWeight::MEDIUM).child(name))
                .child(
                    div()
                        .truncate()
                        .type_size(TypeScale::Body)
                        .text_color(if ready { p.success } else { p.text_muted })
                        .child(status),
                ),
        )
        .child(action)
        .into_any_element()
}

impl Render for Onboarding {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

/// The first agent is ready: its face, the two ways on, and three things worth knowing.
pub(crate) fn ready(
    store: &Entity<Store>,
    agent: &crate::net::types::Agent,
    root: WeakEntity<crate::app::Root>,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let p = theme::palette(window);
    let tone = store.read(cx).tone(Some(&agent.id));
    let done = |route: Route| {
        let root = root.clone();
        move |_: &ClickEvent, window: &mut Window, cx: &mut App| {
            Prefs::update(cx, |p| p.first_agent_pending = false);
            let _ = root.update(cx, |this, cx| this.navigate(route.clone(), window, cx));
        }
    };
    let handle = agent
        .name
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join("-");
    div()
        .size_full()
        .flex()
        .flex_col()
        .items_center()
        .justify_center()
        .gap(px(space::X8))
        .px(px(space::X6))
        .bg(p.bg_canvas)
        .text_center()
        .child(arrival(tone, p))
        .child(motion::enter_after(
            div()
                .flex()
                .flex_col()
                .items_center()
                .gap(px(space::X2))
                .max_w(px(520.))
                .child(
                    div()
                        .type_step(TypeScale::Display)
                        .child(t!("firstRun.readyTitle", name = agent.name).into_owned()),
                )
                .child(
                    div()
                        .type_step(TypeScale::Lead)
                        .font_weight(FontWeight::NORMAL)
                        .text_color(p.text_secondary)
                        .child(t!("firstRun.readyLede").into_owned()),
                ),
            "ready-words",
            READY_WORDS_MS,
            motion::RISE_MS,
            12.,
        ))
        .child(motion::enter_after(
            div()
                .flex()
                .gap(px(space::X2))
                .child(
                    Button::new("ready-start", t!("firstRun.readyStart").into_owned())
                        .variant(Variant::Primary)
                        .size(Size::Lg)
                        .on_click(done(Route::Home { project_id: None })),
                )
                .child(
                    Button::new("ready-more", t!("firstRun.readyMore").into_owned())
                        .variant(Variant::Ghost)
                        .size(Size::Lg)
                        .on_click(done(Route::Builder { project_id: None })),
                ),
            "ready-actions",
            READY_WORDS_MS + 160,
            motion::RISE_MS,
            12.,
        ))
        .child(motion::enter_after(
            div()
                .flex()
                .flex_wrap()
                .justify_center()
                .gap_x(px(space::X8))
                .gap_y(px(space::X2))
                .pt(px(space::X6))
                .border_t_1()
                .border_color(p.border)
                .type_size(TypeScale::Body)
                .text_color(p.text_secondary)
                .child(t!("firstRun.readyTipMention", handle = handle).into_owned())
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X2))
                        .child(icon(IconName::Inbox, 15.).text_color(p.text_muted))
                        .child(t!("firstRun.readyTipApprovals").into_owned()),
                )
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X2))
                        .child(
                            div()
                                .px(px(space::X1_5))
                                .rounded(px(crate::theme::tokens::RADIUS_TAG))
                                .border_1()
                                .border_color(p.border_strong)
                                .type_size(TypeScale::Small)
                                .text_color(p.text_muted)
                                .child("⌘K"),
                        )
                        .child(t!("firstRun.readyTipSearch").into_owned()),
                ),
            "ready-tips",
            READY_WORDS_MS + 360,
            motion::RISE_MS,
            8.,
        ))
        .into_any_element()
}

/// When the ready screen's words rise in: as the face settles on its orbit.
const READY_WORDS_MS: u64 = 650;
/// The arrival's stage, the face on it, and how long a ripple takes to fade out.
const STAGE: f32 = 200.;
const ARRIVING: f32 = 80.;
const RIPPLE_MS: u64 = 2400;

/// The new agent arrives (Onb4): its face drops onto an orbit and lands with a little bounce, a dot settles on the
/// orbit's top, and the orbit answers with two ripples in the agent's hue, over and over, quietly.
fn arrival(tone: usize, p: &Palette) -> AnyElement {
    let hue = crate::ui::face::hue(p, tone);
    let ripple = |key: &'static str, phase: f32| {
        div()
            .absolute()
            .rounded_full()
            .border_1()
            .border_color(hue)
            .with_animation(key, Animation::new(motion::ms(RIPPLE_MS)).repeat(), move |el, t| {
                let t = (t + phase).fract();
                let k = crate::ui::motion::ease_out_cubic(t);
                let side = ARRIVING + (STAGE * 1.36 - ARRIVING) * k;
                el.size(px(side))
                    .left(px((STAGE - side) / 2.))
                    .top(px((STAGE - side) / 2.))
                    .opacity(0.7 * (1. - t))
            })
    };
    let start = (STAGE - ARRIVING) / 2.;
    div()
        .relative()
        .flex_none()
        .size(px(STAGE))
        .child(ripple("ready-ripple-a", 0.))
        .child(ripple("ready-ripple-b", 0.5))
        .child(
            div()
                .absolute()
                .inset_0()
                .rounded_full()
                .border_1()
                .border_color(p.border_strong),
        )
        .child(
            div()
                .absolute()
                .left(px(start))
                .top(px(start))
                .child(AgentFace::new("ready-face", tone).size(ARRIVING))
                .with_animation("ready-land", Animation::new(motion::ms(900)), move |el, t| {
                    el.top(px(start - 120. * (1. - crate::ui::mark::pop(t))))
                        .opacity((t * 3.).min(1.))
                }),
        )
        .child(
            div()
                .absolute()
                .left(px(STAGE / 2. - 8.))
                .top(px(-8.))
                .size(px(16.))
                .rounded_full()
                .bg(p.text)
                .border_4()
                .border_color(p.bg_canvas)
                .with_animation(
                    "ready-dot",
                    Animation::new(motion::ms(900)).with_easing(|t| ((t - 0.55) / 0.45).clamp(0., 1.)),
                    |el, t| el.opacity(t),
                ),
        )
        .into_any_element()
}

#[cfg(test)]
mod tests {
    use gpui_kit::{
        AppContext as _, Bounds, Entity, TestAppContext, VisualTestContext, Window, WindowBounds, WindowHandle,
        WindowOptions, base::Root, px, size, test::TestWindowExt,
    };
    use rust_i18n::t;
    use serde_json::json;

    use std::{cell::RefCell, rc::Rc};

    use super::{Onboarding, OnboardingEvent, Step, install_failed};
    use crate::{
        route::Route,
        screens::{agents::testing, settings::Section},
        shell::servers::Servers,
        state::{prefs::Prefs, store::Store},
        ui::layout,
    };
    use zorel_model::onboarding::{TEMPLATES, Trust};

    /// The globals the views read; saves go to a temp folder.
    fn globals(cx: &mut TestAppContext) {
        crate::screens::settings::harness::isolate_config();
        cx.update(|cx| {
            gpui_kit::init(cx);
            cx.set_global(Prefs::default());
            cx.set_global(Servers::default());
            crate::theme::install(cx);
        });
    }

    struct Open {
        window: WindowHandle<Root>,
        view: Entity<Onboarding>,
        store: Entity<Store>,
    }

    /// A window with the first run over `store`.
    fn open_with(cx: &mut TestAppContext, store: Entity<Store>) -> Open {
        globals(cx);
        let for_view = store.clone();
        let (window, view) = cx.update(|cx| {
            let options = WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(Bounds {
                    origin: Default::default(),
                    size: size(px(layout::PANEL_W), px(layout::PANEL_W)),
                })),
                ..Default::default()
            };
            gpui_kit::open_window(options, cx, move |_, cx| cx.new(|cx| Onboarding::new(for_view, cx)))
                .expect("the first run's window opens")
        });
        Open {
            window: window.downcast::<Root>().expect("the window's root"),
            view,
            store,
        }
    }

    /// A store that can run an agent (Claude signed in), its lists read; no engine answers.
    fn ready_store(cx: &mut TestAppContext) -> Entity<Store> {
        testing::store(cx, ready)
    }

    fn ready(s: &mut crate::state::store::StoreData) {
        s.loaded = true;
        s.models = serde_json::from_value(json!([{
            "id": "claude-cli/sonnet", "provider": "claude-cli", "kind": "subscription", "available": true,
            "hint": "", "name": null, "note": null
        }]))
        .expect("a model");
    }

    /// Draws one frame and reads it: the motion of a new step finishes first.
    fn frame<T>(cx: &mut TestAppContext, window: WindowHandle<Root>, read: impl FnOnce(&mut Window) -> T) -> T {
        cx.executor().advance_clock(std::time::Duration::from_secs(1));
        cx.run_until_parked();
        cx.update_window(window.into(), move |_, window, cx| {
            window.render_frame(cx);
            read(window)
        })
        .expect("the test window is open")
    }

    fn shows(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) -> bool {
        let id = id.to_string();
        frame(cx, window, move |window| window.try_find(id).is_some())
    }

    fn step(cx: &mut TestAppContext, open: &Open) -> Step {
        frame(cx, open.window, |_| ());
        open.view.read_with(cx, |v, _| v.step)
    }

    fn press(cx: &mut TestAppContext, open: &Open, keys: &str) {
        VisualTestContext::from_window(open.window.into(), cx).simulate_keystrokes(keys);
        frame(cx, open.window, |_| ());
    }

    fn type_in(
        cx: &mut TestAppContext,
        open: &Open,
        field: fn(&Onboarding) -> Option<Entity<gpui_kit::component::input::InputState>>,
        text: &str,
    ) {
        let input = open.view.read_with(cx, |v, _| field(v)).expect("the field is drawn");
        let text = text.to_string();
        cx.update_window(open.window.into(), |_, window, cx| {
            input.update(cx, |i, cx| i.set_value(text, window, cx))
        })
        .expect("the test window is open");
    }

    /// Enter goes on from every step (a field's Enter, or the step's own on Scan and Trust), Ask waits for words that
    /// make an agent, ←/→ move the trust level, and Back walks back.
    #[gpui_kit::test]
    async fn enter_walks_the_steps_and_back_returns(cx: &mut TestAppContext) {
        let store = ready_store(cx);
        let open = open_with(cx, store);
        assert_eq!(step(cx, &open), Step::Hello);
        type_in(cx, &open, |v| v.person.clone(), "Ana");
        press(cx, &open, "enter");
        assert_eq!(step(cx, &open), Step::Scan, "the name's Enter goes on");

        open.view.update(cx, |v, cx| {
            v.cli_read = true;
            cx.notify();
        });
        assert!(shows(cx, open.window, "scan-continue"), "everything known: Continue");
        press(cx, &open, "enter");
        assert_eq!(step(cx, &open), Step::Ask);

        press(cx, &open, "enter");
        assert_eq!(step(cx, &open), Step::Ask, "no words, no agent: Enter waits");
        type_in(cx, &open, |v| v.wish.clone(), "responder meus clientes");
        open.view.update(cx, |v, cx| v.wish_changed(cx));
        assert_eq!(open.view.read_with(cx, |v, _| v.template.map(|t| t.name)), Some("Duda"));
        press(cx, &open, "enter");
        assert_eq!(step(cx, &open), Step::Trust);

        assert_eq!(open.view.read_with(cx, |v, _| v.level), Trust::Workspace);
        press(cx, &open, "left");
        assert_eq!(open.view.read_with(cx, |v, _| v.level), Trust::Ask);
        press(cx, &open, "enter");
        assert_eq!(step(cx, &open), Step::Place);

        cx.update_window(open.window.into(), |_, window, cx| window.click("onboarding-back", cx))
            .expect("the test window is open");
        assert_eq!(step(cx, &open), Step::Trust, "Back walks back");
        assert_eq!(open.view.read_with(cx, |v, _| v.dir), -1.);
    }

    /// Finishing makes the agent from the template with the chosen access, names the person and the first workspace,
    /// and hands Home the new agent.
    #[gpui_kit::test]
    async fn finishing_creates_the_agent_and_names_the_workspace(cx: &mut TestAppContext) {
        use crate::shell::workspaces::{FIRST, Workspace, Workspaces};
        let (url, sent) = testing::recording_engine_with(|s| {
            (s.method == "POST" && s.path == "/api/agents").then(|| {
                json!({
                    "id": "a1", "projectId": null, "name": "Duda", "title": "", "description": "", "instructions": "",
                    "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "full",
                    "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
                    "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
                })
                .to_string()
            })
        });
        let store = testing::store_at(cx, &url, ready);
        let open = open_with(cx, store);
        cx.update(|cx| {
            cx.set_global(Workspaces::of(zorel_model::workspaces::Workspaces {
                workspaces: vec![Workspace {
                    id: FIRST.into(),
                    name: "Pessoal".into(),
                    color: 0,
                    home: std::env::temp_dir().join("zorel-onboarding-ws"),
                    created_at: 1.,
                }],
            }))
        });
        let finished: Rc<RefCell<Vec<String>>> = Default::default();
        let sink = finished.clone();
        cx.update(|cx| {
            cx.subscribe(&open.view, move |_, event: &OnboardingEvent, _| {
                if let OnboardingEvent::Finished(id) = event {
                    sink.borrow_mut().push(id.clone())
                }
            })
            .detach();
        });
        type_in(cx, &open, |v| v.person.clone(), "Ana");
        open.view.update(cx, |v, cx| {
            v.template = Some(TEMPLATES[0]);
            v.level = Trust::Full;
            v.step = Step::Place;
            cx.notify();
        });
        frame(cx, open.window, |_| ());
        type_in(cx, &open, |v| v.workspace_name.clone(), "  Casa ");
        open.view.update(cx, |v, cx| v.advance(cx));
        for _ in 0..400 {
            frame(cx, open.window, |_| ());
            if !finished.borrow().is_empty() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        assert_eq!(finished.borrow().as_slice(), ["a1"], "Home gets the new agent");
        let body = sent
            .lock()
            .expect("the request log")
            .iter()
            .find(|s| s.method == "POST" && s.path == "/api/agents")
            .map(|s| s.body.clone())
            .expect("the agent was sent");
        assert_eq!(body["name"], "Duda");
        assert_eq!(body["access"], "full", "the trust chosen");
        assert_eq!(body["model"], "claude-cli/sonnet");
        assert_eq!(body["instructions"], TEMPLATES[0].instructions);
        assert!(
            open.store.read_with(cx, |s, _| s.agents.iter().any(|a| a.id == "a1")),
            "the store knows it at once"
        );
        assert_eq!(cx.update(|cx| Workspaces::get(cx).workspaces[0].name.clone()), "Casa");
        assert_eq!(cx.update(|cx| Prefs::get(cx).person_name.clone()), "Ana");
    }

    /// Skip works on any step: it makes no agent (nothing is sent to the engine), keeps the name typed so far, and
    /// leaves the preference the app reads to keep the first run away.
    #[gpui_kit::test]
    async fn skipping_makes_no_agent_and_keeps_the_name(cx: &mut TestAppContext) {
        let (url, sent) = testing::recording_engine();
        let store = testing::store_at(cx, &url, ready);
        let open = open_with(cx, store);
        let skipped: Rc<RefCell<usize>> = Default::default();
        let sink = skipped.clone();
        cx.update(|cx| {
            cx.subscribe(&open.view, move |_, event: &OnboardingEvent, _| {
                if let OnboardingEvent::Skipped = event {
                    *sink.borrow_mut() += 1
                }
            })
            .detach();
        });
        type_in(cx, &open, |v| v.person.clone(), "Ana");
        open.view.update(cx, |v, cx| {
            v.step = Step::Ask;
            cx.notify();
        });
        frame(cx, open.window, |_| ());
        cx.update_window(open.window.into(), |_, window, cx| window.click("onboarding-skip", cx))
            .expect("the test window is open");
        assert_eq!(*skipped.borrow(), 1, "Skip is announced once");
        assert!(
            sent.lock()
                .expect("the request log")
                .iter()
                .all(|s| !(s.method == "POST" && s.path == "/api/agents")),
            "no agent is made"
        );
        assert_eq!(
            cx.update(|cx| Prefs::get(cx).person_name.clone()),
            "Ana",
            "the name is kept"
        );
        assert!(
            cx.update(|cx| Prefs::get(cx).first_run_skipped),
            "the first run is not shown again"
        );
    }

    /// Left empty, the first workspace is called Local.
    #[gpui_kit::test]
    async fn an_empty_workspace_name_is_local(cx: &mut TestAppContext) {
        use crate::shell::workspaces::{FIRST, Workspace, Workspaces};
        let store = ready_store(cx);
        let open = open_with(cx, store);
        cx.update(|cx| {
            cx.set_global(Workspaces::of(zorel_model::workspaces::Workspaces {
                workspaces: vec![Workspace {
                    id: FIRST.into(),
                    name: "Pessoal".into(),
                    color: 0,
                    home: std::env::temp_dir().join("zorel-onboarding-ws"),
                    created_at: 1.,
                }],
            }))
        });
        frame(cx, open.window, |_| ());
        open.view.update(cx, |v, cx| v.name_workspace(cx));
        assert_eq!(
            cx.update(|cx| Workspaces::get(cx).workspaces[0].name.clone()),
            t!("workspaces.firstName").into_owned()
        );
    }

    #[gpui_kit::test]
    async fn the_agy_command_is_copied_to_the_clipboard(cx: &mut TestAppContext) {
        let store = ready_store(cx);
        let open = open_with(cx, store);
        open.view.update(cx, |v, cx| {
            v.cli = Some(json!([{ "id": "antigravity", "version": "1.0" }]));
            v.cli_read = true;
            v.step = Step::Scan;
            cx.notify();
        });
        frame(cx, open.window, |_| ());
        cx.update_window(open.window.into(), |_, window, cx| window.click("agy-copy", cx))
            .expect("the test window is open");
        let copied = cx.update(|cx| cx.read_from_clipboard()).and_then(|item| item.text());
        assert_eq!(copied.as_deref(), Some("agy"));
    }

    #[gpui_kit::test]
    async fn a_sign_in_that_waits_offers_its_page_again(cx: &mut TestAppContext) {
        let store = ready_store(cx);
        let open = open_with(cx, store);
        open.view.update(cx, |v, cx| {
            v.step = Step::Scan;
            cx.notify();
        });
        let waiting = |logging_in: bool| {
            json!([{
                "id": "acc-claude", "label": "Claude", "kind": "subscription", "provider": "claude",
                "isDefault": true, "installed": true, "loggedIn": false, "identity": null,
                "loggingIn": logging_in, "limitedUntil": null, "usage": null, "createdAt": 0
            }])
        };
        open.store.update(cx, |s, cx| {
            s.accounts = serde_json::from_value(waiting(true)).expect("an account");
            cx.notify();
        });
        open.view.update(cx, |v, cx| {
            v.links.insert("claude", "https://example.test/login".to_string());
            cx.notify();
        });
        assert!(
            shows(cx, open.window, "signin-link-claude"),
            "the page is offered while the sign-in waits"
        );
        open.store.update(cx, |s, cx| {
            s.accounts = serde_json::from_value(waiting(false)).expect("an account");
            cx.notify();
        });
        assert!(!shows(cx, open.window, "signin-link-claude"), "not once nothing waits");
    }

    #[test]
    fn a_failed_install_says_the_engines_reason() {
        let reason = json!({ "_tag": "CliInstallFailed", "message": "Couldn't install Claude Code: npm is missing." });
        assert_eq!(
            install_failed(Some(reason), "Claude Code"),
            "Couldn't install Claude Code: npm is missing."
        );
        assert_eq!(
            install_failed(None, "Claude Code"),
            t!("providers.installFailed", name = "Claude Code").into_owned()
        );
    }

    /// "I don't subscribe to anything" → "Use an API key" asks the app for the providers' settings.
    #[gpui_kit::test]
    async fn no_subscription_leads_to_the_providers_settings(cx: &mut TestAppContext) {
        let store = ready_store(cx);
        let open = open_with(cx, store);
        let asked: Rc<RefCell<Vec<Route>>> = Default::default();
        let sink = asked.clone();
        cx.update(|cx| {
            cx.subscribe(&open.view, move |_, event: &OnboardingEvent, _| {
                if let OnboardingEvent::Navigate(route) = event {
                    sink.borrow_mut().push(route.clone())
                }
            })
            .detach();
        });
        open.view.update(cx, |v, cx| {
            v.step = Step::Scan;
            v.cli_read = true;
            v.no_sub = true;
            cx.notify();
        });
        assert!(shows(cx, open.window, "scan-api-key"));
        cx.update_window(open.window.into(), |_, window, cx| window.click("scan-api-key", cx))
            .expect("the test window is open");
        assert_eq!(
            asked.borrow().as_slice(),
            [Route::Settings {
                section: Section::Providers,
                provider: None,
                skill: None,
            }]
        );
    }

    /// The agent's face travels to the step's slot and rests on it (Trust: small, over the question).
    #[gpui_kit::test]
    async fn the_face_travels_to_the_steps_slot(cx: &mut TestAppContext) {
        let store = ready_store(cx);
        let open = open_with(cx, store);
        open.view.update(cx, |v, cx| {
            v.template = Some(TEMPLATES[1]);
            v.arrive(Step::Trust, cx);
        });
        // Each drawn frame moves it at most a tenth of a second's way (a late frame doesn't jump it).
        for _ in 0..30 {
            frame(cx, open.window, |_| ());
        }
        let at = open.view.read_with(cx, |v, _| v.traveller.at);
        let anchor = open
            .view
            .read_with(cx, |v, _| v.traveller.anchors.borrow().get(&Step::Trust).copied())
            .expect("Trust's slot was laid out");
        let (x, y, side) = at.expect("the face is shown");
        assert!(f32::from((x - anchor.center().x).abs()) < 1. && f32::from((y - anchor.center().y).abs()) < 1.);
        assert_eq!(side, super::face_trust(), "the face settled on Trust's slot");
    }
}
