// The model picker (the web app's src/features/model-picker.tsx, prototype "Choose model"): the composer's model as a
// quiet button (the provider's mark, the model's name, the account when there are several); it opens a float with a
// rail of accounts and providers, the selected one's models (or a search across all of them), a field for any model
// id on API providers, and, for engines that reason, the level as a segmented choice. Picking closes it.
// The default is the answering agent's own model and account (`set_agent`): the button names it and the list checks it.
// Another model overrides it for this chat only; then the float's foot offers "Use <agent>'s model" to go back (owner,
// 2026-11-17: no "Automatic" choice). Backups are the agent's or Settings' list, not this choice. The level is a
// developer's choice (Settings › Developer tools).
// The selected account's limit windows sit under its header (the usage popover's rows, sidebar_foot::limit_windows).
use std::rc::Rc;

use gpui_kit::{
    assets::IconName,
    component::{
        input::{Input, InputEvent, InputState},
        popover::{Popover, PopoverState},
    },
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;

use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    assets::provider_mark,
    labels::{model_name, provider_label, split_model},
    net::types::{Agent, ModelInfo, ModelInfoKind, ProviderAccount},
    state::store::Store,
    theme::{self, tokens},
    ui::{
        button::{Button, Size, Variant},
        dialog::field,
        icon::{self, icon},
        layout, motion,
        segmented::{self, Segmented},
        space,
    },
};

const DEFAULT_MODEL: &str = "claude-cli/sonnet";

#[derive(Clone, Debug, PartialEq)]
pub struct ModelChoice {
    pub model: String,
    pub account_id: Option<String>,
    pub effort: Option<String>,
}

impl Default for ModelChoice {
    fn default() -> Self {
        Self {
            model: DEFAULT_MODEL.to_string(),
            account_id: None,
            effort: None,
        }
    }
}

impl ModelChoice {
    /// An agent's own model, account and level.
    pub fn of(agent: &Agent) -> Self {
        Self {
            model: agent.model.clone(),
            account_id: agent.account_id.clone(),
            effort: agent.effort.map(|e| e.to_string()),
        }
    }
}

pub type OnChange = Rc<dyn Fn(ModelChoice, &mut Window, &mut App) + 'static>;

/// "Sign in / Set up" for a provider that is not set up: the provider's page id in Settings.
pub type OnSetUp = Rc<dyn Fn(&'static str, &mut Window, &mut App) + 'static>;

const EFFORT_PROVIDERS: [&str; 2] = ["claude-cli", "codex-cli"];
const EFFORTS: [&str; 5] = ["default", "low", "medium", "high", "max"];
const LOCAL: [&str; 2] = ["ollama", "lmstudio"];
const ACP: [&str; 3] = ["gemini-cli", "opencode", "antigravity"];

#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind {
    Subscription,
    Api,
    Local,
    Agent,
}

/// One button on the rail: a subscription account, an API provider, a local server or an agent CLI.
#[derive(Clone, Debug)]
struct Entry {
    key: String,
    provider: String,
    label: String,
    kind: Kind,
    account: Option<ProviderAccount>,
    /// The account's initial when a provider has several.
    badge: Option<String>,
    available: bool,
    models: Vec<String>,
}

/// The rail, in the web's order: Claude and Codex accounts, then API providers (a twin of a subscription only when it
/// has a key; a local server only while running), then the agent CLIs that are installed.
fn entries(accounts: &[ProviderAccount], models: &[ModelInfo]) -> Vec<Entry> {
    let names_of = |provider: &str| -> Vec<String> {
        models
            .iter()
            .filter(|m| m.provider == provider && !m.id.ends_with('…'))
            .map(|m| split_model(&m.id).1.to_string())
            .collect()
    };
    let available = |provider: &str| models.iter().any(|m| m.provider == provider && m.available);
    let mut out = Vec::new();
    for (provider, account_provider) in [("claude-cli", "claude"), ("codex-cli", "codex")] {
        let mine: Vec<&ProviderAccount> = accounts.iter().filter(|a| a.provider == account_provider).collect();
        let info = models.iter().any(|m| m.provider == provider);
        if mine.is_empty() && !info {
            continue;
        }
        if mine.is_empty() {
            out.push(Entry {
                key: provider.into(),
                provider: provider.into(),
                label: provider_label(provider),
                kind: Kind::Subscription,
                account: None,
                badge: None,
                available: available(provider),
                models: names_of(provider),
            });
            continue;
        }
        for a in &mine {
            out.push(Entry {
                key: a.id.clone(),
                provider: provider.into(),
                label: a.label.clone(),
                kind: Kind::Subscription,
                account: Some((*a).clone()),
                badge: (mine.len() > 1).then(|| a.label.trim().chars().take(1).collect::<String>().to_uppercase()),
                available: a.logged_in && a.limited_until.is_none(),
                models: names_of(provider),
            });
        }
    }
    let mut apis: Vec<&str> = Vec::new();
    for m in models.iter().filter(|m| matches!(m.kind, ModelInfoKind::Api)) {
        if !apis.contains(&m.provider.as_str()) {
            apis.push(&m.provider);
        }
    }
    for provider in apis {
        let up = available(provider);
        let twin = match provider {
            "anthropic" => Some("claude-cli"),
            "openai" => Some("codex-cli"),
            _ => None,
        };
        if !up && twin.is_some_and(|t| out.iter().any(|e| e.provider == t)) {
            continue;
        }
        if !up && LOCAL.contains(&provider) {
            continue;
        }
        out.push(Entry {
            key: provider.into(),
            provider: provider.into(),
            label: provider_label(provider),
            kind: if LOCAL.contains(&provider) {
                Kind::Local
            } else {
                Kind::Api
            },
            account: None,
            badge: None,
            available: up,
            models: names_of(provider),
        });
    }
    for provider in ACP.into_iter().filter(|p| available(p)) {
        out.push(Entry {
            key: provider.into(),
            provider: provider.into(),
            label: provider_label(provider),
            kind: Kind::Agent,
            account: None,
            badge: None,
            available: true,
            models: names_of(provider),
        });
    }
    out
}

