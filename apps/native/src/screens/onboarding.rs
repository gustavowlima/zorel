// The first run (apps/web/src/features/first-run.tsx, first-run-connect.tsx; spec 015): in Zorel you always talk to
// agents, so the person makes their first one before anything else, over the orbits of Zorel's mark. The opening
// (once, skippable) carries on from the splash: the same mark at the same size, the agents landing on its orbits as
// faces, the words rising in; then connecting an AI (Claude, ChatGPT, Gemini: found, installed from the
// official source or signed in from here; other AIs in Providers); then the first agent, made in the app's Builder.
// "Set up later" makes a general agent instead. Once the first agent exists, a ready screen says how to go on.
use crate::ui::type_scale::{Step as TypeScale, TypeStep};
use std::collections::HashSet;

use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::{Value, json};

use crate::{
    assets,
    route::Route,
    runtime,
    screens::settings::Section,
    state::{
        prefs::Prefs,
        store::{Method, Store},
    },
    theme::{self, tokens::Palette},
    ui::{
        brand,
        button::{Button, Size, Variant},
        face::AgentFace,
        icon::icon,
        mark::Mark,
        motion,
        orbit::Orbit,
        space,
    },
};

/// The general agent "Set up later" makes (plain instructions; everything changes later on its page).
const GENERAL: &str = "You help me with whatever I ask. Understand the request first, ask when something important is unclear, keep answers short, and tell me what you did.";
const FALLBACK_MODEL: &str = "claude-cli/sonnet";
/// How much of the orbits shows behind a step's card (the opening shows all of it).
const DIMMED: f32 = 0.35;
/// The steps' card: as wide as a reading column, padded like a sheet.
const CARD_W: f32 = 600.;
/// The band over the steps (the mark, where you are, "Set up later").
const BAND_H: f32 = 56.;
/// The opening's words: right after the splash, or once the mark has drawn itself again.
const WORDS_SOON_MS: u64 = 250;
const WORDS_DRAWN_MS: u64 = 700;
/// Rows and tips come in one after another, this far apart.
const STAGGER_MS: u64 = 70;

#[derive(Clone, Copy, PartialEq, Debug)]
enum Step {
    Opening,
    Connect,
    Agent,
}

pub enum OnboardingEvent {
    Navigate(Route),
}

impl EventEmitter<OnboardingEvent> for Onboarding {}

pub struct Onboarding {
    store: Entity<Store>,
    step: Step,
    /// 1 forward, -1 back: the way the next step slides in.
    dir: f32,
    orbit: Entity<Orbit>,
    /// The opening's mark: shown drawn when it follows the splash, drawn again on a replay.
    mark: Entity<Mark>,
    /// When the opening's words rise in: soon after the splash (the mark is already drawn), later on a replay (as the
    /// mark finishes drawing itself).
    words_ms: u64,
    /// The CLIs being installed now.
    installing: HashSet<&'static str>,
    /// Each CLI's version on this computer (none: not installed).
    cli: Option<Value>,
    error: Option<String>,
    busy: bool,
    _poll: Option<Task<()>>,
}

