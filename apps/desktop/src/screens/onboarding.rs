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
}

const STEPS: [Step; 5] = [Step::Hello, Step::Scan, Step::Ask, Step::Trust, Step::Perms];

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
                                stage_rings(Step::Perms),
                                1. + ZOOM_STEP * Step::Perms.index() as f32,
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
                Step::Scan | Step::Trust | Step::Perms => None,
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
            .into_any_element()
    }

    /// Keys on the steps without a field (the AIs, trust, permissions): Enter goes on; on Trust, ←/→ move the level.
    fn key(&mut self, e: &KeyDownEvent, cx: &mut Context<Self>) {
        if !matches!(self.step, Step::Scan | Step::Trust | Step::Perms) {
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

/// The agent's face over Ask's field and over Trust's question (the largest face).
fn face_ask() -> Pixels {
    px(crate::ui::face::FACE_XL)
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

    /// Permissions: what the app asks of this computer, each with what it unlocks and its own move.
    fn perms(&mut self, p: &Palette, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let view = cx.entity().downgrade();
        let name = self.agent_name();
        let mac = cfg!(target_os = "macos");
        let title = if mac {
            t!("firstRun.permTitleMac")
        } else {
            t!("firstRun.permTitleOther")
        }
        .into_owned();
        let notifications = if self.perms.notifications {
            ok_badge(t!("firstRun.permAllowed").into_owned(), p)
        } else {
            Button::new("perm-notify", t!("firstRun.permAllow").into_owned())
                .variant(Variant::Secondary)
                .size(Size::Xs)
                .on_click(cx.listener(|this, _, _, cx| this.allow_notices(cx)))
                .into_any_element()
        };
        let folder_text = match &self.perms.folder {
            Some(f) => t!("firstRun.perms.folder.hint", folder = tilde(f), name = name.clone()).into_owned(),
            None => t!("firstRun.perms.folder.none", name = name.clone()).into_owned(),
        };
        let folder = Button::new(
            "perm-folder",
            if self.perms.folder.is_some() {
                t!("firstRun.permChange")
            } else {
                t!("firstRun.permChoose")
            }
            .into_owned(),
        )
        .variant(Variant::Ghost)
        .size(Size::Xs)
        .on_click(cx.listener(|this, _, window, cx| this.pick_folder(window, cx)))
        .into_any_element();
        let accessibility = Button::new("perm-accessibility", t!("firstRun.permOpenSettings").into_owned())
            .variant(Variant::Secondary)
            .size(Size::Xs)
            .on_click(|_, _, cx| cx.open_url(ACCESSIBILITY_PAGE))
            .into_any_element();
        let login_key = if mac { "loginMac" } else { "loginOther" };
        let login = crate::ui::switch::bare(
            "perm-login",
            t!(format!("firstRun.perms.{login_key}.title")).into_owned(),
            self.perms.login,
            Rc::new(move |on, _, cx| {
                let _ = view.update(cx, |this, cx| {
                    this.perms.login = on;
                    cx.notify();
                });
            }),
            window,
            cx,
        );
        let mut rows = vec![
            perm_row(
                p,
                p.danger,
                IconName::Bell,
                t!("firstRun.perms.notifications.title").into_owned(),
                false,
                t!("firstRun.perms.notifications.hint").into_owned(),
                notifications,
            ),
            perm_row(
                p,
                p.accent,
                IconName::FolderOpen,
                t!("firstRun.perms.folder.title").into_owned(),
                false,
                folder_text,
                folder,
            ),
        ];
        if mac {
            rows.push(perm_row(
                p,
                p.agent_1,
                IconName::Eye,
                t!("firstRun.perms.accessibility.title").into_owned(),
                true,
                t!("firstRun.perms.accessibility.hint").into_owned(),
                accessibility,
            ));
        }
        rows.push(perm_row(
            p,
            p.success,
            IconName::Zap,
            t!(format!("firstRun.perms.{login_key}.title")).into_owned(),
            false,
            t!(format!("firstRun.perms.{login_key}.hint")).into_owned(),
            login,
        ));
        let card = card_rows(rows, p);
        div()
            .size_full()
            .relative()
            .child(at(
                tokens::ONB_HERO_TOP,
                tokens::ONB_COLUMN_W,
                hero(self.desktop_mock(p)),
            ))
            .child(self.head(title, t!("firstRun.permLede").into_owned(), p))
            .child(at(
                tokens::ONB_BODY_TOP,
                tokens::ONB_COLUMN_W,
                self.cascade(card, "perms-card", 3),
            ))
            .into_any_element()
    }

    /// A small desktop with the notice an agent's request makes: the picture over the permissions.
    fn desktop_mock(&self, p: &Palette) -> Div {
        let name = self.agent_name();
        let who = if name.is_empty() {
            t!("firstRun.defaultName").into_owned()
        } else {
            name
        };
        let chip = |label: String, primary: bool| {
            div()
                .px(px(space::X2))
                .py(px(space::X0_5))
                .rounded_full()
                .type_size(TypeScale::Label)
                .font_weight(FontWeight::SEMIBOLD)
                .bg(if primary { p.accent } else { p.bg_control })
                .text_color(if primary { p.on_accent } else { p.text })
                .child(label)
        };
        div()
            .relative()
            .w(px(tokens::ONB_MOCK_W))
            .h(px(tokens::ONB_MOCK_H))
            .rounded(px(tokens::RADIUS_MENU + 2.))
            .border_1()
            .border_color(p.border_strong)
            .overflow_hidden()
            .bg(p.bg_canvas)
            .child(
                div()
                    .absolute()
                    .top_0()
                    .left_0()
                    .right_0()
                    .h(px(18.))
                    .px(px(space::X2_5))
                    .flex()
                    .items_center()
                    .justify_between()
                    .bg(motion::fade(p.bg_frame, 0.35))
                    .type_size(TypeScale::Label)
                    .text_color(p.text_secondary)
                    .child(
                        div()
                            .font_weight(FontWeight::BOLD)
                            .child(t!("firstRun.brand").into_owned()),
                    )
                    .child("14:32"),
            )
            .child(
                div()
                    .absolute()
                    .right(px(space::X2_5))
                    .top(px(26.))
                    .w(px(236.))
                    .rounded(px(tokens::RADIUS_MENU - 2.))
                    .bg(p.bg_raised)
                    .shadow_lg()
                    .flex()
                    .gap(px(space::X2))
                    .p(px(space::X2_5))
                    .child(
                        div()
                            .flex_none()
                            .size(px(26.))
                            .rounded(px(7.))
                            .bg(p.text)
                            .flex()
                            .items_center()
                            .justify_center()
                            .child(svg().path(assets::LOGO).size(px(14.)).text_color(p.bg_frame)),
                    )
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .child(
                                div()
                                    .type_size(TypeScale::Label)
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .child(t!("firstRun.permMockTitle", name = who).into_owned()),
                            )
                            .child(
                                div()
                                    .type_size(TypeScale::Label)
                                    .text_color(p.text_muted)
                                    .child(t!("firstRun.permMockBody").into_owned()),
                            )
                            .child(
                                div()
                                    .flex()
                                    .gap(px(space::X1))
                                    .mt(px(space::X1_5))
                                    .child(chip(t!("firstRun.permMockDeny").into_owned(), false))
                                    .child(chip(t!("firstRun.permMockApprove").into_owned(), true)),
                            ),
                    ),
            )
    }

    /// "Allow" on notifications: the first notice goes out (the system asks the person now, where it asks at all).
    fn allow_notices(&mut self, cx: &mut Context<Self>) {
        self.perms.notifications = true;
        #[cfg(not(test))]
        {
            let (tx, _) = tokio::sync::mpsc::unbounded_channel();
            crate::shell::notify::show(
                t!("firstRun.permNotifyTitle").into_owned(),
                t!("firstRun.permNotifyBody").into_owned(),
                String::new(),
                tx,
            );
        }
        cx.notify();
    }

    /// "Change": the system's folder picker; the folder chosen is where the first agent's project is made.
    fn pick_folder(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let picked = cx.prompt_for_paths(PathPromptOptions {
            files: false,
            directories: true,
            multiple: false,
            prompt: None,
        });
        cx.spawn_in(window, async move |this, cx| {
            let Ok(Ok(Some(paths))) = picked.await else { return };
            let Some(dir) = paths.first() else { return };
            let dir = dir.to_string_lossy().to_string();
            let _ = this.update(cx, |this, cx| {
                this.perms.folder = Some(dir);
                cx.notify();
            });
        })
        .detach();
    }

    fn step_view(&mut self, step: Step, p: &Palette, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        match step {
            Step::Hello => self.hello(p, cx),
            Step::Scan => self.scan(p, window, cx),
            Step::Ask => self.ask(p, cx),
            Step::Trust => self.trust(p, cx),
            Step::Perms => self.perms(p, window, cx),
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
        let mark = div().flex_none().size(px(tokens::ONB_MARK)).child(self.mark.clone());
        let body = div()
            .flex()
            .flex_col()
            .items_center()
            .gap(px(space::X3))
            .child(self.cascade(
                big_field(Input::new(&person).appearance(false), true, p),
                "hello-field",
                3,
            ))
            .child(
                self.cascade(
                    div().child(
                        Button::new("hello-invite", t!("firstRun.haveInvite").into_owned())
                            .variant(Variant::Ghost)
                            .size(Size::Xs)
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.invite_open = !this.invite_open;
                                cx.notify();
                            })),
                    ),
                    "hello-invite",
                    4,
                ),
            )
            .when(self.invite_open, |d| {
                d.child(motion::enter(
                    div()
                        .w_full()
                        .child(crate::ui::field::frame(Input::new(&invite).appearance(false), p)),
                    "hello-invite-field",
                    motion::ENTER_MS,
                    RISE,
                ))
            });
        div()
            .size_full()
            .relative()
            .child(at(tokens::ONB_HERO_TOP, tokens::ONB_COLUMN_W, hero(mark)))
            .child(self.head(
                t!("firstRun.helloTitle").into_owned(),
                t!("firstRun.helloLede").into_owned(),
                p,
            ))
            .child(at(tokens::ONB_BODY_TOP, tokens::ONB_COLUMN_W, body))
            .into_any_element()
    }

    /// Your AIs: what this computer already has, found live (the AIs' sign-ins and local models), in one card.
    fn scan(&mut self, p: &Palette, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let name = self.name(cx);
        let title = if name.is_empty() {
            t!("firstRun.aisTitleAnon").into_owned()
        } else {
            t!("firstRun.aisTitle", name = name).into_owned()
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
        let _ = window;
        let links = div()
            .flex()
            .justify_center()
            .gap(px(space::X1))
            .mt(px(space::X2_5))
            .child(
                Button::new("scan-api-key", t!("firstRun.useKey").into_owned())
                    .variant(Variant::Ghost)
                    .size(Size::Xs)
                    .on_click(cx.listener(|this, _, _, cx| this.settings(None, cx))),
            )
            .child(
                Button::new("scan-again", t!("firstRun.checkAgain").into_owned())
                    .variant(Variant::Ghost)
                    .size(Size::Xs)
                    .on_click(cx.listener(|this, _, _, cx| {
                        this.read_cli(cx);
                        this.store.update(cx, |s, cx| s.load(cx));
                    })),
            );
        let body = div()
            .child(self.cascade(card_rows(rows, p), "scan-card", 3))
            .child(self.cascade(links, "scan-links", 4))
            .when_some(self.error.clone(), |d, e| {
                d.child(
                    div()
                        .mt(px(space::X2_5))
                        .text_center()
                        .type_size(TypeScale::Body)
                        .text_color(p.danger)
                        .child(e),
                )
            });
        div()
            .size_full()
            .relative()
            .child(at(tokens::ONB_HERO_TOP, tokens::ONB_COLUMN_W, hero(radar(p))))
            .child(self.head(title, t!("firstRun.aisLede").into_owned(), p))
            .child(at(tokens::ONB_BODY_TOP, tokens::ONB_COLUMN_W, body))
            .into_any_element()
    }

    /// First agent: the agent the words make assembles in the hero (its face, name, role), with what it will do under the
    /// field, as the words are typed.
    fn ask(&mut self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let wish = self.wish.clone().expect("made on the first draw");
        let typed = wish.read(cx).value().to_string();
        let pills = SUGGESTIONS.into_iter().take(3).map(|key| {
            let label = t!(format!("firstRun.suggestions.{key}")).into_owned();
            let on = typed == label;
            let text = label.clone();
            chip(SharedString::from(format!("ask-pill-{key}")), label, on, p).on_click(cx.listener(
                move |this, _, window, cx| {
                    if let Some(input) = this.wish.clone() {
                        input.update(cx, |i, cx| i.set_value(text.clone(), window, cx));
                    }
                    this.wish_changed(cx);
                },
            ))
        });
        let who = div()
            .flex()
            .flex_col()
            .items_center()
            .gap(px(space::X2_5))
            .child(self.slot(Step::Ask, face_ask()))
            .when_some(self.template, |d, t| {
                d.child(
                    div()
                        .text_center()
                        .child(div().type_step(TypeScale::Title).child(t.name))
                        .child(
                            div()
                                .type_size(TypeScale::Small)
                                .text_color(p.text_muted)
                                .child(t.role()),
                        ),
                )
            });
        let body = div()
            .child(self.cascade(big_field(Input::new(&wish).appearance(false), false, p), "ask-field", 2))
            .child(
                self.cascade(
                    div()
                        .mt(px(space::X3))
                        .flex()
                        .flex_wrap()
                        .gap(px(space::X2))
                        .children(pills),
                    "ask-pills",
                    3,
                ),
            )
            .child(self.cascade(self.does(p), "ask-does", 4));
        div()
            .size_full()
            .relative()
            .child(at(tokens::ONB_HERO_TOP, tokens::ONB_COLUMN_W, hero(who)))
            .child(self.head(
                t!("firstRun.askTitleAnon").into_owned(),
                t!("firstRun.askLede").into_owned(),
                p,
            ))
            .child(at(tokens::ONB_BODY_TOP, tokens::ONB_COLUMN_W, body))
            .into_any_element()
    }

    /// What the agent the words make will do: three lines in a card; a new agent's lines swap in (the old fade out).
    fn does(&self, p: &Palette) -> Div {
        let frame = div()
            .mt(px(space::X4 + space::X0_5))
            .w_full()
            .rounded(px(tokens::RADIUS_CARD))
            .border_1()
            .border_color(p.border)
            .bg(p.bg_surface)
            .px(px(space::X4 + space::X0_5))
            .py(px(space::X3_5));
        let Some(t) = self.template else {
            return frame
                .type_size(TypeScale::Body)
                .text_color(p.text_muted)
                .child(t!("firstRun.askEmpty").into_owned());
        };
        let swap = self.swaps;
        let body = |t: Template| {
            let lines = t.does().into_iter().enumerate().map(move |(i, line)| {
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2_5))
                    .type_size(TypeScale::Body)
                    .text_color(p.text_secondary)
                    .child(icon(IconName::Check, 14.).text_color(p.success))
                    .child(line)
                    .with_animation(
                        SharedString::from(format!("onb-card-line-{swap}-{i}")),
                        Animation::new(motion::ms(motion::RISE_MS + 150 + CASCADE_MS * i as u64)),
                        move |el, k| fade_after(el, k, 150 + CASCADE_MS * i as u64),
                    )
            });
            div()
                .flex()
                .flex_col()
                .gap(px(space::X1_5))
                .child(
                    div()
                        .type_size(TypeScale::Small)
                        .font_weight(FontWeight::MEDIUM)
                        .text_color(p.text_muted)
                        .mb(px(space::X1))
                        .child(t!("firstRun.askDoes", name = t.name).into_owned()),
                )
                .children(lines)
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
        frame.child(content)
    }

    /// Trust: how much the agent may do without asking, as three answers to choose from.
    fn trust(&mut self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let options = Trust::ALL.map(|level| {
            let key = level.key();
            let mut label = t!(format!("firstRun.trustPick.{key}.title")).into_owned();
            if level == Trust::default() {
                label = format!("{label} \u{b7} {}", t!("firstRun.trustRecommended"));
            }
            trust_option(
                SharedString::from(format!("trust-option-{key}")),
                label,
                t!(format!("firstRun.trustPick.{key}.hint")).into_owned(),
                level == self.level,
                p,
            )
            .on_click(cx.listener(move |this, _, _, cx| {
                this.level = level;
                cx.notify();
            }))
        });
        let [a, b, c] = options;
        let who = div()
            .relative()
            .flex_none()
            .size(px(tokens::ONB_TRUST_HERO))
            .flex()
            .items_center()
            .justify_center()
            .child(self.slot(Step::Trust, face_trust()));
        let body = div()
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X2))
                    .child(self.cascade(a, "trust-a", 3))
                    .child(self.cascade(b, "trust-b", 4))
                    .child(self.cascade(c, "trust-c", 5)),
            )
            .child(
                self.cascade(
                    div()
                        .mt(px(space::X3_5))
                        .flex()
                        .justify_center()
                        .items_center()
                        .gap(px(space::X2))
                        .type_size(TypeScale::Small)
                        .text_color(p.text_muted)
                        .child(icon(IconName::Shield, 14.).text_color(p.text_muted))
                        .child(t!("firstRun.trustNote").into_owned()),
                    "trust-note",
                    6,
                ),
            );
        div()
            .size_full()
            .relative()
            .child(at(tokens::ONB_HERO_TOP, tokens::ONB_COLUMN_W, hero(who)))
            .child(self.head(
                t!("firstRun.trustTitle", name = self.agent_name()).into_owned(),
                t!("firstRun.trustLede").into_owned(),
                p,
            ))
            .child(at(tokens::ONB_BODY_TOP, tokens::ONB_COLUMN_W, body))
            .into_any_element()
    }

    /// The shield on the trust step's face, over the travelling face (which is drawn above the steps).
    fn trust_badge(&self, p: &Palette) -> Option<AnyElement> {
        if self.step != Step::Trust || self.leaving.is_some() || self.settling.is_some() {
            return None;
        }
        let at = self.traveller.at?;
        let origin = self.traveller.root.get()?.origin;
        let half = px(tokens::ONB_BADGE / 2.);
        let reach = px(tokens::ONB_BADGE_REACH);
        Some(
            div()
                .absolute()
                .left(at.0 - origin.x + reach - half)
                .top(at.1 - origin.y + reach - half)
                .size(px(tokens::ONB_BADGE))
                .rounded_full()
                .bg(p.accent)
                .border_2()
                .border_color(p.bg_frame)
                .flex()
                .items_center()
                .justify_center()
                .child(icon(IconName::Shield, 13.).text_color(p.on_accent))
                .into_any_element(),
        )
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
            _ => {
                self.traveller.at = None;
                return None;
            }
        };
        let hue = crate::ui::face::hue(p, t.tone);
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

    /// The step pill at the top: where you are, by name and by a capsule per step (the current one long).
    fn island(&self, p: &Palette, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let at = self.step.index();
        let key = match self.step {
            Step::Hello => "welcome",
            Step::Scan => "ais",
            Step::Ask => "agent",
            Step::Trust => "trust",
            Step::Perms => "permissions",
        };
        let pill = island(
            t!(format!("firstRun.stage.{key}")).into_owned(),
            at,
            false,
            p,
            window,
            cx,
        );
        // On the way into Home, the pill goes with the stage.
        match &self.settling {
            Some(_) => pill
                .with_animation(
                    "onb-band-out",
                    Animation::new(motion::ms(motion::STEP_OUT_MS)),
                    |el, k| el.opacity(1. - k),
                )
                .into_any_element(),
            None => pill.into_any_element(),
        }
    }

    /// The footer under the column: Back on the left (from the second step), then what the step offers, then Continue.
    fn footer(&self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let at = self.step.index();
        let back = (at > 0).then(|| {
            Button::new("onboarding-back", t!("firstRun.back").into_owned())
                .variant(Variant::Ghost)
                .size(Size::Sm)
                .disabled(self.busy)
                .on_click(cx.listener(|this, _, _, cx| this.back(cx)))
                .into_any_element()
        });
        let hint = (self.step == Step::Hello).then(|| enter_hint(p));
        let later = (self.step == Step::Perms).then(|| {
            Button::new("onboarding-later", t!("firstRun.permLater").into_owned())
                .variant(Variant::Ghost)
                .size(Size::Sm)
                .disabled(self.busy)
                .on_click(cx.listener(|this, _, _, cx| {
                    this.perms = Perms::default();
                    this.advance(cx)
                }))
                .into_any_element()
        });
        let go = Button::new("onboarding-continue", t!("firstRun.continue").into_owned())
            .variant(Variant::Primary)
            .size(Size::Sm)
            .disabled(self.busy || !self.can_advance(cx))
            .on_click(cx.listener(|this, _, _, cx| this.advance(cx)))
            .into_any_element();
        footer(back, [hint, later, Some(go)], p, self.settling.is_some())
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
            "ready" => ok_badge(t!("firstRun.aisConnected").into_owned(), p),
            "missing" => Button::new(
                SharedString::from(format!("install-{cli}")),
                t!("providers.install").into_owned(),
            )
            .variant(Variant::Ghost)
            .size(Size::Xs)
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
                .size(Size::Xs)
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
                                .size(Size::Xs)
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
            "ready" => ok_badge(t!("firstRun.aisConnected").into_owned(), p),
            "missing" => Button::new("install-antigravity", t!("providers.install").into_owned())
                .variant(Variant::Ghost)
                .size(Size::Xs)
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
                ok_badge(t!("firstRun.aisReady").into_owned(), p),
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

/// Where macOS keeps Accessibility's switch for apps.
const ACCESSIBILITY_PAGE: &str = "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility";

/// `~/Projetos` when this computer has it: the usual place people keep their projects.
fn default_folder() -> Option<String> {
    let dir = dirs::home_dir()?.join("Projetos");
    dir.is_dir().then(|| dir.to_string_lossy().into_owned())
}

/// "/Users/me/Projetos" → "~/Projetos".
fn tilde(path: &str) -> String {
    match dirs::home_dir().and_then(|h| h.to_str().map(str::to_string)) {
        Some(home) => match path.strip_prefix(&home) {
            Some("") => "~".into(),
            Some(rest) if rest.starts_with('/') => format!("~{rest}"),
            _ => path.to_string(),
        },
        None => path.to_string(),
    }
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

/// One answer of the trust question: a radio mark, the answer and what it means; the chosen one has the soft blue wash
/// and the blue edge.
fn trust_option(id: SharedString, label: String, hint: String, chosen: bool, p: &Palette) -> Stateful<Div> {
    let mark = div()
        .flex_none()
        .mt(px(space::X0_5))
        .size(px(tokens::ONB_RADIO))
        .rounded_full()
        .border_2()
        .border_color(if chosen { p.accent } else { p.text_muted })
        .when(chosen, |d| d.bg(p.accent))
        .flex()
        .items_center()
        .justify_center()
        .when(chosen, |d| {
            d.child(
                div()
                    .size(px(space::X1 + space::X0_5 + space::X0_5 / 2.))
                    .rounded_full()
                    .bg(p.on_accent),
            )
        });
    div()
        .id(id)
        .flex()
        .items_start()
        .gap(px(space::X3))
        .px(px(space::X3_5))
        .py(px(space::X2))
        .rounded(px(tokens::ONB_OPTION_RADIUS))
        .border_1()
        .border_color(if chosen {
            p.accent
        } else {
            gpui_kit::transparent_black().into()
        })
        .bg(if chosen { p.accent_soft } else { p.bg_hover })
        .cursor_pointer()
        .hover(|d| d.bg(if chosen { p.accent_soft } else { p.select }))
        .child(mark)
        .child(
            div()
                .flex_1()
                .min_w_0()
                .child(
                    div()
                        .type_size(TypeScale::Body)
                        .font_weight(FontWeight::MEDIUM)
                        .child(label),
                )
                .child(div().type_size(TypeScale::Small).text_color(p.text_muted).child(hint)),
        )
}

/// "Allowed" / "Connected" / "Ready": a success disc with its check, then the word.
fn ok_badge(label: String, p: &Palette) -> AnyElement {
    div()
        .flex()
        .items_center()
        .gap(px(space::X1_5))
        .type_size(TypeScale::Small)
        .font_weight(FontWeight::MEDIUM)
        .text_color(p.success)
        .child(
            div()
                .flex()
                .items_center()
                .justify_center()
                .size(px(space::X5))
                .rounded_full()
                .bg(p.success_soft)
                .child(icon(IconName::Check, 11.).text_color(p.success)),
        )
        .child(label)
        .into_any_element()
}

/// A coloured tile with a white glyph (a permission).
fn perm_tile(p: &Palette, color: Rgba, glyph: IconName) -> AnyElement {
    div()
        .flex_none()
        .size(px(tokens::ONB_TILE))
        .rounded(px(tokens::ONB_TILE_RADIUS))
        .bg(color)
        .flex()
        .items_center()
        .justify_center()
        .child(icon(glyph, 17.).text_color(p.on_accent))
        .into_any_element()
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

fn perm_row(
    p: &Palette,
    color: Rgba,
    glyph: IconName,
    title: String,
    optional: bool,
    hint: String,
    control: AnyElement,
) -> AnyElement {
    row(
        p,
        perm_tile(p, color, glyph),
        title,
        optional,
        hint,
        control,
        tokens::ONB_ROW_H,
    )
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

/// "ou aperte ↵", beside Continue where Enter is the step's move.
fn enter_hint(p: &Palette) -> AnyElement {
    div()
        .flex()
        .items_center()
        .gap(px(space::X1))
        .mr(px(space::X1_5))
        .type_size(TypeScale::Label)
        .text_color(p.text_dim)
        .child(t!("firstRun.orPress").into_owned())
        .child(
            div()
                .px(px(space::X1_5))
                .rounded(px(tokens::RADIUS_TAG))
                .bg(p.bg_hover)
                .text_color(p.text_secondary)
                .child("\u{21b5}"),
        )
        .into_any_element()
}

/// The footer bar: a hairline over Back (left) and the step's moves (right), `ONB_FOOT_BOTTOM` px above the bottom.
fn footer(
    back: Option<AnyElement>,
    right: impl IntoIterator<Item = Option<AnyElement>>,
    p: &Palette,
    fading: bool,
) -> AnyElement {
    let bar = div()
        .absolute()
        .bottom(px(tokens::ONB_FOOT_BOTTOM))
        .left_0()
        .right_0()
        .flex()
        .justify_center()
        .child(
            div()
                .w(px(tokens::ONB_COLUMN_W))
                .flex()
                .items_center()
                .gap(px(space::X2))
                .pt(px(space::X4))
                .border_t_1()
                .border_color(p.border)
                .children(back)
                .child(div().flex_1())
                .children(right.into_iter().flatten()),
        );
    if fading {
        bar.with_animation(
            "onb-foot-out",
            Animation::new(motion::ms(motion::STEP_OUT_MS)),
            |el, k| el.opacity(1. - k),
        )
        .into_any_element()
    } else {
        bar.into_any_element()
    }
}

/// The step pill: `title` and one capsule per step, the current one long and white, the done ones bright, the next dim.
fn island(title: String, at: usize, ready: bool, p: &Palette, window: &mut Window, cx: &mut App) -> Div {
    let dots = (0..STEPS.len() + 1).map(|i| {
        let id = ElementId::from(SharedString::from(format!("onb-pill-{i}")));
        let width = gpui_kit::base::spring(
            SharedString::from(format!("onb-pill-w-{i}")),
            if i == at {
                px(space::X5 + space::X0_5)
            } else {
                px(space::X1_5)
            },
            motion::settle(motion::SLIDE_MS),
            window,
            cx,
        );
        let tone = match i.cmp(&at) {
            std::cmp::Ordering::Less => p.text_muted,
            std::cmp::Ordering::Equal => p.text,
            std::cmp::Ordering::Greater => p.border_strong,
        };
        let color = motion::color(&id, "bg", tone, window, cx);
        div().id(id).h(px(space::X1_5)).w(width).rounded_full().bg(color)
    });
    div()
        .absolute()
        .top(px(tokens::ONB_ISLAND_TOP))
        .left_0()
        .right_0()
        .flex()
        .justify_center()
        .child(
            div()
                .id("onb-progress")
                .role(Role::ProgressIndicator)
                .aria_label(SharedString::from(
                    t!("firstRun.progress", n = at + 1, total = STEPS.len() + 1).into_owned(),
                ))
                .w(px(tokens::ONB_ISLAND_W))
                .h(px(tokens::ONB_ISLAND_H))
                .flex()
                .items_center()
                .justify_between()
                .pl(px(space::X4))
                .pr(px(space::X3_5))
                .rounded_full()
                .bg(p.bg_frame)
                .border_1()
                .border_color(p.border)
                .shadow(vec![BoxShadow {
                    color: gpui_kit::black().opacity(0.6),
                    offset: point(px(0.), px(10.)),
                    blur_radius: px(30.),
                    spread_radius: px(0.),
                    inset: false,
                }])
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X1_5))
                        .type_size(TypeScale::Small)
                        .font_weight(FontWeight::SEMIBOLD)
                        .text_color(if ready { p.success } else { p.text })
                        .when(ready, |d| d.child(icon(IconName::Check, 13.).text_color(p.success)))
                        .child(title),
                )
                .child(div().flex().items_center().gap(px(space::X1_5)).children(dots)),
        )
}

/// Why an install failed: the engine's reason (its error's `message`), else "Couldn't install {name}.".
fn install_failed(body: Option<Value>, name: &str) -> String {
    body.and_then(|v| v["message"].as_str().map(str::to_string))
        .unwrap_or_else(|| t!("providers.installFailed", name = name).into_owned())
}

/// One AI in the list: its mark on a light tile, its name and where it stands, and the one move that fits.
fn engine_line(
    provider: &str,
    name: String,
    status: String,
    _ready: bool,
    action: AnyElement,
    p: &Palette,
) -> AnyElement {
    let mark = assets::provider_mark(provider);
    let tile = match mark {
        // The brand's own colour on a light tile (ChatGPT's mark is black), so it reads the same everywhere.
        Some(_) if provider != "ollama" => {
            let fg = if provider == "codex" {
                0x000000
            } else {
                assets::provider_tint(mark.unwrap_or(""))
            };
            brand::tile_on(mark, &name, 0xFFFFFF, fg, tokens::ONB_TILE)
        }
        _ => div()
            .flex_none()
            .size(px(tokens::ONB_TILE))
            .rounded(px(tokens::ONB_TILE_RADIUS))
            .bg(p.bg_hover)
            .flex()
            .items_center()
            .justify_center()
            .child(icon(IconName::Cpu, 16.).text_color(p.text_secondary))
            .into_any_element(),
    };
    row(p, tile, name, false, status, action, tokens::ONB_AI_ROW_H)
}

/// The radar over the AI list: two rings, Zorel's mark at the middle and a pin per AI found (the last one dim: local).
fn radar(p: &Palette) -> Div {
    let side = tokens::ONB_RADAR;
    let ring = |inset: f32| {
        div()
            .absolute()
            .inset(px(inset))
            .rounded_full()
            .border_1()
            .border_color(p.border)
    };
    let pin = |x: f32, y: f32, provider: &str, dim: bool| {
        let half = tokens::ONB_PIN / 2.;
        let mark = assets::provider_mark(provider);
        let fg = if provider == "codex" {
            0x000000
        } else {
            assets::provider_tint(mark.unwrap_or(""))
        };
        div()
            .absolute()
            .left(px(x - half))
            .top(px(y - half))
            .size(px(tokens::ONB_PIN))
            .rounded(px(tokens::ONB_TILE_RADIUS - 1.))
            .flex()
            .items_center()
            .justify_center()
            .map(|d| {
                if dim {
                    d.bg(p.bg_surface)
                        .border_1()
                        .border_color(p.border)
                        .child(icon(IconName::Cpu, 16.).text_color(p.text_secondary))
                } else {
                    d.bg(gpui_kit::white()).child(
                        svg()
                            .path(mark.unwrap_or(assets::LOGO))
                            .size(px(18.))
                            .text_color(rgb(fg)),
                    )
                }
            })
    };
    div()
        .relative()
        .flex_none()
        .size(px(side))
        .child(ring(0.))
        .child(ring(40.))
        .child(
            div()
                .absolute()
                .left(px(56.))
                .top(px(56.))
                .size(px(48.))
                .rounded_full()
                .bg(p.bg_surface)
                .border_1()
                .border_color(p.border)
                .flex()
                .items_center()
                .justify_center()
                .child(svg().path(assets::LOGO).size(px(24.)).text_color(p.text)),
        )
        .child(pin(24., 40., "claude", false))
        .child(pin(140., 52., "codex", false))
        .child(pin(120., 140., "gemini", false))
        .child(pin(30., 128., "ollama", true))
}

impl Render for Onboarding {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

/// The first agent is ready: its face arriving over the orbit, what to know in three lines, and the two ways on.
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
    let person = Prefs::get(cx).person_name.clone();
    let title = if person.is_empty() {
        t!("firstRun.readyHeadlineAnon", name = agent.name).into_owned()
    } else {
        t!("firstRun.readyHeadline", name = agent.name, person = person).into_owned()
    };
    // "Call with @duda in any chat": the handle is a code chip inside the sentence.
    let mention = t!("firstRun.readyTipMention", handle = handle).into_owned();
    let tag = format!("@{handle}");
    let (before, after) = mention.split_once(&tag).unwrap_or((&mention, ""));
    let chip = |text: String, mono: bool| {
        div()
            .px(px(space::X1_5))
            .rounded(px(tokens::RADIUS_TAG))
            .bg(p.bg_hover)
            .text_color(p.text)
            .map(|d| {
                if mono {
                    d.type_size(TypeScale::Small).font_family(crate::ui::code::MONO)
                } else {
                    d.type_size(TypeScale::Label)
                }
            })
            .child(text)
    };
    let line = |glyph: IconName, content: Div| {
        div()
            .flex()
            .items_center()
            .gap(px(space::X3))
            .min_h(px(tokens::ONB_READY_ROW_H))
            .px(px(space::X4))
            .py(px(space::X2_5))
            .child(
                div()
                    .flex_none()
                    .size(px(tokens::ONB_TILE))
                    .rounded(px(tokens::ONB_TILE_RADIUS))
                    .bg(p.bg_hover)
                    .flex()
                    .items_center()
                    .justify_center()
                    .child(icon(glyph, 16.).text_color(p.text_secondary)),
            )
            .child(
                content
                    .flex_1()
                    .min_w_0()
                    .flex()
                    .items_center()
                    .gap(px(space::X1_5))
                    .type_size(TypeScale::Body)
                    .text_color(p.text_secondary),
            )
            .into_any_element()
    };
    let tips = card_rows(
        vec![
            line(
                IconName::AtSign,
                div()
                    .child(before.to_string())
                    .child(chip(tag.clone(), true))
                    .child(after.to_string()),
            ),
            line(
                IconName::Inbox,
                div().child(t!("firstRun.readyTipApprovals").into_owned()),
            ),
            line(
                IconName::Search,
                div()
                    .child(chip("\u{2318}K".into(), false))
                    .child(t!("firstRun.readyTipSearch").into_owned()),
            ),
        ],
        p,
    );
    let more = Button::new("ready-more", t!("firstRun.readyMore").into_owned())
        .variant(Variant::Ghost)
        .size(Size::Sm)
        .on_click(done(Route::Builder { project_id: None }))
        .into_any_element();
    let start = Button::new("ready-start", t!("firstRun.readyStart").into_owned())
        .variant(Variant::Primary)
        .size(Size::Sm)
        .on_click(done(Route::Home { project_id: None }))
        .into_any_element();
    div()
        .size_full()
        .relative()
        .bg(p.bg_frame)
        .child(at(tokens::ONB_HERO_TOP, tokens::ONB_COLUMN_W, hero(arrival(tone, p))))
        .child(at(
            tokens::ONB_HEAD_TOP,
            tokens::ONB_HEAD_W,
            motion::enter_after(
                head_block(title, t!("firstRun.readyLedeNamed").into_owned(), p),
                "ready-words",
                READY_WORDS_MS,
                motion::RISE_MS,
                12.,
            ),
        ))
        .child(at(
            tokens::ONB_BODY_TOP,
            tokens::ONB_COLUMN_W,
            motion::enter_after(tips, "ready-tips", READY_WORDS_MS + 160, motion::RISE_MS, 8.),
        ))
        .child(island(
            t!("firstRun.stage.ready").into_owned(),
            STEPS.len(),
            true,
            p,
            window,
            cx,
        ))
        .child(footer(Some(more), [Some(start)], p, false))
        .into_any_element()
}

/// When the ready screen's words rise in: as the face settles on its orbit.
const READY_WORDS_MS: u64 = 650;
/// The arrival's stage, the face on it, and how long a ripple takes to fade out.
const STAGE: f32 = 160.;
const ARRIVING: f32 = crate::ui::face::FACE_XL;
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
        assert!(
            shows(cx, open.window, "onboarding-continue"),
            "everything known: Continue"
        );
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
        assert_eq!(step(cx, &open), Step::Perms);

        cx.update_window(open.window.into(), |_, window, cx| window.click("onboarding-back", cx))
            .expect("the test window is open");
        assert_eq!(step(cx, &open), Step::Trust, "Back walks back");
        assert_eq!(open.view.read_with(cx, |v, _| v.dir), -1.);
    }

    /// Finishing makes the agent from the template with the chosen access, names the person and the first workspace,
    /// and hands Home the new agent.
    #[gpui_kit::test]
    async fn finishing_creates_the_agent_for_the_person(cx: &mut TestAppContext) {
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
            v.perms.folder = None;
            v.step = Step::Perms;
            cx.notify();
        });
        frame(cx, open.window, |_| ());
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
        assert_eq!(
            body["projectId"],
            serde_json::Value::Null,
            "no folder chosen, no project"
        );
        assert_eq!(cx.update(|cx| Prefs::get(cx).person_name.clone()), "Ana");
    }

    /// A work folder chosen on the permissions step is made a project first, and the agent is made in it.
    #[gpui_kit::test]
    async fn a_chosen_folder_becomes_the_agents_project(cx: &mut TestAppContext) {
        let (url, sent) = testing::recording_engine_with(|s| {
            match (s.method.as_str(), s.path.as_str()) {
            ("POST", "/api/projects") => Some(json!({ "id": "p1" }).to_string()),
            ("POST", "/api/agents") => Some(
                json!({
                    "id": "a1", "projectId": "p1", "name": "Duda", "title": "", "description": "", "instructions": "",
                    "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "workspace",
                    "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
                    "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
                })
                .to_string(),
            ),
            _ => None,
        }
        });
        let store = testing::store_at(cx, &url, ready);
        let open = open_with(cx, store);
        open.view.update(cx, |v, cx| {
            v.template = Some(TEMPLATES[0]);
            v.perms.folder = Some("/work/loja".into());
            v.step = Step::Perms;
            cx.notify();
        });
        frame(cx, open.window, |_| ());
        open.view.update(cx, |v, cx| v.advance(cx));
        for _ in 0..400 {
            frame(cx, open.window, |_| ());
            if sent
                .lock()
                .expect("the request log")
                .iter()
                .any(|s| s.method == "POST" && s.path == "/api/agents")
            {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        let log = sent.lock().expect("the request log").clone();
        let project = log
            .iter()
            .find(|s| s.method == "POST" && s.path == "/api/projects")
            .expect("the project was made");
        assert_eq!(project.body["path"], "/work/loja");
        assert_eq!(project.body["name"], "loja");
        let agent = log
            .iter()
            .find(|s| s.method == "POST" && s.path == "/api/agents")
            .unwrap_or_else(|| {
                panic!(
                    "the agent was made; sent: {:?}",
                    log.iter().map(|s| (&s.method, &s.path)).collect::<Vec<_>>()
                )
            });
        assert_eq!(agent.body["projectId"], "p1", "the agent works in that project");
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
    async fn an_api_key_leads_to_the_providers_settings(cx: &mut TestAppContext) {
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