/// The entry a choice belongs to: its account, else the provider's default account, else the provider.
/// Whether two choices are the same model on the same account; no account is the provider's default one, so they're
/// compared by the account entry each lands on (`entry`).
fn same_choice(a: &ModelChoice, b: &ModelChoice, entry: impl Fn(&ModelChoice) -> Option<usize>) -> bool {
    a.model == b.model && (a.account_id == b.account_id || entry(a) == entry(b))
}

fn entry_of(entries: &[Entry], v: &ModelChoice) -> Option<usize> {
    let provider = split_model(&v.model).0;
    let mine = |e: &&Entry| e.provider == provider;
    entries
        .iter()
        .position(|e| mine(&e) && e.account.as_ref().is_some_and(|a| Some(&a.id) == v.account_id.as_ref()))
        .or_else(|| {
            entries
                .iter()
                .position(|e| mine(&e) && e.account.as_ref().is_some_and(|a| a.is_default))
        })
        .or_else(|| entries.iter().position(|e| mine(&e)))
}

/// A model's line under its name: what the engine says, else the known families' notes.
fn note_of(id: &str, models: &[ModelInfo]) -> Option<String> {
    if let Some(note) = models.iter().find(|m| m.id == id).and_then(|m| m.note.clone()) {
        return Some(note);
    }
    let family = split_model(id).1;
    ["opus", "sonnet", "haiku", "default"]
        .contains(&family)
        .then(|| t!(format!("model.notes.{family}")).into_owned())
}

/// A model id anyone can type (`provider/model`).
fn valid_id(s: &str) -> bool {
    match s.split_once('/') {
        Some((p, m)) => {
            !p.is_empty()
                && p.chars().all(|c| c.is_ascii_lowercase() || c == '-')
                && !m.is_empty()
                && !m.contains(char::is_whitespace)
        }
        None => false,
    }
}

pub struct ModelPicker {
    store: Entity<Store>,
    value: ModelChoice,
    /// The rail's selection (an entry key); None: the current choice's.
    rail: Option<String>,
    query: Entity<InputState>,
    custom: Entity<InputState>,
    on_change: OnChange,
    /// What "Sign in / Set up" does (none: the button stays off, as where no page can be opened).
    set_up: Option<OnSetUp>,
    /// The entry the current choice belongs to (set when the list renders).
    current_key: Option<String>,
    /// Below the trigger (Home's box near the top) or above it (a chat's box at the bottom).
    above: bool,
    /// The answering agent's own choice and name: the default (none: no agent yet).
    agent: Option<(ModelChoice, String)>,
    _subscriptions: Vec<Subscription>,
}

impl ModelPicker {
    /// Makes "Sign in / Set up" act: the caller opens the provider's page (Settings › Providers).
    pub fn on_set_up(mut self, on_set_up: OnSetUp) -> Self {
        self.set_up = Some(on_set_up);
        self
    }

    pub fn new(
        store: Entity<Store>,
        above: bool,
        on_change: OnChange,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let query = cx.new(|cx| InputState::new(window, cx).placeholder(t!("model.search").into_owned()));
        let custom = cx.new(|cx| InputState::new(window, cx).placeholder(t!("model.customId").into_owned()));
        let subscriptions = vec![
            cx.subscribe(&query, |_, _, event: &InputEvent, cx| {
                if matches!(event, InputEvent::Change) {
                    cx.notify();
                }
            }),
            cx.observe(&store, |_, _, cx| cx.notify()),
        ];
        Self {
            store,
            value: ModelChoice::default(),
            rail: None,
            query,
            custom,
            on_change,
            set_up: None,
            above,
            current_key: None,
            agent: None,
            _subscriptions: subscriptions,
        }
    }

