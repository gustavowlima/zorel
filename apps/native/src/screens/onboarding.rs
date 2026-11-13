// The first run (apps/web/src/features/first-run.tsx, first-run-connect.tsx; spec 015): in Zorel you always talk to
// agents, so the person makes their first one before anything else, over the orbits of Zorel's mark. The opening
// (once, skippable) shows the mark; then connecting an AI (Claude, ChatGPT, Gemini: found, installed from the
// official source or signed in from here; other AIs in Providers); then the first agent, made in the app's Builder.
// "Set up later" makes a general agent instead. Once the first agent exists, a ready screen says how to go on.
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
        motion,
        orbit::Orbit,
        space,
    },
};

/// The general agent "Set up later" makes (plain instructions; everything changes later on its page).
const GENERAL: &str = "You help me with whatever I ask. Understand the request first, ask when something important is unclear, keep answers short, and tell me what you did.";
const FALLBACK_MODEL: &str = "claude-cli/sonnet";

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
            orbit: cx.new(Orbit::new),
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
        if step != Step::Opening {
            Prefs::update(cx, |p| p.opening_seen = true);
        }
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
        let body = match self.step {
            Step::Opening => self.opening(p, cx),
            Step::Connect => self.connect(p, window, cx),
            Step::Agent => self.agent(p, cx),
        };
        let steps = (self.step != Step::Opening).then(|| {
            let at = if self.step == Step::Connect { 0 } else { 1 };
            div().flex().items_center().gap(px(space::X3)).children(
                [t!("firstRun.steps.connect"), t!("firstRun.steps.agent")]
                    .into_iter()
                    .enumerate()
                    .map(|(i, s)| {
                        let on = i == at;
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X2))
                            .child(
                                div()
                                    .w(px(if on { 28. } else { 12. }))
                                    .h(px(4.))
                                    .rounded_full()
                                    .bg(if on { p.accent } else { p.border_strong }),
                            )
                            .when(on, |d| {
                                d.child(div().text_sm().text_color(p.text_muted).child(s.into_owned()))
                            })
                    }),
            )
        });
        div()
            .id("onboarding")
            .relative()
            .size_full()
            .bg(p.bg_canvas)
            .overflow_hidden()
            .child(div().absolute().inset_0().child(self.orbit.clone()))
            .child(
                div()
                    .relative()
                    .size_full()
                    .flex()
                    .flex_col()
                    .items_center()
                    .justify_center()
                    .px(px(space::X6))
                    .gap(px(space::X6))
                    .children(steps)
                    .child(motion::slide_in(
                        div().w_full().max_w(px(600.)).child(body),
                        SharedString::from(format!("onboarding-{:?}", self.step)),
                        motion::SLIDE_MS,
                        24. * self.dir,
                    )),
            )
            .into_any_element()
    }

    /// The opening: the mark, the name, one line, and on.
    fn opening(&mut self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        div()
            .flex()
            .flex_col()
            .items_center()
            .gap(px(space::X5))
            .text_center()
            .child(motion::enter(
                div()
                    .flex()
                    .items_center()
                    .justify_center()
                    .size(px(72.))
                    .rounded(px(22.))
                    .bg(p.bg_surface)
                    .border_1()
                    .border_color(p.border)
                    .child(svg().path(assets::LOGO).size(px(40.)).text_color(p.text)),
                "opening-mark",
                700,
                12.,
            ))
            .child(
                div()
                    .text_size(px(40.))
                    .font_weight(FontWeight::SEMIBOLD)
                    .child(t!("firstRun.brand").into_owned()),
            )
            .child(
                div()
                    .text_size(px(17.))
                    .text_color(p.text_secondary)
                    .max_w(px(420.))
                    .child(t!("firstRun.opening").into_owned()),
            )
            .child(
                Button::new("opening-go", t!("firstRun.continue").into_owned())
                    .icon(IconName::ArrowRight)
                    .variant(Variant::Primary)
                    .on_click(cx.listener(|this, _, _, cx| this.go(Step::Connect, cx))),
            )
            .into_any_element()
    }

    /// The step's foot: back, and "Set up later".
    fn foot(&self, back: Option<(String, Step)>, cx: &mut Context<Self>) -> Div {
        div()
            .flex()
            .items_center()
            .justify_between()
            .child(match back {
                Some((label, to)) => Button::new("onboarding-back", label)
                    .icon(IconName::ChevronLeft)
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .on_click(cx.listener(move |this, _, _, cx| this.go(to, cx)))
                    .into_any_element(),
                None => div().into_any_element(),
            })
            .child(
                Button::new("onboarding-later", t!("firstRun.later").into_owned())
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .disabled(self.busy)
                    .on_click(cx.listener(|this, _, _, cx| this.later(cx))),
            )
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
        let card = div()
            .flex()
            .flex_col()
            .rounded(px(theme::tokens::RADIUS_CARD))
            .border_1()
            .border_color(p.border)
            .bg(p.bg_surface)
            .shadow_lg()
            .children(rows.into_iter().enumerate().map(|(i, r)| {
                div()
                    .when(i > 0, |d| {
                        d.border_t_1().border_color(crate::screens::settings::divider(p))
                    })
                    .child(r)
            }));
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X2))
                    .child(
                        div()
                            .text_size(px(30.))
                            .font_weight(FontWeight::SEMIBOLD)
                            .child(t!("firstRun.connectTitle").into_owned()),
                    )
                    .child(
                        div()
                            .text_color(p.text_muted)
                            .child(t!("firstRun.connectLede").into_owned()),
                    ),
            )
            .child(card)
            .when_some(self.error.clone(), |d, e| {
                d.child(div().text_sm().text_color(p.danger).child(e))
            })
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .child(
                        Button::new("onboarding-other", t!("firstRun.otherAi").into_owned())
                            .icon(IconName::KeyRound)
                            .variant(Variant::Ghost)
                            .on_click(cx.listener(|_, _, _, cx| {
                                cx.emit(OnboardingEvent::Navigate(Route::Settings {
                                    section: Section::Providers,
                                }))
                            })),
                    )
                    .child(if ready {
                        Button::new("onboarding-continue", t!("firstRun.continue").into_owned())
                            .icon(IconName::ArrowRight)
                            .variant(Variant::Primary)
                            .on_click(cx.listener(|this, _, _, cx| this.go(Step::Agent, cx)))
                            .into_any_element()
                    } else if looking {
                        div()
                            .text_sm()
                            .text_color(p.text_muted)
                            .child(t!("firstRun.looking").into_owned())
                            .into_any_element()
                    } else {
                        div().into_any_element()
                    }),
            )
            .child(self.foot(Some((t!("firstRun.replay").into_owned(), Step::Opening)), cx))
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
            "ready" => icon(IconName::Check, 16.).text_color(p.success).into_any_element(),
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
            "ready" => icon(IconName::Check, 16.).text_color(p.success).into_any_element(),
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
                        .rounded(px(4.))
                        .bg(p.bg_control)
                        .font_family(crate::ui::code::MONO)
                        .text_xs()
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
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X2))
                    .child(
                        div()
                            .text_size(px(30.))
                            .font_weight(FontWeight::SEMIBOLD)
                            .child(t!("firstRun.agentTitle").into_owned()),
                    )
                    .child(
                        div()
                            .text_color(p.text_muted)
                            .child(t!("firstRun.agentLede").into_owned()),
                    ),
            )
            .child(
                div()
                    .flex()
                    .flex_wrap()
                    .gap_x(px(space::X4))
                    .gap_y(px(space::X1))
                    .children(how.into_iter().enumerate().map(|(i, s)| {
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X2))
                            .text_sm()
                            .text_color(p.text_muted)
                            .child(
                                div()
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .size(px(18.))
                                    .rounded_full()
                                    .bg(p.bg_control)
                                    .text_xs()
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .text_color(p.text_secondary)
                                    .child((i + 1).to_string()),
                            )
                            .child(s.into_owned())
                    })),
            )
            .child(
                div().flex().child(
                    Button::new("onboarding-create", t!("firstRun.createAgent").into_owned())
                        .icon(IconName::ArrowRight)
                        .variant(Variant::Primary)
                        .disabled(!ready)
                        .on_click(cx.listener(|_, _, _, cx| {
                            Prefs::update(cx, |p| p.first_agent_pending = true);
                            cx.emit(OnboardingEvent::Navigate(Route::Builder { project_id: None }))
                        })),
                ),
            )
            .child(self.foot(Some((t!("firstRun.back").into_owned(), Step::Connect)), cx))
            .into_any_element()
    }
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
        .px(px(space::X4))
        .py(px(space::X3))
        .child(brand::tile(mark, &name, assets::provider_tint(mark.unwrap_or("")), 28.))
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
                        .text_sm()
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
        .child(motion::enter(
            div().child(AgentFace::new("ready-face", tone).size(64.)),
            "ready-face",
            700,
            16.,
        ))
        .child(
            div()
                .flex()
                .flex_col()
                .items_center()
                .gap(px(space::X2))
                .max_w(px(520.))
                .child(
                    div()
                        .text_size(px(30.))
                        .font_weight(FontWeight::SEMIBOLD)
                        .child(t!("firstRun.readyTitle", name = agent.name).into_owned()),
                )
                .child(
                    div()
                        .text_size(px(16.))
                        .text_color(p.text_secondary)
                        .child(t!("firstRun.readyLede").into_owned()),
                ),
        )
        .child(
            div()
                .flex()
                .gap(px(space::X2))
                .child(
                    Button::new("ready-start", t!("firstRun.readyStart").into_owned())
                        .variant(Variant::Primary)
                        .on_click(done(Route::Home { project_id: None })),
                )
                .child(
                    Button::new("ready-more", t!("firstRun.readyMore").into_owned())
                        .variant(Variant::Ghost)
                        .on_click(done(Route::Builder { project_id: None })),
                ),
        )
        .child(
            div()
                .flex()
                .flex_wrap()
                .justify_center()
                .gap_x(px(space::X8))
                .gap_y(px(space::X2))
                .pt(px(space::X6))
                .border_t_1()
                .border_color(p.border)
                .text_sm()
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
                                .rounded(px(4.))
                                .border_1()
                                .border_color(p.border_strong)
                                .text_xs()
                                .text_color(p.text_muted)
                                .child("⌘K"),
                        )
                        .child(t!("firstRun.readyTipSearch").into_owned()),
                ),
        )
        .into_any_element()
}