impl Onboarding {
    pub fn new(store: Entity<Store>, cx: &mut Context<Self>) -> Self {
        cx.observe(&store, |_, _, cx| cx.notify()).detach();
        let seen = Prefs::get(cx).opening_seen;
        let mut this = Self {
            store,
            step: if seen { Step::Connect } else { Step::Opening },
            dir: 1.,
            orbit: cx.new(|cx| {
                let mut orbit = Orbit::opening(false, true, cx);
                if seen {
                    orbit.dim(DIMMED, cx);
                }
                orbit
            }),
            mark: cx.new(|cx| Mark::new(false, cx)),
            words_ms: WORDS_SOON_MS,
            installing: HashSet::new(),
            cli: None,
            error: None,
            busy: false,
            _poll: None,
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
                if let Ok(Ok(v)) = got {
                    this.cli = Some(v);
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn go(&mut self, step: Step, cx: &mut Context<Self>) {
        let order = |s: Step| s as i32;
        self.dir = if order(step) >= order(self.step) { 1. } else { -1. };
        self.step = step;
        if step == Step::Opening {
            self.mark = cx.new(|cx| Mark::new(true, cx));
            self.words_ms = WORDS_DRAWN_MS;
        } else {
            Prefs::update(cx, |p| p.opening_seen = true);
        }
        let shown = if step == Step::Opening { 1. } else { DIMMED };
        self.orbit.update(cx, |o, cx| o.dim(shown, cx));
        cx.notify();
    }

    fn install(&mut self, cli: &'static str, cx: &mut Context<Self>) {
        self.installing.insert(cli);
        self.error = None;
        let sent = self.store.update(cx, |s, cx| {
            s.write(Method::Post, format!("/api/cli/{cli}/install"), json!({}), cx)
        });
        cx.spawn(async move |this, cx| {
            let ok = sent.await.is_some();
            let _ = this.update(cx, |this, cx| {
                this.installing.remove(cli);
                if !ok {
                    this.error = Some(t!("common.loadFailed").into_owned());
                }
                this.read_cli(cx);
                this.store.update(cx, |s, cx| s.load(cx));
            });
        })
        .detach();
    }

    fn sign_in(&mut self, account: String, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        self.error = None;
        cx.spawn(async move |this, cx| {
            let path = format!("/api/accounts/{account}/login");
            let got = runtime::spawn(async move { http.post::<_, Value>(&path, &json!({})).await }).await;
            let _ = this.update(cx, |this, cx| {
                match got {
                    Ok(Ok(v)) => {
                        if let Some(url) = v["url"].as_str() {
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

    /// "Set up later": a general agent on the AI the Builder would use, then the app.
    fn later(&mut self, cx: &mut Context<Self>) {
        if self.busy {
            return;
        }
        self.busy = true;
        let model = crate::screens::builder::builder_model(&self.store.read(cx).models)
            .unwrap_or_else(|| FALLBACK_MODEL.into());
        let body = json!({
            "projectId": null, "name": t!("firstRun.defaultName"), "title": "", "instructions": GENERAL,
            "model": model, "accountId": null, "effort": null,
        });
        let sent = self
            .store
            .update(cx, |s, cx| s.write(Method::Post, "/api/agents".to_string(), body, cx));
        cx.spawn(async move |this, cx| {
            let ok = sent.await.is_some();
            let _ = this.update(cx, |this, cx| {
                this.busy = false;
                if ok {
                    cx.emit(OnboardingEvent::Navigate(Route::Home { project_id: None }));
                } else {
                    this.error = Some(t!("common.loadFailed").into_owned());
                }
                cx.notify();
            });
        })
        .detach();
    }

    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let opening = self.step == Step::Opening;
        let body = match self.step {
            Step::Opening => self.opening(p, cx),
            Step::Connect => self.connect(p, window, cx),
            Step::Agent => self.agent(p, cx),
        };
        // The steps sit on an opaque card over the dimmed orbits; the opening stands on the orbits themselves (and
        // doesn't slide: it carries on from the splash).
        let body = if opening {
            body
        } else {
            motion::slide_in(
                div()
                    .w_full()
                    .max_w(px(CARD_W))
                    .p(px(space::X8))
                    .rounded(px(theme::tokens::RADIUS_SHEET))
                    .bg(p.bg_surface)
                    .border_1()
                    .border_color(p.border)
                    .shadow_lg()
                    .child(body),
                SharedString::from(format!("onboarding-{:?}", self.step)),
                motion::SLIDE_MS,
                24. * self.dir,
            )
        };
        div()
            .id("onboarding")
            .relative()
            .size_full()
            .bg(p.bg_canvas)
            .overflow_hidden()
            .child(div().absolute().inset_0().child(self.orbit.clone()))
            .child(
                div()
                    .absolute()
                    .inset_0()
                    .flex()
                    .items_center()
                    .justify_center()
                    .when(!opening, |d| d.px(px(space::X6)))
                    .child(body),
            )
            .child(self.band(p, cx))
            .into_any_element()
    }

    /// Over the steps: the mark and name, where you are (a pill per step, the current one long), "Set up later".
    /// Over the opening: only "Skip", once the words are in.
    fn band(&self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let band = div()
            .absolute()
            .top_0()
            .left_0()
            .right_0()
            .h(px(BAND_H))
            .px(px(space::X6))
            .flex()
            .items_center();
        if self.step == Step::Opening {
            return band
                .justify_end()
                .child(motion::enter_after(
                    div().child(
                        Button::new("opening-skip", t!("firstRun.skip").into_owned())
                            .variant(Variant::Ghost)
                            .on_click(cx.listener(|this, _, _, cx| this.go(Step::Connect, cx))),
                    ),
                    "opening-skip",
                    self.words_ms + 600,
                    motion::RISE_MS,
                    0.,
                ))
                .into_any_element();
        }
        let at = if self.step == Step::Connect { 0 } else { 1 };
        let label = [t!("firstRun.steps.connect"), t!("firstRun.steps.agent")][at].clone();
        let pill = |i: usize| {
            let current = i == at;
            let pill = div()
                .h(px(4.))
                .w(px(12.))
                .rounded_full()
                .bg(if i <= at { p.accent } else { p.border_strong });
            if current {
                pill.with_animation(
                    SharedString::from(format!("onboarding-pill-{at}")),
                    Animation::new(motion::ms(motion::SLIDE_MS)).with_easing(ease_out_quint()),
                    |el, t| el.w(px(12. + 16. * t)),
                )
                .into_any_element()
            } else {
                pill.into_any_element()
            }
        };
        band.child(
            div()
                .flex_1()
                .flex()
                .items_center()
                .gap(px(space::X2))
                .child(svg().path(assets::LOGO).size(px(18.)).text_color(p.text))
                .child(
                    div()
                        .font_weight(FontWeight::SEMIBOLD)
                        .child(t!("firstRun.brand").into_owned()),
                ),
        )
        .child(
            div()
                .flex()
                .items_center()
                .gap(px(space::X3))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X1_5))
                        .child(pill(0))
                        .child(pill(1)),
                )
                .child(
                    div()
                        .type_size(TypeScale::Body)
                        .text_color(p.text_muted)
                        .child(label.into_owned()),
                ),
        )
        .child(
            div().flex_1().flex().justify_end().child(
                Button::new("onboarding-later", t!("firstRun.later").into_owned())
                    .variant(Variant::Ghost)
                    .disabled(self.busy)
                    .on_click(cx.listener(|this, _, _, cx| this.later(cx))),
            ),
        )
        .into_any_element()
    }

    /// The opening: the splash's mark, where the splash left it, with the agents landing on its orbits; then one line,
    /// what happens next, and on.
    fn opening(&mut self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let words_ms = self.words_ms;
        let words = |el: Div, key: &'static str, delay: u64| {
            motion::enter_after(el, key, words_ms + delay, motion::RISE_MS, 12.)
        };
        let under = div()
            .flex()
            .flex_col()
            .items_center()
            .text_center()
            .child(words(
                div()
                    .mt(px(space::X10))
                    .type_step(TypeScale::Display)
                    .child(t!("firstRun.openingTitle").into_owned()),
                "opening-title",
                0,
            ))
            .child(words(
                div()
                    .mt(px(space::X2_5))
                    .type_step(TypeScale::Lead)
                    .font_weight(FontWeight::NORMAL)
                    .text_color(p.text_secondary)
                    .child(t!("firstRun.openingLede").into_owned()),
                "opening-lede",
                120,
            ))
            .child(words(
                div().mt(px(space::X8)).child(
                    Button::new("opening-go", t!("firstRun.continue").into_owned())
                        .trailing(IconName::ArrowRight)
                        .variant(Variant::Primary)
                        .size(Size::Lg)
                        .on_click(cx.listener(|this, _, _, cx| this.go(Step::Connect, cx))),
                ),
                "opening-go",
                260,
            ));
        crate::ui::mark::centred(self.mark.clone(), crate::app::SPLASH_MARK, under).into_any_element()
    }

    /// A step's foot, under a hairline: a quiet way aside on the left, back and the step's main move on the right.
    fn foot(
        &self,
        aside: AnyElement,
        back: Option<(String, Step)>,
        main: AnyElement,
        p: &Palette,
        cx: &mut Context<Self>,
    ) -> Div {
        div()
            .flex()
            .items_center()
            .gap(px(space::X2))
            .pt(px(space::X5))
            .border_t_1()
            .border_color(p.border)
            .child(aside)
            .child(div().flex_1())
            .when_some(back, |d, (label, to)| {
                d.child(
                    Button::new("onboarding-back", label)
                        .variant(Variant::Ghost)
                        .on_click(cx.listener(move |this, _, _, cx| this.go(to, cx))),
                )
            })
            .child(main)
    }

    fn connect(&mut self, p: &Palette, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let store = self.store.read(cx);
        let looking = !store.loaded;
        let ready = crate::screens::builder::builder_model(&store.models).is_some();
        let account = |provider: &str| {
            store
                .accounts
                .iter()
                .find(|a| a.provider == provider && a.is_default)
                .cloned()
        };
        let (claude, codex) = (account("claude"), account("codex"));
        let rows = vec![
            self.subscription("claude", "claude", claude, p, window, cx),
            self.subscription("codex", "codex", codex, p, window, cx),
            self.antigravity(p, cx),
        ];
        let main = if looking && !ready {
            div()
                .type_size(TypeScale::Body)
                .text_color(p.text_muted)
                .child(t!("firstRun.looking").into_owned())
                .into_any_element()
        } else {
            Button::new("onboarding-continue", t!("firstRun.continue").into_owned())
                .trailing(IconName::ArrowRight)
                .variant(Variant::Primary)
                .disabled(!ready)
                .on_click(cx.listener(|this, _, _, cx| this.go(Step::Agent, cx)))
                .into_any_element()
        };
        let aside = Button::new("onboarding-other", t!("firstRun.otherAi").into_owned())
            .variant(Variant::Ghost)
            .on_click(cx.listener(|_, _, _, cx| {
                cx.emit(OnboardingEvent::Navigate(Route::Settings {
                    section: Section::Providers,
                }))
            }))
            .into_any_element();
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .child(heading(
                t!("firstRun.connectTitle").into_owned(),
                t!("firstRun.connectLede").into_owned(),
                p,
            ))
            .child(div().flex().flex_col().gap(px(space::X1)).mx(px(-space::X3)).children(
                rows.into_iter().enumerate().map(|(i, r)| {
                    motion::enter_after(
                        div().child(r),
                        SharedString::from(format!("engine-row-{i}")),
                        120 + STAGGER_MS * i as u64,
                        motion::RISE_MS,
                        8.,
                    )
                }),
            ))
            .when_some(self.error.clone(), |d, e| {
                d.child(div().type_size(TypeScale::Body).text_color(p.danger).child(e))
            })
            .child(self.foot(
                aside,
                Some((t!("firstRun.back").into_owned(), Step::Opening)),
                main,
                p,
                cx,
            ))
            .into_any_element()
    }

    /// Claude or ChatGPT: install the CLI, then sign in to the subscription on the provider's page.
    fn subscription(
        &mut self,
        provider: &'static str,
        cli: &'static str,
        account: Option<crate::net::types::ProviderAccount>,
        p: &Palette,
        _window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let installing = self.installing.contains(cli);
        let state = match &account {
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
        let action: AnyElement = match state {
            "ready" => done_check(provider, p),
            "missing" => Button::new(
                SharedString::from(format!("install-{cli}")),
                t!("providers.install").into_owned(),
            )
            .icon(IconName::ArrowUp)
            .variant(Variant::Secondary)
            .size(Size::Sm)
            .disabled(installing)
            .on_click(cx.listener(move |this, _, _, cx| this.install(cli, cx)))
            .into_any_element(),
            "signedOut" | "signingIn" => {
                let id = account.as_ref().map(|a| a.id.clone()).unwrap_or_default();
                Button::new(
                    SharedString::from(format!("signin-{provider}")),
                    t!("accounts.signIn").into_owned(),
                )
                .variant(Variant::Secondary)
                .size(Size::Sm)
                .disabled(state == "signingIn")
                .on_click(cx.listener(move |this, _, _, cx| this.sign_in(id.clone(), cx)))
                .into_any_element()
            }
            _ => crate::ui::skeleton::line(format!("engine-{provider}-sk"), 0.2, _window, cx),
        };
        engine_line(
            provider,
            t!(format!("firstRun.engines.{provider}")).into_owned(),
            status,
            state == "ready",
            action,
            p,
        )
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
            (None, _) => "reading",
            (Some(c), _) if c["version"].is_string() => "terminal",
            _ => "missing",
        };
        let status = if installing {
            t!("firstRun.installing")
        } else {
            t!(format!("firstRun.engineState.{state}"))
        }
        .into_owned();
        let action: AnyElement = match state {
            "ready" => done_check("antigravity", p),
            "missing" => Button::new("install-antigravity", t!("providers.install").into_owned())
                .icon(IconName::ArrowUp)
                .variant(Variant::Secondary)
                .size(Size::Sm)
                .disabled(installing)
                .on_click(cx.listener(|this, _, _, cx| this.install("antigravity", cx)))
                .into_any_element(),
            "terminal" => div()
                .flex()
                .items_center()
                .gap(px(space::X2))
                .child(
                    div()
                        .px(px(space::X1_5))
                        .rounded(px(crate::theme::tokens::RADIUS_TAG))
                        .bg(p.bg_control)
                        .font_family(crate::ui::code::MONO)
                        .type_size(TypeScale::Small)
                        .child("agy"),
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
                .into_any_element(),
            _ => div().into_any_element(),
        };
        engine_line(
            "antigravity",
            t!("firstRun.engines.antigravity").into_owned(),
            status,
            state == "ready",
            action,
            p,
        )
    }

    /// "Your first agent": made in the app's Builder (it proposes the agent or a team; "build it myself" is there).
    fn agent(&mut self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let ready = crate::screens::builder::builder_model(&self.store.read(cx).models).is_some();
        let how = [
            t!("firstRun.howSay"),
            t!("firstRun.howPropose"),
            t!("firstRun.howReview"),
        ];
        let mut steps = div().flex().flex_wrap().items_center().gap(px(space::X3));
        for (i, s) in how.into_iter().enumerate() {
            if i > 0 {
                steps = steps.child(div().w(px(16.)).h(px(1.)).bg(p.border_strong));
            }
            steps = steps.child(motion::enter_after(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .type_size(TypeScale::Body)
                    .text_color(p.text_secondary)
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .justify_center()
                            .size(px(20.))
                            .rounded_full()
                            .bg(p.bg_control)
                            .type_size(TypeScale::Label)
                            .font_weight(FontWeight::SEMIBOLD)
                            .child((i + 1).to_string()),
                    )
                    .child(s.into_owned()),
                SharedString::from(format!("how-{i}")),
                160 + STAGGER_MS * i as u64,
                motion::RISE_MS,
                6.,
            ));
        }
        let main = Button::new("onboarding-create", t!("firstRun.createAgent").into_owned())
            .trailing(IconName::ArrowRight)
            .variant(Variant::Primary)
            .disabled(!ready)
            .on_click(cx.listener(|_, _, _, cx| {
                Prefs::update(cx, |p| p.first_agent_pending = true);
                cx.emit(OnboardingEvent::Navigate(Route::Builder { project_id: None }))
            }))
            .into_any_element();
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .child(
                div()
                    .flex()
                    .items_start()
                    .gap(px(space::X4))
                    .child(motion::enter_after(
                        div().flex_none().child(AgentFace::new("first-agent-face", 0).size(48.)),
                        "first-agent-face",
                        80,
                        motion::RISE_MS,
                        10.,
                    ))
                    .child(heading(
                        t!("firstRun.agentTitle").into_owned(),
                        t!("firstRun.agentLede").into_owned(),
                        p,
                    )),
            )
            .child(steps)
            .child(self.foot(
                div().into_any_element(),
                Some((t!("firstRun.back").into_owned(), Step::Connect)),
                main,
                p,
                cx,
            ))
            .into_any_element()
    }
}

/// A step's title and the line under it.
fn heading(title: String, lede: String, p: &Palette) -> Div {
    div()
        .flex()
        .flex_col()
        .flex_1()
        .min_w_0()
        .gap(px(space::X2))
        .child(div().type_step(TypeScale::Display).child(title))
        .child(
            div()
                .type_step(TypeScale::Lead)
                .font_weight(FontWeight::NORMAL)
                .text_color(p.text_secondary)
                .child(lede),
        )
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