    /// The answering agent's own choice and name (the default); none while nobody answers yet.
    pub fn set_agent(&mut self, agent: Option<(ModelChoice, String)>, cx: &mut Context<Self>) {
        if self.agent != agent {
            self.agent = agent;
            cx.notify();
        }
    }

    /// The choice is not the agent's own model and account: the person overrode it for this chat. The effort isn't
    /// compared: it's a dev tool, shown apart.
    fn overridden(&self, entries: &[Entry]) -> bool {
        self.agent
            .as_ref()
            .is_some_and(|(c, _)| !same_choice(c, &self.value, |v| entry_of(entries, v)))
    }

    /// The choice shown (the owner's: Home's lead or pick, a chat's model).
    pub fn set_value(&mut self, value: ModelChoice, cx: &mut Context<Self>) {
        if self.value != value {
            self.value = value;
            cx.notify();
        }
    }

    fn change(
        &mut self,
        choice: ModelChoice,
        popover: &Entity<PopoverState>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.value = choice.clone();
        self.rail = None;
        self.query.update(cx, |q, cx| q.set_value("", window, cx));
        popover.update(cx, |s, cx| s.dismiss(window, cx));
        (self.on_change)(choice, window, cx);
        cx.notify();
    }

    fn pick(
        &mut self,
        entry: &Entry,
        model: &str,
        popover: &Entity<PopoverState>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let choice = ModelChoice {
            model: format!("{}/{model}", entry.provider),
            account_id: entry.account.as_ref().filter(|a| !a.is_default).map(|a| a.id.clone()),
            effort: EFFORT_PROVIDERS
                .contains(&entry.provider.as_str())
                .then(|| self.value.effort.clone())
                .flatten(),
        };
        self.change(choice, popover, window, cx);
    }

    fn body(&mut self, popover: Entity<PopoverState>, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let (accounts, models) = {
            let store = self.store.read(cx);
            (store.accounts.clone(), store.models.clone())
        };
        let entries = entries(&accounts, &models);
        let current = entry_of(&entries, &self.value);
        self.current_key = current.and_then(|ix| entries.get(ix)).map(|e| e.key.clone());
        let rail_ix = self
            .rail
            .as_ref()
            .and_then(|k| entries.iter().position(|e| &e.key == k))
            .or(current)
            .unwrap_or(0);
        let q = self.query.read(cx).value().trim().to_lowercase();
        let searching = !q.is_empty();

        let rail: Vec<AnyElement> = entries
            .iter()
            .enumerate()
            .map(|(i, e)| {
                let selected = !searching && i == rail_ix;
                let key = e.key.clone();
                let id = ElementId::from(format!("model-rail-{}", e.key));
                let pointer = motion::pointer(&id, window, cx);
                let lit = selected || pointer.read(cx).hovered;
                let bg = motion::color(
                    &id,
                    "bg",
                    if selected {
                        p.select
                    } else if lit {
                        p.bg_control_hover
                    } else {
                        Rgba {
                            a: 0.,
                            ..p.bg_control_hover
                        }
                    },
                    window,
                    cx,
                );
                let button = div()
                    .id(id.clone())
                    .role(Role::Tab)
                    .aria_label(e.label.clone())
                    .aria_selected(selected)
                    .relative()
                    .flex()
                    .flex_none()
                    .items_center()
                    .justify_center()
                    .size(px(tokens::CONTROL_H_LG))
                    .rounded(px(tokens::RADIUS_CONTROL))
                    .bg(bg)
                    .text_color(if lit { p.text } else { p.text_secondary })
                    .when(!e.available, |b| b.opacity(0.45))
                    .child(mark(&e.provider, 20., if lit { p.text } else { p.text_secondary }))
                    .when_some(e.badge.clone(), |b, badge| {
                        b.child(
                            div()
                                .absolute()
                                .bottom(px(2.))
                                .right(px(2.))
                                .size(px(18.))
                                .rounded_full()
                                .bg(p.bg_raised)
                                .border_1()
                                .border_color(p.border_strong)
                                .flex()
                                .items_center()
                                .justify_center()
                                .type_step(Step::Label)
                                .font_weight(FontWeight::SEMIBOLD)
                                .child(badge),
                        )
                    })
                    .on_click(cx.listener(move |this, _, window, cx| {
                        this.rail = Some(key.clone());
                        this.query.update(cx, |q, cx| q.set_value("", window, cx));
                        cx.notify();
                    }));
                motion::track(button, &pointer).into_any_element()
            })
            .collect();

        let pane: AnyElement = if searching {
            let mut rows: Vec<AnyElement> = Vec::new();
            for e in &entries {
                for m in e
                    .models
                    .iter()
                    .filter(|m| format!("{} {m}", e.label).to_lowercase().contains(&q))
                {
                    rows.push(self.option(e, m, Some(e.label.clone()), &popover, &models, window, cx));
                }
            }
            let typed = self.query.read(cx).value().trim().to_string();
            if valid_id(&typed) {
                let pop = popover.clone();
                let choice = ModelChoice {
                    model: typed.clone(),
                    account_id: None,
                    effort: None,
                };
                rows.push(
                    option_row(
                        "model-custom",
                        typed,
                        Some(t!("model.customHint").into_owned()),
                        false,
                        window,
                        cx,
                    )
                    .on_click(cx.listener(move |this, _, window, cx| this.change(choice.clone(), &pop, window, cx)))
                    .into_any_element(),
                );
            }
            if rows.is_empty() {
                rows.push(
                    div()
                        .px(px(space::X2_5))
                        .py(px(space::X3))
                        .text_color(p.text_muted)
                        .child(t!("model.noMatch").into_owned())
                        .into_any_element(),
                );
            }
            list(rows)
        } else if let Some(e) = entries.get(rail_ix).cloned() {
            self.pane(&e, &popover, &models, window, cx)
        } else {
            list(Vec::new())
        };

        let dev = crate::state::prefs::Prefs::get(cx).advanced;
        // Overridden: a quiet way back to the agent's own model, at the foot.
        let reset = self
            .agent
            .clone()
            .filter(|_| self.overridden(&entries))
            .map(|(choice, name)| {
                let pop = popover.clone();
                div()
                    .flex()
                    .flex_none()
                    .px(px(space::X2_5))
                    .py(px(space::X1_5))
                    .border_t_1()
                    .border_color(p.border)
                    .child(
                        Button::new("model-use-agent", t!("model.useAgentModel", name = name).into_owned())
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .on_click(
                                cx.listener(move |this, _, window, cx| this.change(choice.clone(), &pop, window, cx)),
                            ),
                    )
            });
        let effort = (dev && EFFORT_PROVIDERS.contains(&split_model(&self.value.model).0)).then(|| {
            let level = self.value.effort.clone().unwrap_or_else(|| "default".into());
            let selected = EFFORTS.iter().position(|e| *e == level).unwrap_or(0);
            let view = cx.entity().downgrade();
            let pick: segmented::OnPick = Rc::new(move |ix, window, cx| {
                let _ = view.update(cx, |this, cx| {
                    let mut choice = this.value.clone();
                    choice.effort = (ix > 0).then(|| EFFORTS[ix].to_string());
                    this.value = choice.clone();
                    (this.on_change)(choice, window, cx);
                    cx.notify();
                });
            });
            div()
                .flex()
                .flex_none()
                .items_center()
                .justify_between()
                .gap(px(space::X3))
                .px(px(space::X3))
                .py(px(space::X2_5))
                .border_t_1()
                .border_color(p.border)
                .child(
                    div()
                        .type_size(Step::Body)
                        .text_color(p.text_muted)
                        .child(t!("model.effort").into_owned()),
                )
                .child(Segmented::new(
                    "model-effort",
                    t!("model.effort").into_owned(),
                    EFFORTS
                        .iter()
                        .map(|e| t!(format!("model.effortLevel.{e}")).into_owned().into())
                        .collect(),
                    selected,
                    pick,
                ))
        });

        layout::panel("model-picker-panel", p)
            .p_0()
            .w(px(448.))
            .flex()
            .flex_col()
            .child(
                div()
                    .flex()
                    .h(px(400.))
                    .child(
                        div()
                            .id("model-rail")
                            .flex()
                            .flex_col()
                            .flex_none()
                            .items_center()
                            .gap(px(space::X1_5))
                            .w(px(60.))
                            .py(px(space::X2_5))
                            .border_r_1()
                            .border_color(p.border)
                            .overflow_y_scroll()
                            .role(Role::TabList)
                            .aria_label(t!("model.accounts").into_owned())
                            .children(rail)
                            .child(div().flex_1())
                            // ponytail: opens Settings › Providers once that screen exists.
                            .child(
                                Button::icon_only(
                                    "model-settings",
                                    IconName::Settings,
                                    t!("settings.providers").into_owned(),
                                )
                                .size(Size::Md)
                                .disabled(true),
                            ),
                    )
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .flex_1()
                            .min_w_0()
                            .gap(px(space::X2))
                            .p(px(space::X2_5))
                            .child(field(window, Input::new(&self.query).appearance(false)))
                            .child(pane),
                    ),
            )
            .children(reset)
            .children(effort)
            .into_any_element()
    }

    /// The selected entry: who it is, whether it works, its models, and a field for any id on an API provider.
    fn pane(
        &mut self,
        e: &Entry,
        popover: &Entity<PopoverState>,
        models: &[ModelInfo],
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let kind = match e.kind {
            Kind::Subscription => e
                .account
                .as_ref()
                .and_then(|a| a.identity.clone())
                .unwrap_or_else(|| t!("model.subscription").into_owned()),
            Kind::Local => t!("model.local").into_owned(),
            Kind::Agent => t!("model.agentCli").into_owned(),
            Kind::Api => t!("model.apiKey").into_owned(),
        };
        let limited = e.account.as_ref().is_some_and(|a| a.limited_until.is_some());
        // The account's limit windows (parity 3.18): the usage popover's rows, drawn by the same function.
        let limits: Vec<AnyElement> = e.account.as_ref().map_or_else(Vec::new, |account| {
            let windows = crate::screens::sidebar_foot::windows_of(account, crate::format::now_ms());
            crate::screens::sidebar_foot::limit_windows(account, &windows, p)
        });
        let rows: Vec<AnyElement> = if e.available || limited {
            e.models
                .clone()
                .iter()
                .map(|m| self.option(e, m, None, popover, models, window, cx))
                .collect()
        } else {
            Vec::new()
        };
        let custom = (e.available && e.kind != Kind::Subscription).then(|| {
            let (entry, pop) = (e.clone(), popover.clone());
            div()
                .flex()
                .flex_none()
                .items_center()
                .gap(px(space::X1_5))
                .child(
                    div()
                        .flex_1()
                        .child(field(window, Input::new(&self.custom).appearance(false))),
                )
                .child(
                    Button::new("model-use", t!("model.use").into_owned())
                        .size(Size::Sm)
                        .on_click(cx.listener(move |this, _, window, cx| {
                            let id = this.custom.read(cx).value().trim().to_string();
                            if !id.is_empty() {
                                this.custom.update(cx, |c, cx| c.set_value("", window, cx));
                                this.pick(&entry, &id, &pop, window, cx);
                            }
                        })),
                )
        });
        div()
            .flex()
            .flex_col()
            .flex_1()
            .min_h_0()
            .gap(px(space::X1_5))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .px(px(space::X2_5))
                    .pt(px(space::X1))
                    .child(mark(&e.provider, icon::SM, p.text))
                    .child(
                        div()
                            .truncate()
                            .font_weight(FontWeight::SEMIBOLD)
                            .child(e.label.clone()),
                    )
                    .child(
                        div()
                            .truncate()
                            .type_size(Step::Small)
                            .text_color(p.text_muted)
                            .child(kind),
                    ),
            )
            // Not set up (signed out, no key, server off): it says so; the setup lives in Settings › Providers.
            .when(!e.available && !limited, |c| {
                let signed_out = e.kind == Kind::Subscription;
                c.child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X2))
                        .px(px(space::X2_5))
                        .py(px(space::X1))
                        .type_size(Step::Body)
                        .child(
                            div().flex_1().text_color(p.text_muted).child(
                                t!(if signed_out {
                                    "model.signedOut"
                                } else {
                                    "model.unavailable"
                                })
                                .into_owned(),
                            ),
                        )
                        .child({
                            let set_up = self
                                .set_up
                                .clone()
                                .zip(crate::screens::settings::provider_page(&e.provider));
                            Button::new(
                                "model-setup",
                                t!(if signed_out { "model.signIn" } else { "model.setUp" }).into_owned(),
                            )
                            .size(Size::Sm)
                            .disabled(set_up.is_none())
                            .on_click(move |_, window, cx| {
                                if let Some((on_set_up, page)) = set_up.clone() {
                                    on_set_up(page, window, cx);
                                }
                            })
                        }),
                )
            })
            .when(!limits.is_empty(), |c| {
                c.child(
                    div()
                        .flex()
                        .flex_col()
                        .gap(px(space::X2))
                        .px(px(space::X2_5))
                        .py(px(space::X1))
                        .children(limits),
                )
            })
            .child(list(rows))
            .children(custom)
            .into_any_element()
    }

    #[allow(clippy::too_many_arguments)]
    fn option(
        &mut self,
        e: &Entry,
        model: &str,
        note: Option<String>,
        popover: &Entity<PopoverState>,
        models: &[ModelInfo],
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let id = format!("{}/{model}", e.provider);
        let selected = self.value.model == id && self.current_key.as_deref() == Some(e.key.as_str());
        let note = note.or_else(|| note_of(&id, models));
        let (entry, model, pop) = (e.clone(), model.to_string(), popover.clone());
        option_row(
            &format!("model-option-{}-{model}", e.key),
            model_name(&id, models),
            note,
            selected,
            window,
            cx,
        )
        .on_click(cx.listener(move |this, _, window, cx| this.pick(&entry, &model, &pop, window, cx)))
        .into_any_element()
    }
}

impl Render for ModelPicker {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl ModelPicker {
    /// The button's text: the model's name, and the account when its provider has several.
    fn label(&self, cx: &App) -> String {
        let store = self.store.read(cx);
        let (accounts, models) = (&store.accounts, &store.models);
        let provider = split_model(&self.value.model).0;
        let all = entries(accounts, models);
        let several = all.iter().filter(|e| e.provider == provider).count() > 1;
        let account = several
            .then(|| {
                entry_of(&all, &self.value)
                    .and_then(|ix| all.get(ix))
                    .map(|e| e.label.clone())
            })
            .flatten();
        match account {
            Some(a) => format!("{} · {a}", model_name(&self.value.model, models)),
            None => model_name(&self.value.model, models),
        }
    }

    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let (provider, _) = split_model(&self.value.model);
        let label = self.label(cx);
        let trigger = Button::new("model-trigger", label)
            // The prototype's pill: the control fill, 30 high, the provider's glyph in its own colour.
            .variant(Variant::Pill)
            .size(Size::Sm)
            .trailing(IconName::ChevronDown)
            .leading(glyph(provider, p))
            .name(t!("model.choose").into_owned());
        let picker = cx.entity();
        let popover = Popover::new("model-picker")
            .anchor(if self.above {
                Anchor::BottomRight
            } else {
                Anchor::TopRight
            })
            .offset(px(space::X1_5))
            .appearance(false)
            .trigger(trigger)
            .content(move |_, window, cx| {
                let popover = cx.entity();
                picker.update(cx, |p, cx| p.body(popover, window, cx))
            });
        div().flex().items_center().child(popover)
    }
}

/// A provider's tile (ui/brand: its colour, its logo in white), or a neutral box for one without a mark.
pub(crate) fn mark(provider: &str, size: f32, color: Rgba) -> AnyElement {
    match provider_mark(provider) {
        Some(path) => {
            let (bg, fg) = crate::assets::tile_colours(path);
            crate::ui::brand::tile_on(Some(path), provider, bg, fg, size)
        }
        None => icon(IconName::Box, size).text_color(color).into_any_element(),
    }
}

/// A provider's logo alone, in the provider's colour (Anthropic's from the theme), for the model pill.
fn glyph(provider: &str, p: &crate::theme::tokens::Palette) -> AnyElement {
    match provider_mark(provider) {
        Some(path) => {
            let color = if path == "providers/claude.svg" {
                p.provider_anthropic
            } else {
                rgb(crate::assets::provider_tint(path))
            };
            svg().path(path).size(px(icon::XS)).text_color(color).into_any_element()
        }
        None => icon(IconName::Box, icon::XS)
            .text_color(p.text_secondary)
            .into_any_element(),
    }
}

fn list(rows: Vec<AnyElement>) -> AnyElement {
    div()
        .id("model-list")
        .flex()
        .flex_col()
        .flex_1()
        .min_h_0()
        .gap(px(space::X0_5))
        .overflow_y_scroll()
        .children(rows)
        .into_any_element()
}

/// A model's row: name, its note under it, a check when chosen; the accent wash eases in on hover.
fn option_row(
    key: &str,
    title: String,
    note: Option<String>,
    selected: bool,
    window: &mut Window,
    cx: &mut App,
) -> Stateful<Div> {
    let p = theme::palette(window);
    let id = ElementId::from(key.to_string());
    let pointer = motion::pointer(&id, window, cx);
    let hovered = pointer.read(cx).hovered;
    let bg = motion::color(
        &id,
        "bg",
        if hovered {
            p.bg_control
        } else {
            motion::fade(p.bg_control, 0.)
        },
        window,
        cx,
    );
    let row = div()
        .id(id)
        .role(Role::ListBoxOption)
        .aria_selected(selected)
        .flex()
        .flex_none()
        .items_center()
        .gap(px(space::X2))
        .min_h(px(tokens::CONTROL_H))
        .px(px(space::X2_5))
        .py(px(space::X1_5))
        .rounded(px(tokens::RADIUS_ROW))
        .bg(bg)
        .text_color(if hovered || selected { p.text } else { p.text_secondary })
        .child(
            div()
                .flex()
                .flex_col()
                .flex_1()
                .min_w_0()
                .child(div().truncate().child(title))
                .when_some(note, |c, n| {
                    c.child(div().truncate().type_size(Step::Body).text_color(p.text_muted).child(n))
                }),
        )
        .when(selected, |r| {
            r.child(icon(IconName::Check, icon::MD).text_color(p.accent_text))
        });
    motion::track(row, &pointer)
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::rc::Rc;

    use gpui_kit::{AppContext as _, Entity, TestAppContext, WindowHandle, base::Root, test::TestWindowExt as _};
    use serde_json::json;

    use super::{ModelChoice, ModelPicker, OnChange, same_choice, valid_id};
    use crate::net::types::{ModelInfo, ProviderAccount};
    use crate::screens::agents::testing::{frame, host, store};
    use crate::state::{prefs::Prefs, store::Store};

    #[test]
    fn the_default_is_the_agents_model_on_its_account() {
        // Two accounts of one provider: "main" is the default (entry 0), "work" is entry 1.
        let entry = |c: &ModelChoice| match c.account_id.as_deref() {
            None | Some("main") => Some(0),
            Some(_) => Some(1),
        };
        let choice = |model: &str, account: Option<&str>| ModelChoice {
            model: model.into(),
            account_id: account.map(String::from),
            effort: None,
        };
        let agent = choice("claude/sonnet", None);
        assert!(same_choice(&agent, &choice("claude/sonnet", None), entry));
        assert!(
            same_choice(&agent, &choice("claude/sonnet", Some("main")), entry),
            "the default account, named"
        );
        assert!(!same_choice(&agent, &choice("claude/sonnet", Some("work")), entry));
        assert!(!same_choice(&agent, &choice("claude/opus", None), entry));
        let effort = ModelChoice {
            effort: Some("high".into()),
            ..choice("claude/sonnet", None)
        };
        assert!(
            same_choice(&agent, &effort, entry),
            "the effort is a dev tool, shown apart"
        );
    }

    #[test]
    fn any_provider_slash_model_is_an_id() {
        assert!(valid_id("openrouter/meta/llama-4"));
        assert!(valid_id("anthropic/claude-x"));
        assert!(!valid_id("llama"));
        assert!(!valid_id("Open/x"));
        assert!(!valid_id("openrouter/has space"));
    }

    fn account(id: &str, logged_in: bool) -> ProviderAccount {
        serde_json::from_value(json!({
            "id": id, "label": id, "kind": "subscription", "provider": "claude", "isDefault": true,
            "installed": true, "loggedIn": logged_in, "loggingIn": false, "identity": null,
            "limitedUntil": null, "usage": null, "createdAt": 0
        }))
        .expect("an account")
    }

    fn model(id: &str, provider: &str) -> ModelInfo {
        serde_json::from_value(json!({
            "id": id, "provider": provider, "kind": "subscription", "available": true,
            "hint": "", "name": null, "note": null
        }))
        .expect("a model")
    }

    /// A picker in a window over `store`, holding `value`. `pages` records the page each Sign in / Set up asks for;
    /// without it the picker has no page to open, so its button stays off.
    fn picker_in(
        cx: &mut TestAppContext,
        store: Entity<Store>,
        value: ModelChoice,
        pages: Option<Rc<RefCell<Vec<&'static str>>>>,
    ) -> (WindowHandle<Root>, Entity<ModelPicker>) {
        cx.update(|cx| cx.set_global(Prefs::default()));
        let slot: Rc<RefCell<Option<Entity<ModelPicker>>>> = Rc::new(RefCell::new(None));
        let keep = slot.clone();
        let window = host(cx, move |window, cx| {
            let on_change: OnChange = Rc::new(|_, _, _| {});
            let picker = cx.new(|cx| {
                let picker = ModelPicker::new(store, false, on_change, window, cx);
                match pages {
                    Some(pages) => picker.on_set_up(Rc::new(move |page, _, _| pages.borrow_mut().push(page))),
                    None => picker,
                }
            });
            *keep.borrow_mut() = Some(picker.clone());
            picker
        });
        let picker = slot.borrow().clone().expect("the picker is made");
        picker.update(cx, |p, cx| p.set_value(value, cx));
        (window, picker)
    }

    /// Draws a frame, then whether an element with this id is on it.
    fn shows(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) -> bool {
        frame(cx, window);
        cx.update_window(window.into(), |_, window, _| window.try_find(id.to_string()).is_some())
            .expect("the window is open")
    }

    /// Draws a frame, then whether the element is drawn disabled (None: it isn't on the frame).
    fn disabled(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) -> Option<bool> {
        frame(cx, window);
        cx.update_window(window.into(), |_, window, _| {
            window.try_find(id.to_string()).map(|e| e.disabled() == Some(true))
        })
        .expect("the window is open")
    }

    fn press(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) {
        let id = id.to_string();
        cx.update_window(window.into(), move |_, window, cx| window.click(id, cx))
            .expect("the window is open");
    }

    // Sign in / Set up (parity 3.17): a signed-out account's button hands the picker's page to the host, and stays off
    // where the host gave no handler.
    fn sign_in_asks_for_the_provider_page(cx: &mut TestAppContext) {
        let signed_out = store(cx, |s| {
            s.loaded = true;
            s.accounts = vec![account("home", false)];
        });
        let pages = Rc::new(RefCell::new(Vec::new()));
        let (window, _) = picker_in(cx, signed_out.clone(), ModelChoice::default(), Some(pages.clone()));
        press(cx, window, "model-trigger");
        assert!(shows(cx, window, "model-setup"), "a signed-out account offers Sign in");
        press(cx, window, "model-setup");
        assert_eq!(
            *pages.borrow(),
            vec!["claude"],
            "Sign in asks for the Claude page of Settings › Providers"
        );

        let (window, _) = picker_in(cx, signed_out, ModelChoice::default(), None);
        press(cx, window, "model-trigger");
        assert_eq!(
            disabled(cx, window, "model-setup"),
            Some(true),
            "with no page to open the button stays off"
        );
    }

    #[gpui_kit::test]
    async fn sign_in_asks_for_the_provider_page_of_a_signed_out_account(cx: &mut TestAppContext) {
        sign_in_asks_for_the_provider_page(cx);
    }

    // The reasoning level (the effort row) is an Advanced reader: Simple hides it, Advanced shows it (owner decision 3).
    fn reasoning_level_is_advanced_only(cx: &mut TestAppContext) {
        let store = store(cx, |s| {
            s.loaded = true;
            s.accounts = vec![account("home", true)];
            s.models = vec![model("claude-cli/sonnet", "claude-cli")];
        });
        let (window, _) = picker_in(cx, store, ModelChoice::default(), None);
        press(cx, window, "model-trigger");
        assert!(!shows(cx, window, "model-effort"), "Simple hides the reasoning level");
        cx.update(|cx| Prefs::update(cx, |p| p.advanced = true));
        assert!(shows(cx, window, "model-effort"), "Advanced shows the reasoning level");
    }

    /// Draws a frame, then the element's accessible label.
    fn label_of(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) -> Option<String> {
        frame(cx, window);
        cx.update_window(window.into(), |_, window, _| {
            window
                .try_find(id.to_string())
                .and_then(|e| e.label().map(String::from))
        })
        .expect("the window is open")
    }

    // No "Automatic" (owner, 2026-11-17): the default is the agent's own model, named on the button and checked in the
    // list; another pick overrides it, and "Use <agent>'s model" (shown only then) hands the agent's choice back.
    fn the_agents_model_is_the_default(cx: &mut TestAppContext) {
        let store = store(cx, |s| {
            s.loaded = true;
            s.accounts = vec![account("home", true)];
            let mut opus = model("claude-cli/opus", "claude-cli");
            opus.name = Some("Opus 5.5".into());
            s.models = vec![opus, model("claude-cli/sonnet", "claude-cli")];
        });
        let own = ModelChoice {
            model: "claude-cli/opus".into(),
            account_id: None,
            effort: None,
        };
        let changes: Rc<RefCell<Vec<ModelChoice>>> = Rc::default();
        let (window, picker) = picker_in(cx, store, own.clone(), None);
        let sink = changes.clone();
        picker.update(cx, |p, cx| {
            p.on_change = Rc::new(move |c, _, _| sink.borrow_mut().push(c));
            p.set_agent(Some((own.clone(), "Tech Leader".into())), cx);
        });
        assert_eq!(
            cx.update(|cx| picker.read(cx).label(cx)),
            "Opus 5.5",
            "the button names the agent's model"
        );
        press(cx, window, "model-trigger");
        frame(cx, window);
        assert!(!shows(cx, window, "model-auto"), "no Automatic row");
        assert!(!shows(cx, window, "model-use-agent"), "nothing to go back to");

        // The owner stores the pick and shows it (a chat's model after the PATCH, Home's `picked`).
        let sonnet = ModelChoice {
            model: "claude-cli/sonnet".into(),
            ..own.clone()
        };
        picker.update(cx, |p, cx| p.set_value(sonnet, cx));
        assert!(
            shows(cx, window, "model-use-agent"),
            "an override offers the agent's model back"
        );
        assert_eq!(
            label_of(cx, window, "model-use-agent").as_deref(),
            Some("Use Tech Leader's model")
        );
        press(cx, window, "model-use-agent");
        assert_eq!(
            changes.borrow().last(),
            Some(&own),
            "the reset hands the agent's own choice to the owner"
        );
        press(cx, window, "model-trigger");
        assert!(
            !shows(cx, window, "model-use-agent"),
            "back on the agent's model, the reset hides"
        );
    }

    #[gpui_kit::test]
    async fn the_agents_own_model_is_the_default_and_a_pick_overrides_it(cx: &mut TestAppContext) {
        the_agents_model_is_the_default(cx);
    }

    #[gpui_kit::test]
    async fn the_reasoning_level_shows_only_in_advanced_mode(cx: &mut TestAppContext) {
        reasoning_level_is_advanced_only(cx);
    }
}
