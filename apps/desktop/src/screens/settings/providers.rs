// Settings › Accounts (the web app's src/features/providers.tsx, the prototype's "Accounts" and "Usage"): subscriptions in
// the order Zorel uses them, each a row with who is signed in, the window closest to its limit as a bar with how much
// is used and when it resets, Sign in / Reconnect and, while a sign-in waits, its steps as the CLI printed them (open
// the page, type the device code, or paste the code the page shows); Remove (never the default, asked first); Add
// account (a name, then Add and sign in). Then the API keys (system keychain; add, replace, remove, asked first; where
// to get one), the agent CLI's version (cli.rs), and the local servers and whether they answer. Zorel never reads a
// CLI's login.
use super::*;

use crate::ui::type_scale::{Step as TypeScale, TypeStep};
use crate::{
    labels::{pace_of, tone_of, window_label},
    net::types::{CliState, KeyInfo, ModelInfo, ProviderAccount},
    theme::tokens,
    ui::{
        button::{Button, Size, Variant},
        code::{self, MONO},
    },
};
use gpui_kit::component::input::{Input, InputState};

struct Provider {
    id: &'static str,
    mark: &'static str,
    /// Signs in with an official CLI (its accounts' provider).
    account: Option<&'static str>,
    key: Option<&'static str>,
    harnesses: &'static [&'static str],
    key_url: Option<&'static str>,
    /// Its agent CLI, whose version Zorel follows (cli.rs), by the id the CLI list uses.
    program: Option<&'static str>,
    /// An agent CLI on this computer (signed in with its own command): there is no server to check.
    cli: bool,
}

const PROVIDERS: [Provider; 8] = [
    Provider {
        id: "claude",
        mark: "claude",
        account: Some("claude"),
        key: Some("ANTHROPIC_API_KEY"),
        harnesses: &["claude-cli", "anthropic"],
        key_url: Some("https://console.anthropic.com/settings/keys"),
        program: Some("claude"),
        cli: false,
    },
    Provider {
        id: "chatgpt",
        mark: "codex",
        account: Some("codex"),
        key: Some("OPENAI_API_KEY"),
        harnesses: &["codex-cli", "openai"],
        key_url: Some("https://platform.openai.com/api-keys"),
        program: Some("codex"),
        cli: false,
    },
    Provider {
        id: "openrouter",
        mark: "openrouter",
        account: None,
        key: Some("OPENROUTER_API_KEY"),
        harnesses: &["openrouter"],
        key_url: Some("https://openrouter.ai/keys"),
        program: None,
        cli: false,
    },
    Provider {
        id: "ollama",
        mark: "ollama",
        account: None,
        key: None,
        harnesses: &["ollama"],
        key_url: None,
        program: None,
        cli: false,
    },
    Provider {
        id: "lmstudio",
        mark: "lmstudio",
        account: None,
        key: None,
        harnesses: &["lmstudio"],
        key_url: None,
        program: None,
        cli: false,
    },
    Provider {
        id: "gemini",
        mark: "gemini-cli",
        account: None,
        key: None,
        harnesses: &["gemini-cli"],
        key_url: None,
        program: None,
        cli: true,
    },
    Provider {
        id: "opencode",
        mark: "opencode",
        account: None,
        key: None,
        harnesses: &["opencode"],
        key_url: None,
        program: Some("opencode"),
        cli: true,
    },
    Provider {
        id: "antigravity",
        mark: "antigravity",
        account: Some("antigravity"),
        key: None,
        harnesses: &["antigravity"],
        key_url: None,
        program: Some("antigravity"),
        cli: true,
    },
];

/// Where a provider row's text starts (its padding, its 28px tile, the gap): the hairline between rows starts there.
const ROW_INSET: f32 = space::X2 + 28. + space::X3;

/// What a provider has here (Settings › Providers).
struct ProviderState {
    accounts: Vec<ProviderAccount>,
    key: Option<KeyInfo>,
    models: Vec<ModelInfo>,
    running: bool,
}

impl Provider {
    /// A vendor with both a subscription (its CLI sign-in) and an API key: Claude and ChatGPT.
    fn has_subscription_and_key(&self) -> bool {
        self.account.is_some() && self.key.is_some()
    }
}

impl ProviderState {
    fn connected(&self) -> bool {
        self.accounts.iter().any(|a| a.logged_in) || self.key.as_ref().is_some_and(|k| k.set) || self.running
    }
}

/// One line under a provider's name: who is signed in, that a key is saved, or what is missing (a warning while a
/// limit holds).
fn summary(pr: &Provider, s: &ProviderState) -> (String, bool) {
    if let Some(a) = s.accounts.iter().find(|a| a.limited_until.is_some()) {
        let until = crate::format::time(
            a.limited_until.unwrap_or_default(),
            crate::format::now_ms(),
            crate::format::lang(),
        );
        let who = a.identity.clone().unwrap_or_else(|| a.label.clone());
        return (format!("{who} · {}", t!("failover.limitedUntil", time = until)), true);
    }
    let signed: Vec<&ProviderAccount> = s.accounts.iter().filter(|a| a.logged_in).collect();
    if let Some(first) = signed.first() {
        let name = t!(format!("providers.names.{}", pr.id)).into_owned();
        let who = first
            .identity
            .clone()
            .filter(|i| *i != name)
            .unwrap_or_else(|| t!("accounts.signedIn").into_owned());
        return if signed.len() > 1 {
            (
                crate::i18n::tn("providers.andMore", signed.len() as i64 - 1).replace("%{name}", &who),
                false,
            )
        } else {
            (who, false)
        };
    }
    let cli = pr.cli && pr.account.is_none() && pr.key.is_none();
    let text = if s.key.as_ref().is_some_and(|k| k.set) {
        t!("providers.keySaved")
    } else if s.running {
        if cli {
            t!("providers.installed")
        } else {
            t!("providers.running")
        }
    } else if pr.account.is_some() {
        t!("accounts.signedOut")
    } else if pr.key.is_some() {
        t!("providers.noKey")
    } else if cli {
        t!("providers.notInstalled")
    } else {
        t!("providers.notRunning")
    };
    (text.into_owned(), false)
}

/// What a sign-in printed when it started: the page to open (`url`) and, on a server, the CLI's own text (`output`).
#[derive(Clone, Default)]
pub(super) struct LoginStart {
    url: Option<String>,
    output: Option<String>,
}

impl LoginStart {
    fn of(v: &Value) -> Self {
        Self {
            url: v["url"].as_str().map(str::to_string),
            output: v["output"].as_str().map(str::to_string),
        }
    }
}

/// The one-time code a device sign-in prints ("ABCD-1234"): four characters, a dash, then four or five more.
fn device_code(text: &str) -> Option<&str> {
    text.split(|c: char| !c.is_ascii_alphanumeric() && c != '-')
        .find(|word| {
            let Some((first, last)) = word.split_once('-') else {
                return false;
            };
            let upper = |s: &str| s.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit());
            first.len() == 4 && (4..=5).contains(&last.len()) && upper(first) && upper(last)
        })
}

/// The provider's page (its catalog id) for a provider the model picker names: by its id, its sign-in or its harness.
/// Every provider's id, in the list's order (Settings' search names each by `providers.names.<id>`).
pub(super) fn provider_ids() -> impl Iterator<Item = &'static str> {
    PROVIDERS.iter().map(|p| p.id)
}

pub(crate) fn provider_page(provider: &str) -> Option<&'static str> {
    PROVIDERS
        .iter()
        .find(|p| p.id == provider || p.account == Some(provider) || p.harnesses.contains(&provider))
        .map(|p| p.id)
}

#[derive(Default)]
pub struct Providers {
    /// The provider whose page is open (none: the list).
    pub(super) page: Option<&'static str>,
    /// The keys and the CLIs were asked for once (Try again asks again).
    pub(super) asked: bool,
    /// The API keys; None until read.
    pub(super) keys: Option<Vec<KeyInfo>>,
    pub(super) keys_failed: bool,
    /// The agent CLIs' versions (cli.rs); None until read.
    pub(super) clis: Option<Vec<CliState>>,
    pub(super) clis_failed: bool,
    /// The CLI being installed (its id), and whether "Check now" is reading the sources.
    pub(super) installing: Option<&'static str>,
    pub(super) checking: bool,
    pub(super) cli_error: Option<String>,
    /// The API key being added or replaced.
    pub(super) editing_key: Option<&'static str>,
    /// Why the last save of a key didn't go through (the key's name, the message).
    pub(super) key_error: Option<(&'static str, String)>,
    /// Accounts whose sign-in waits for the person, with what the CLI printed.
    pub(super) waiting: std::collections::HashMap<String, LoginStart>,
    /// The account whose device code was copied last.
    pub(super) copied: Option<String>,
    /// The "Add account" form is open.
    pub(super) adding: bool,
    pub(super) error: Option<String>,
    /// Reads the accounts again while a sign-in is open (watch_logins).
    pub(super) polling: Option<Task<()>>,
}

impl Settings {
    fn load_keys(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Vec<KeyInfo>>("/api/keys").await }).await;
            let _ = this.update(cx, |this, cx| {
                match got {
                    Ok(Ok(k)) => {
                        this.providers.keys = Some(k);
                        this.providers.keys_failed = false;
                    }
                    _ => this.providers.keys_failed = true,
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// The API keys and the agent CLIs, read when Settings › Providers first shows, and again on Try again.
    pub(super) fn load_provider_state(&mut self, cx: &mut Context<Self>) {
        self.load_keys(cx);
        self.load_clis(cx);
    }

    fn reload_accounts(&self, cx: &mut Context<Self>) {
        self.store.update(cx, |s, cx| s.load(cx));
    }

    fn logging_in(&self, cx: &App) -> bool {
        self.store.read(cx).accounts.iter().any(|a| a.logging_in)
    }

    /// While a sign-in is open, the accounts are read again every 2 s, until none is: the browser finishes it and the
    /// row turns signed in by itself (the first run waits the same way).
    pub(super) fn watch_logins(&mut self, cx: &mut Context<Self>) {
        if self.providers.polling.is_some() || !self.logging_in(cx) {
            return;
        }
        self.providers.polling = Some(cx.spawn(async move |this, cx| {
            loop {
                cx.background_executor().timer(std::time::Duration::from_secs(2)).await;
                let Ok(still) = this.update(cx, |this, cx| {
                    let still = this.logging_in(cx);
                    if still {
                        this.reload_accounts(cx);
                    } else {
                        this.providers.polling = None;
                    }
                    still
                }) else {
                    break;
                };
                if !still {
                    break;
                }
            }
        }));
    }

    fn sign_in(&mut self, account: &ProviderAccount, cx: &mut Context<Self>) {
        let (http, id) = (self.store.read(cx).http.clone(), account.id.clone());
        self.providers.error = None;
        cx.spawn(async move |this, cx| {
            let path = format!("/api/accounts/{id}/login");
            let got = runtime::spawn(async move { http.post::<_, Value>(&path, &json!({})).await }).await;
            let _ = this.update(cx, |this, cx| {
                match got {
                    Ok(Ok(v)) => {
                        let start = LoginStart::of(&v);
                        if let Some(url) = start.url.as_deref().filter(|u| web_link(u)) {
                            cx.open_url(url);
                        }
                        // A server-side login waits for the person: a device code to type on the page, or a code to
                        // paste back. A local one only opens the browser.
                        if start.output.is_some() || start.url.is_none() {
                            this.providers.waiting.insert(id.clone(), start);
                        }
                    }
                    _ => this.providers.error = Some(t!("accounts.busy").into_owned()),
                }
                this.reload_accounts(cx);
                cx.notify();
            });
        })
        .detach();
    }

    fn send_code(&mut self, id: String, code: String, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let path = format!("/api/accounts/{id}/login/code");
            let ok = matches!(
                runtime::spawn(async move { http.post::<_, Value>(&path, &json!({ "code": code })).await }).await,
                Ok(Ok(_))
            );
            let _ = this.update(cx, |this, cx| {
                this.providers.waiting.remove(&id);
                if !ok {
                    this.providers.error = Some(t!("accounts.codeFailed").into_owned());
                }
                this.reload_accounts(cx);
                cx.notify();
            });
        })
        .detach();
    }

    /// Adds an account under the name the person typed, then signs it in (Add and sign in).
    fn add_account(&mut self, provider: &'static str, label: String, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move {
                http.post::<_, ProviderAccount>("/api/accounts", &json!({ "provider": provider, "label": label }))
                    .await
            })
            .await;
            let _ = this.update(cx, |this, cx| {
                match got {
                    Ok(Ok(a)) => {
                        this.providers.adding = false;
                        this.sign_in(&a, cx);
                    }
                    _ => this.providers.error = Some(t!("accounts.addFailed").into_owned()),
                }
                this.reload_accounts(cx);
                cx.notify();
            });
        })
        .detach();
    }

    fn remove_account(&mut self, id: String, cx: &mut Context<Self>) {
        // Gone at once; the reload brings it back if the engine refuses.
        self.providers.waiting.remove(&id);
        self.store.update(cx, |s, cx| {
            s.accounts.retain(|a| a.id != id);
            cx.notify();
        });
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let path = format!("/api/accounts/{id}");
            let ok = matches!(runtime::spawn(async move { http.delete(&path).await }).await, Ok(Ok(_)));
            let _ = this.update(cx, |this, cx| {
                if !ok {
                    this.providers.error = Some(t!("accounts.removeFailed").into_owned());
                }
                this.reload_accounts(cx);
                cx.notify();
            });
        })
        .detach();
    }

    /// Saves a key (an empty value removes it); a failed save says so next to the key.
    fn set_key(&mut self, name: &'static str, value: String, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        self.providers.key_error = None;
        cx.spawn(async move |this, cx| {
            let path = format!("/api/keys/{name}");
            let saved = matches!(
                runtime::spawn(async move { http.put::<_, Value>(&path, &json!({ "value": value })).await }).await,
                Ok(Ok(_))
            );
            let _ = this.update(cx, |this, cx| {
                if !saved {
                    this.providers.key_error = Some((name, t!("keys.saveFailed").into_owned()));
                }
                this.load_keys(cx);
                this.store.update(cx, |s, cx| s.load(cx)); // models follow the keys
                cx.notify();
            });
        })
        .detach();
    }

    pub(super) fn providers_view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        if !self.providers.asked {
            self.providers.asked = true;
            self.load_provider_state(cx);
        }
        match self.providers.page.and_then(|id| PROVIDERS.iter().find(|p| p.id == id)) {
            Some(pr) => self.provider_page(pr, window, cx),
            None => self.provider_list(window, cx),
        }
    }

    /// What a provider has here: its accounts, its key, the models it offers and whether its server answers.
    fn state_of(&self, pr: &Provider, cx: &App) -> ProviderState {
        let store = self.store.read(cx);
        let accounts: Vec<ProviderAccount> = pr
            .account
            .map(|id| store.accounts.iter().filter(|a| a.provider == id).cloned().collect())
            .unwrap_or_default();
        let key = pr.key.and_then(|k| {
            self.providers
                .keys
                .as_deref()
                .and_then(|keys| keys.iter().find(|x| x.name == k).cloned())
        });
        let models: Vec<ModelInfo> = store
            .models
            .iter()
            .filter(|m| pr.harnesses.contains(&m.provider.as_str()) && !m.id.ends_with("/…"))
            .cloned()
            .collect();
        let running = pr.account.is_none() && pr.key.is_none() && models.iter().any(|m| m.available);
        ProviderState {
            accounts,
            key,
            models,
            running,
        }
    }

    /// Settings › Providers: the connected ones, then the others; each opens its page.
    fn provider_list(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let loading = !self.store.read(cx).loaded;
        if loading {
            return crate::ui::skeleton::rows("providers-sk", 5, window, cx);
        }
        let states: Vec<(&'static Provider, ProviderState)> =
            PROVIDERS.iter().map(|pr| (pr, self.state_of(pr, cx))).collect();
        // The agent CLIs with an update: their provider's line says so.
        let updates: Vec<&'static str> = PROVIDERS
            .iter()
            .filter_map(|pr| pr.program)
            .filter(|id| self.cli_update(id))
            .collect();
        // What it says under a provider card's name: what it is, and where it stands when that isn't obvious.
        let blurb = |pr: &'static Provider, s: &ProviderState| -> String {
            let what = t!(format!("providers.blurb.{}", pr.id)).into_owned();
            if pr.account.is_none() && pr.key.is_none() {
                format!("{what} · {}", summary(pr, s).0.to_lowercase())
            } else {
                what
            }
        };
        let tile = |pr: &'static Provider| crate::screens::model_picker::mark(pr.mark, tokens::CONN_TILE, p.text);
        // Subscriptions: every signed-in account, in the order Zorel uses them.
        let mut subscription_rows: Vec<AnyElement> = Vec::new();
        for (pr, s) in states.iter().filter(|(pr, _)| pr.has_subscription_and_key()) {
            for a in s.accounts.iter().filter(|a| a.logged_in) {
                let users = self
                    .store
                    .read(cx)
                    .agents
                    .iter()
                    .filter(|x| x.account_id.as_deref() == Some(a.id.as_str()))
                    .count();
                let open = pr.id;
                subscription_rows.push(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X3_5))
                        .px(px(space::X3))
                        .py(px(space::X3))
                        .child(tile(pr))
                        .child(
                            div()
                                .flex()
                                .flex_col()
                                .flex_1()
                                .min_w_0()
                                .child(div().font_weight(FontWeight::MEDIUM).truncate().child({
                                    let name = t!(format!("providers.names.{}", pr.id)).into_owned();
                                    if a.label == name || a.label.is_empty() {
                                        name
                                    } else {
                                        format!("{name} · {}", a.label)
                                    }
                                }))
                                .child(
                                    div()
                                        .type_size(TypeScale::Small)
                                        .text_color(p.text_muted)
                                        .truncate()
                                        .child(crate::i18n::tn("providers.usedBy", users as i64)),
                                ),
                        )
                        .child(
                            div()
                                .flex()
                                .flex_none()
                                .items_center()
                                .gap(px(space::X1))
                                .type_size(TypeScale::Small)
                                .text_color(p.success)
                                .child(crate::ui::icon::icon(IconName::Check, crate::ui::icon::XS))
                                .child(t!("providers.isConnected").into_owned()),
                        )
                        .child(
                            Button::new(
                                SharedString::from(format!("provider-act-{}-{}", pr.id, a.id)),
                                t!("providers.manage").into_owned(),
                            )
                            .variant(Variant::Secondary)
                            .size(Size::Sm)
                            .on_click(cx.listener(move |this, _, _, cx| this.open_provider(Some(open), cx))),
                        )
                        .into_any_element(),
                );
            }
        }
        let signed = |pr: &Provider| {
            pr.has_subscription_and_key()
                && states
                    .iter()
                    .any(|(x, s)| x.id == pr.id && s.accounts.iter().any(|a| a.logged_in))
        };
        // The others: a card each, its one action in the corner.
        let cards: Vec<AnyElement> = states
            .iter()
            .filter(|(pr, _)| !signed(pr))
            .map(|(pr, s)| {
                let pr: &'static Provider = pr;
                let warning = summary(pr, s).1 || pr.program.is_some_and(|id| updates.contains(&id));
                let hint = blurb(pr, s);
                let label = if s.connected() {
                    t!("providers.manage")
                } else if pr.account.is_some() {
                    t!("providers.signInAction")
                } else if pr.key.is_some() {
                    t!("providers.addKey")
                } else {
                    t!("providers.checkAgain")
                };
                let open = pr.id;
                crate::ui::layout::card(p)
                    .id(SharedString::from(format!("provider-{}", pr.id)))
                    .p(px(space::X4))
                    .flex()
                    .flex_col()
                    .gap(px(space::X4))
                    .child(
                        div().flex().items_start().justify_between().child(tile(pr)).child(
                            Button::new(
                                SharedString::from(format!("provider-act-{}", pr.id)),
                                label.into_owned(),
                            )
                            .variant(Variant::Secondary)
                            .size(Size::Xs)
                            .on_click(cx.listener(move |this, _, _, cx| this.open_provider(Some(open), cx))),
                        ),
                    )
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .child(
                                div()
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .child(t!(format!("providers.names.{}", pr.id)).into_owned()),
                            )
                            .child(
                                div()
                                    .type_size(TypeScale::Small)
                                    .text_color(if warning { p.warning } else { p.text_muted })
                                    .child(hint),
                            ),
                    )
                    .into_any_element()
            })
            .collect();
        // API keys: the two vendors with a subscription, each with its key's state and the move that fits.
        let key_rows: Vec<AnyElement> = states
            .iter()
            .filter(|(pr, _)| pr.has_subscription_and_key())
            .map(|(pr, s)| {
                let set = s.key.as_ref().is_some_and(|k| k.set);
                let open = pr.id;
                row(
                    t!(format!("providers.vendors.{}", pr.id)).into_owned(),
                    if set {
                        t!("providers.keyKept").into_owned()
                    } else {
                        t!("providers.noKeyShort").into_owned()
                    },
                    Button::new(
                        SharedString::from(format!("provider-key-{}", pr.id)),
                        if set {
                            t!("providers.replaceKey")
                        } else {
                            t!("providers.addKey")
                        }
                        .into_owned(),
                    )
                    .variant(Variant::Secondary)
                    .size(Size::Sm)
                    .on_click(cx.listener(move |this, _, _, cx| this.open_provider(Some(open), cx)))
                    .into_any_element(),
                    p,
                )
            })
            .collect();
        let retry = (self.providers.keys_failed || self.providers.clis_failed).then(|| {
            let view = cx.entity().downgrade();
            crate::ui::layout::retry_row(
                p,
                "providers-retry",
                t!("providers.loadFailed").into_owned(),
                move |_, _, cx| {
                    let _ = view.update(cx, |this, cx| this.load_provider_state(cx));
                },
            )
            .into_any_element()
        });
        let cli = self.cli_section("claude", window, cx);
        let two_columns = |cards: Vec<AnyElement>| {
            let mut left = Vec::new();
            let mut right = Vec::new();
            for (i, c) in cards.into_iter().enumerate() {
                if i % 2 == 0 { left.push(c) } else { right.push(c) }
            }
            div()
                .flex()
                .items_start()
                .gap(px(space::X3))
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .flex_1()
                        .min_w_0()
                        .gap(px(space::X3))
                        .children(left),
                )
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .flex_1()
                        .min_w_0()
                        .gap(px(space::X3))
                        .children(right),
                )
        };
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .children(retry)
            .when(!subscription_rows.is_empty(), |d| {
                d.child(crate::ui::layout::section_note(
                    p,
                    t!("providers.subscriptions").into_owned(),
                    t!("providers.subscriptionsNote").into_owned(),
                    None,
                    card(subscription_rows, ROW_INSET, p),
                ))
            })
            .when(!cards.is_empty(), |d| {
                d.child(crate::ui::layout::section_note(
                    p,
                    t!("providers.others").into_owned(),
                    String::new(),
                    None,
                    two_columns(cards),
                ))
            })
            .when(!key_rows.is_empty(), |d| {
                d.child(crate::ui::layout::section_note(
                    p,
                    t!("providers.apiKeys").into_owned(),
                    t!("providers.apiKeysNote").into_owned(),
                    None,
                    card(key_rows, space::X3, p),
                ))
            })
            .child(cli)
            .into_any_element()
    }

    pub(super) fn open_provider(&mut self, id: Option<&'static str>, cx: &mut Context<Self>) {
        self.providers.page = id;
        self.providers.editing_key = None;
        self.providers.adding = false;
        self.scroll.set_offset(point(px(0.), px(0.)));
        cx.notify();
    }

    /// A provider's page: whether it's connected and who uses it; its subscription sign-ins, its API key, its agent
    /// CLI's version, or whether its local server answers; and the models it offers.
    fn provider_page(&mut self, pr: &'static Provider, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let s = self.state_of(pr, cx);
        let name = t!(format!("providers.names.{}", pr.id)).into_owned();
        let users = {
            let store = self.store.read(cx);
            store
                .agents
                .iter()
                .filter(|a| {
                    let harness = a.model.split('/').next().unwrap_or_default();
                    pr.harnesses.contains(&harness)
                })
                .count()
        };
        let back = Button::new("provider-back", t!("settings.providers").into_owned())
            .icon(IconName::ChevronLeft)
            .variant(Variant::Ghost)
            .size(Size::Sm)
            .on_click(cx.listener(|this, _, _, cx| this.open_provider(None, cx)));
        let connected = s.connected();
        let head = div()
            .flex()
            .items_center()
            .gap(px(space::X4))
            .child(crate::screens::model_picker::mark(pr.mark, 48., p.text))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X0_5))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X2_5))
                            .child(div().type_step(TypeScale::Lead).child(name.clone()))
                            .child(
                                div()
                                    .px(px(space::X2))
                                    .py(px(space::X0_5))
                                    .rounded_full()
                                    .type_size(TypeScale::Label)
                                    .bg(if connected {
                                        crate::ui::motion::fade(p.success, 0.15)
                                    } else {
                                        p.bg_control
                                    })
                                    .text_color(if connected { p.success } else { p.text_muted })
                                    .child(if connected {
                                        t!("providers.isConnected").into_owned()
                                    } else {
                                        t!("providers.notConnected").into_owned()
                                    }),
                            ),
                    )
                    .child(
                        div()
                            .type_size(TypeScale::Body)
                            .text_color(p.text_muted)
                            .child(if users > 0 {
                                crate::i18n::tn("providers.agentsUse", users as i64)
                            } else {
                                t!("providers.noAgentsUse").into_owned()
                            }),
                    ),
            );
        let mut sections: Vec<AnyElement> = Vec::new();
        if let Some(provider) = pr.account {
            sections.push(self.subscriptions(provider, &s, window, cx));
        }
        if let Some(k) = pr.key {
            sections.push(self.key_section(pr, k, &s, window, cx));
        }
        if let Some(program) = pr.program {
            sections.push(self.cli_section(program, window, cx));
        }
        if pr.id == "gemini" {
            sections.push(self.gemini_cli(s.running, window, cx));
        }
        if !pr.cli && pr.account.is_none() && pr.key.is_none() {
            let (title, hint) = if s.running {
                (t!("providers.running"), t!("providers.checkAgain"))
            } else {
                (t!("providers.notRunning"), t!("providers.checkAgain"))
            };
            let check = Button::new("provider-check", hint.into_owned())
                .variant(Variant::Secondary)
                .size(Size::Sm)
                .on_click(cx.listener(|this, _, _, cx| this.store.update(cx, |s, cx| s.load(cx))))
                .into_any_element();
            sections.push(
                group(
                    t!("providers.server").into_owned(),
                    vec![row(title.into_owned(), String::new(), check, p)],
                    p,
                )
                .into_any_element(),
            );
        }
        if !s.models.is_empty() {
            sections.push(self.models_of(&s, p).into_any_element());
        }
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            // Left-aligned, its words in line with the page's (the ghost button's own padding pulled back).
            .child(div().flex().ml(px(-space::X2_5)).child(back))
            .child(head)
            .when_some(self.providers.error.clone(), |d, e| {
                d.child(div().type_size(TypeScale::Body).text_color(p.danger).child(e))
            })
            .children(sections)
            .into_any_element()
    }

    /// Subscriptions through the provider's own CLI: each account, Add account (a name, then Add and sign in), and what
    /// Zorel does and doesn't read.
    fn subscriptions(
        &mut self,
        provider: &'static str,
        s: &ProviderState,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let mut accounts = s.accounts.clone();
        accounts.sort_by_key(|a| !a.is_default);
        let rows: Vec<AnyElement> = accounts.iter().map(|a| self.account_row(a, window, cx)).collect();
        let adding = self.providers.adding;
        let name = window.use_keyed_state(
            SharedString::from(format!("account-name-{provider}")),
            cx,
            |window, cx| InputState::new(window, cx).placeholder(t!("accounts.namePlaceholder").into_owned()),
        );
        let form = adding.then(|| add_account_form(provider, &name, p, cx));
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(
                div()
                    .flex()
                    .items_end()
                    .gap(px(space::X2))
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .flex()
                            .flex_col()
                            .gap(px(space::X0_5))
                            .child(
                                div()
                                    .type_size(TypeScale::Body)
                                    .text_color(p.text_muted)
                                    .child(t!("settings.subscriptions").into_owned()),
                            )
                            .child(
                                div()
                                    .type_size(TypeScale::Small)
                                    .text_color(p.text_muted)
                                    .child(t!("accounts.intro").into_owned()),
                            ),
                    )
                    .child(
                        Button::new("provider-add-account", t!("accounts.add").into_owned())
                            .icon(IconName::Plus)
                            .variant(Variant::Secondary)
                            .size(Size::Sm)
                            .disabled(adding)
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.providers.adding = true;
                                cx.notify();
                            })),
                    ),
            )
            .children(form)
            .when(!rows.is_empty(), |d| d.child(list(String::new(), rows, space::X3, p)))
            .into_any_element()
    }

    /// The models a provider offers, by harness, two columns; a harness with none available says why.
    fn models_of(&self, s: &ProviderState, p: &theme::tokens::Palette) -> Div {
        let mut harnesses: Vec<&str> = Vec::new();
        for m in &s.models {
            if !harnesses.contains(&m.provider.as_str()) {
                harnesses.push(&m.provider);
            }
        }
        let key_set = s.key.as_ref().is_some_and(|k| k.set);
        let blocks = harnesses.into_iter().map(|h| {
            let list: Vec<&ModelInfo> = s.models.iter().filter(|m| m.provider == h).collect();
            let none = !list.iter().any(|m| m.available);
            let why = if list
                .first()
                .is_some_and(|m| matches!(m.kind, crate::net::types::ModelInfoKind::Api))
                && !key_set
            {
                t!("providers.needsKey")
            } else {
                t!("model.unavailable")
            };
            div()
                .flex()
                .flex_col()
                .gap(px(space::X2))
                .py(px(space::X3))
                .px(px(space::X2))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X2))
                        .type_size(TypeScale::Body)
                        .text_color(p.text_muted)
                        .child(crate::labels::provider_label(h))
                        .when(none, |d| {
                            d.child(
                                div()
                                    .px(px(space::X1_5))
                                    .rounded(px(tokens::RADIUS_CONTROL_SM))
                                    .bg(p.bg_control)
                                    .type_size(TypeScale::Small)
                                    .child(why.into_owned()),
                            )
                        }),
                )
                .child(
                    div()
                        .flex()
                        .flex_wrap()
                        .gap_y(px(space::X2))
                        .children(list.iter().map(|m| {
                            div()
                                .w(relative(0.5))
                                .pr(px(space::X6))
                                .flex()
                                .flex_col()
                                .min_w_0()
                                .child(div().truncate().child(m.name.clone().unwrap_or_else(|| m.id.clone())))
                                .when_some(m.note.clone(), |d, n| {
                                    d.child(
                                        div()
                                            .truncate()
                                            .type_size(TypeScale::Body)
                                            .text_color(p.text_muted)
                                            .child(n),
                                    )
                                })
                        })),
                )
                .into_any_element()
        });
        list(t!("providers.models").into_owned(), blocks.collect(), space::X3, p)
    }

    /// The API key's section: its row, or a line that it couldn't be read.
    fn key_section(
        &mut self,
        pr: &'static Provider,
        k: &'static str,
        s: &ProviderState,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let body = if self.providers.keys.is_some() {
            self.key_row(pr, k, s.key.clone(), window, cx)
        } else if self.providers.keys_failed {
            let view = cx.entity().downgrade();
            crate::ui::layout::retry_row(
                p,
                "keys-retry",
                t!("providers.loadFailed").into_owned(),
                move |_, _, cx| {
                    let _ = view.update(cx, |this, cx| this.load_provider_state(cx));
                },
            )
            .into_any_element()
        } else {
            crate::ui::skeleton::row(format!("key-sk-{k}"), window, cx)
        };
        group(t!("providers.apiKey").into_owned(), vec![body], p).into_any_element()
    }

    /// One API key: whose, whether it's saved, and a field to add or replace it. A key set in the server's environment
    /// can't be changed here, and removing one asks first.
    fn key_row(
        &mut self,
        pr: &'static Provider,
        k: &'static str,
        key: Option<KeyInfo>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let name = t!(format!("providers.names.{}", pr.id)).into_owned();
        let set = key.as_ref().is_some_and(|x| x.set);
        let from_env = key.as_ref().is_some_and(|x| x.from_env);
        let field = window.use_keyed_state(SharedString::from(format!("key-{k}")), cx, |window, cx| {
            InputState::new(window, cx)
                .masked(true)
                .placeholder(t!("providers.pasteKey", name = name).into_owned())
        });
        let editing = self.providers.editing_key == Some(k);
        let save = field.clone();
        let error = self
            .providers
            .key_error
            .clone()
            .filter(|(who, _)| *who == k)
            .map(|(_, message)| message);
        let hint = if set {
            t!("keys.intro").into_owned()
        } else if pr.account.is_some() {
            t!("providers.keyInstead", name = name).into_owned()
        } else {
            t!("providers.pasteKey", name = name).into_owned()
        };
        let clear_name = name.clone();
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .py(px(space::X3))
            .px(px(space::X3))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X3))
                    .child(crate::screens::model_picker::mark(pr.mark, 18., p.text))
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .flex_1()
                            .min_w_0()
                            .child(div().font_weight(FontWeight::MEDIUM).child(name.clone()))
                            .child(if from_env {
                                div()
                                    .type_size(TypeScale::Small)
                                    .text_color(p.text_muted)
                                    .font_family(MONO)
                                    .child(k)
                            } else {
                                div().type_size(TypeScale::Small).text_color(p.text_muted).child(hint)
                            }),
                    )
                    .child(
                        div()
                            .type_size(TypeScale::Body)
                            .text_color(if set { p.success } else { p.text_muted })
                            .child(
                                if from_env {
                                    t!("keys.fromEnv")
                                } else if set {
                                    t!("providers.keySaved")
                                } else {
                                    t!("providers.noKey")
                                }
                                .into_owned(),
                            ),
                    )
                    .when(!editing && !from_env, |d| {
                        d.child(
                            Button::new(
                                SharedString::from(format!("key-edit-{k}")),
                                if set {
                                    t!("providers.replaceKey")
                                } else {
                                    t!("providers.addKey")
                                }
                                .into_owned(),
                            )
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .on_click(cx.listener(move |this, _, _, cx| {
                                this.providers.editing_key = Some(k);
                                cx.notify();
                            })),
                        )
                    })
                    .when(set && !from_env, |d| {
                        d.child(
                            Button::new(
                                SharedString::from(format!("key-clear-{k}")),
                                t!("common.remove").into_owned(),
                            )
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .on_click(cx.listener(move |_, _, window, cx| {
                                let (view, name) = (cx.entity().downgrade(), clear_name.clone());
                                confirm_text(
                                    window,
                                    cx,
                                    t!("keys.clearTitle", name = name).into_owned(),
                                    t!("keys.clearBody").into_owned(),
                                    t!("keys.clear").into_owned(),
                                    move |cx| {
                                        let _ = view.update(cx, |this, cx| this.set_key(k, String::new(), cx));
                                    },
                                );
                            })),
                        )
                    }),
            )
            .when(editing, |d| {
                d.child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X2))
                        .pl(px(space::X8))
                        .child(
                            div()
                                .flex_1()
                                .child(crate::ui::field::frame_sm(Input::new(&field).appearance(false), p)),
                        )
                        .when_some(pr.key_url, |d, url| {
                            d.child(
                                Button::new(
                                    SharedString::from(format!("get-key-{k}")),
                                    t!("providers.getKey").into_owned(),
                                )
                                .icon(IconName::ExternalLink)
                                .variant(Variant::Ghost)
                                .size(Size::Sm)
                                .on_click(move |_, _, cx| cx.open_url(url)),
                            )
                        })
                        .child(
                            Button::new(
                                SharedString::from(format!("key-cancel-{k}")),
                                t!("common.cancel").into_owned(),
                            )
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.providers.editing_key = None;
                                cx.notify();
                            })),
                        )
                        .child(
                            Button::new(
                                SharedString::from(format!("key-save-{k}")),
                                t!("common.save").into_owned(),
                            )
                            .variant(Variant::Primary)
                            .size(Size::Sm)
                            .on_click(cx.listener(move |this, _, window, cx| {
                                let v = save.read(cx).value().trim().to_string();
                                if !v.is_empty() {
                                    this.set_key(k, v, cx);
                                    this.providers.editing_key = None;
                                    save.update(cx, |s, cx| s.set_value(String::new(), window, cx));
                                }
                            })),
                        ),
                )
            })
            .when_some(error, |d, message| {
                d.child(div().type_size(TypeScale::Body).text_color(p.danger).child(message))
            })
            .into_any_element()
    }

    /// A subscription: its name and who it is, the window closest to its limit as a bar, how much is used and when
    /// it resets; Sign in / Reconnect, Remove (never the default, asked first); while its sign-in waits, its steps.
    fn account_row(&mut self, a: &ProviderAccount, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let waiting = self.providers.waiting.get(&a.id).cloned();
        let who = if waiting.is_some() {
            t!("accounts.waitingCode").into_owned()
        } else if a.logging_in {
            t!("accounts.signingIn").into_owned()
        } else if a.logged_in {
            a.identity
                .clone()
                .unwrap_or_else(|| t!("accounts.signedIn").into_owned())
        } else {
            t!("accounts.signedOut").into_owned()
        };
        let provider = PROVIDERS.iter().find(|x| x.account == Some(a.provider.as_str()));
        let now = format::now_ms();
        // The window closest to its limit.
        let worst = a.usage.as_ref().and_then(|u| {
            u.windows
                .iter()
                .max_by(|x, y| x.used_percent.total_cmp(&y.used_percent))
                .cloned()
        });
        let meter = worst.map(|w| {
            let pace = pace_of(&w.id, w.used_percent, w.resets_at, now);
            let tone = tone_of(&pace);
            let color = match tone {
                crate::labels::Tone::Critical => p.danger,
                crate::labels::Tone::Warning => p.warning,
                _ => p.accent,
            };
            let reset = w
                .resets_at
                .map(|at| format::duration((at - now).max(0.), format::lang()))
                .unwrap_or_else(|| window_label(&w.id));
            (w.used_percent, color, reset, tone != crate::labels::Tone::Ok)
        });
        let (acct, remove, remove_label) = (a.clone(), a.id.clone(), a.label.clone());
        let steps = waiting.map(|start| self.sign_in_steps(&a.id, &start, window, cx));
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .py(px(space::X3))
            .px(px(space::X3))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X4))
                    .children(provider.map(|pr| crate::screens::model_picker::mark(pr.mark, 18., p.text)))
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .flex_1()
                            .min_w_0()
                            .child(
                                div()
                                    .flex()
                                    .items_center()
                                    .gap(px(space::X2))
                                    .child(div().truncate().font_weight(FontWeight::MEDIUM).child(a.label.clone()))
                                    .when(a.is_default, |d| {
                                        d.child(
                                            div()
                                                .px(px(space::X1_5))
                                                .rounded_full()
                                                .bg(p.bg_control)
                                                .type_size(TypeScale::Label)
                                                .text_color(p.text_muted)
                                                .child(t!("accounts.default").into_owned()),
                                        )
                                    }),
                            )
                            .child(
                                div()
                                    .truncate()
                                    .type_size(TypeScale::Body)
                                    .text_color(p.text_muted)
                                    .child(who),
                            ),
                    )
                    .child(
                        div()
                            .flex_none()
                            .w(px(180.))
                            .h(px(6.))
                            .rounded_full()
                            .bg(p.bg_control)
                            .overflow_hidden()
                            .children(meter.as_ref().map(|(used, color, _, _)| {
                                div()
                                    .h_full()
                                    .rounded_full()
                                    .bg(*color)
                                    .w(relative((used / 100.).clamp(0., 1.) as f32))
                            })),
                    )
                    .child(
                        div()
                            .flex_none()
                            .w(px(120.))
                            .text_right()
                            .type_size(TypeScale::Body)
                            .text_color(p.text_muted)
                            .children(meter.map(|(used, color, reset, alert)| {
                                div().child(
                                    div()
                                        .flex()
                                        .justify_end()
                                        .gap(px(space::X1))
                                        .child(
                                            div()
                                                .text_color(if alert { color } else { p.text_muted })
                                                .child(format::percent(used / 100.)),
                                        )
                                        .child(format!("· {reset}")),
                                )
                            })),
                    )
                    .child(
                        Button::new(
                            SharedString::from(format!("login-{}", a.id)),
                            if a.logged_in {
                                t!("providers.reconnect")
                            } else {
                                t!("accounts.signIn")
                            }
                            .into_owned(),
                        )
                        .variant(if a.logged_in { Variant::Ghost } else { Variant::Primary })
                        .size(Size::Sm)
                        .on_click(cx.listener(move |this, _, _, cx| this.sign_in(&acct, cx))),
                    )
                    .when(!a.is_default, |d| {
                        d.child(
                            Button::icon_only(
                                SharedString::from(format!("remove-{}", a.id)),
                                IconName::X,
                                t!("accounts.removeTitle", name = a.label).into_owned(),
                            )
                            .size(Size::Xs)
                            .on_click(cx.listener(move |_, _, window, cx| {
                                let (view, id) = (cx.entity().downgrade(), remove.clone());
                                confirm_text(
                                    window,
                                    cx,
                                    t!("accounts.removeTitle", name = remove_label.clone()).into_owned(),
                                    t!("accounts.removeBody").into_owned(),
                                    t!("common.remove").into_owned(),
                                    move |cx| {
                                        let _ = view.update(cx, |this, cx| this.remove_account(id.clone(), cx));
                                    },
                                );
                            })),
                        )
                    }),
            )
            .children(steps)
            .into_any_element()
    }

    /// A sign-in that waits, as the CLI printed it: open the page; then type the device code shown (with Copy), or paste
    /// the code the page shows. A CLI that printed no link shows its own text instead.
    fn sign_in_steps(
        &mut self,
        id: &str,
        start: &LoginStart,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let open = start.url.clone().filter(|u| web_link(u)).map(|url| {
            Button::new(
                SharedString::from(format!("login-open-{id}")),
                t!("accounts.openLogin").into_owned(),
            )
            .icon(IconName::ExternalLink)
            .variant(Variant::Secondary)
            .size(Size::Sm)
            .on_click(move |_, _, cx| cx.open_url(&url))
            .into_any_element()
        });
        let (second_text, second) = match start.output.as_deref().and_then(device_code) {
            Some(code) => {
                let copied = self.providers.copied.as_deref() == Some(id);
                let (text, copy_id) = (code.to_string(), id.to_string());
                let control = div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .child(
                        div()
                            .px(px(space::X2_5))
                            .py(px(space::X1))
                            .rounded(px(tokens::RADIUS_CONTROL))
                            .bg(p.bg_control)
                            .font_family(MONO)
                            .type_size(TypeScale::Body)
                            .child(code.to_string()),
                    )
                    .child(
                        Button::new(
                            SharedString::from(format!("login-copy-{id}")),
                            if copied { t!("common.copied") } else { t!("common.copy") }.into_owned(),
                        )
                        .icon(if copied { IconName::Check } else { IconName::Copy })
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(cx.listener(move |this, _, _, cx| {
                            cx.write_to_clipboard(ClipboardItem::new_string(text.clone()));
                            this.providers.copied = Some(copy_id.clone());
                            cx.notify();
                        })),
                    )
                    .into_any_element();
                (t!("accounts.stepDevice").into_owned(), control)
            }
            None => {
                let code = window.use_keyed_state(SharedString::from(format!("code-{id}")), cx, |window, cx| {
                    InputState::new(window, cx).placeholder(t!("accounts.codePlaceholder").into_owned())
                });
                let (send, send_id) = (code.clone(), id.to_string());
                let control = div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .child(
                        div()
                            .flex_1()
                            .child(crate::ui::field::frame_sm(Input::new(&code).appearance(false), p)),
                    )
                    .child(
                        Button::new(
                            SharedString::from(format!("send-code-{id}")),
                            t!("accounts.connect").into_owned(),
                        )
                        .variant(Variant::Primary)
                        .size(Size::Sm)
                        .on_click(cx.listener(move |this, _, _, cx| {
                            let c = send.read(cx).value().trim().to_string();
                            if !c.is_empty() {
                                this.send_code(send_id.clone(), c, cx);
                            }
                        })),
                    )
                    .into_any_element();
                (t!("accounts.stepPaste").into_owned(), control)
            }
        };
        let no_link = start.url.is_none();
        div()
            .flex()
            .flex_col()
            .gap(px(space::X4))
            .pt(px(space::X1))
            .child(sign_in_step(
                1,
                t!("accounts.stepOpen").into_owned(),
                open.into_iter().collect(),
                p,
            ))
            .child(sign_in_step(2, second_text, vec![second], p))
            .when(no_link, |d| {
                d.child(code::code_block(
                    "sign-in-output",
                    p,
                    "",
                    start.output.clone().unwrap_or_default(),
                ))
            })
            .into_any_element()
    }
}

/// One step of a sign-in: its number in a soft circle, what to do, and the control for it.
fn sign_in_step(n: usize, text: String, controls: Vec<AnyElement>, p: &tokens::Palette) -> AnyElement {
    div()
        .flex()
        .gap(px(space::X3))
        .child(
            div()
                .flex_none()
                .size(px(space::X6))
                .rounded_full()
                .bg(p.bg_control)
                .flex()
                .items_center()
                .justify_center()
                .type_size(TypeScale::Small)
                .text_color(p.text_secondary)
                .child(n.to_string()),
        )
        .child(
            div()
                .flex()
                .flex_col()
                .flex_1()
                .min_w_0()
                .items_start()
                .gap(px(space::X2))
                .pt(px(space::X0_5))
                .child(
                    div()
                        .type_size(TypeScale::Body)
                        .text_color(p.text_secondary)
                        .child(text),
                )
                .children(controls),
        )
        .into_any_element()
}

/// Add account: the name typed, Add and sign in (empty until something is typed), Cancel.
fn add_account_form(
    provider: &'static str,
    name: &Entity<InputState>,
    p: &tokens::Palette,
    cx: &mut Context<Settings>,
) -> AnyElement {
    let empty = name.read(cx).value().trim().is_empty();
    let field = name.clone();
    div()
        .flex()
        .items_center()
        .gap(px(space::X2))
        .py(px(space::X2))
        .child(
            div()
                .flex_1()
                .child(crate::ui::field::frame_sm(Input::new(name).appearance(false), p)),
        )
        .child(
            Button::new("account-add-submit", t!("accounts.addAndSignIn").into_owned())
                .variant(Variant::Primary)
                .size(Size::Sm)
                .disabled(empty)
                .on_click(cx.listener(move |this, _, window, cx| {
                    let label = field.read(cx).value().trim().to_string();
                    if !label.is_empty() {
                        field.update(cx, |s, cx| s.set_value(String::new(), window, cx));
                        this.add_account(provider, label, cx);
                    }
                })),
        )
        .child(
            Button::new("account-add-cancel", t!("common.cancel").into_owned())
                .variant(Variant::Ghost)
                .size(Size::Sm)
                .on_click(cx.listener(|this, _, _, cx| {
                    this.providers.adding = false;
                    cx.notify();
                })),
        )
        .into_any_element()
}

#[cfg(test)]
mod tests {
    use super::device_code;

    #[test]
    fn a_device_code_is_found_among_the_words_the_cli_prints() {
        assert_eq!(
            device_code("Open the page and enter ABCD-1234 there."),
            Some("ABCD-1234")
        );
        assert_eq!(device_code("code: K7Q4-M2XB7"), Some("K7Q4-M2XB7"));
        assert_eq!(device_code("https://example.com/login?code=1"), None);
        assert_eq!(device_code("abcd-1234 is lower case"), None);
        assert_eq!(
            device_code("ABCD-123"),
            None,
            "a code needs four or five characters after the dash"
        );
    }
}

#[cfg(test)]
mod ui_tests {
    use gpui_kit::TestAppContext;
    use serde_json::json;

    use super::LoginStart;
    use crate::screens::settings::{Section, harness};

    /// Settings › Accounts open on Claude's page, its keys and CLIs read (empty until a test says otherwise).
    fn claude_page(cx: &mut TestAppContext) -> harness::Open {
        let open = harness::open(cx, Section::Providers);
        open.edit(cx, |s, _| {
            s.providers.asked = true;
            s.providers.keys = Some(Vec::new());
            s.providers.clis = Some(Vec::new());
            s.providers.page = Some("claude");
        });
        open
    }

    #[gpui_kit::test]
    async fn removing_an_account_asks_first_and_adding_one_needs_a_name(cx: &mut TestAppContext) {
        let open = claude_page(cx);
        open.store(cx, |s| s.accounts = vec![harness::account("work", "claude", true)]);
        assert!(
            open.shows(cx, "login-work"),
            "the account's sign-in is on Claude's page"
        );
        open.click(cx, "remove-work");
        assert!(
            open.shows(cx, "confirm"),
            "removing an account opens a confirmation first"
        );
        assert_eq!(
            open.store.read_with(cx, |s, _| s.accounts.len()),
            1,
            "nothing is removed before the answer"
        );
        // The confirmation covers the page: escape closes it, and nothing is removed.
        open.press(cx, "escape");
        assert!(!open.shows(cx, "confirm"), "escape closes the confirmation");
        // The form the Add button opens (its state: the button itself sits under the closing dialog's backdrop).
        open.edit(cx, |s, _| s.providers.adding = true);
        assert_eq!(
            open.disabled(cx, "account-add-submit"),
            Some(true),
            "Add and sign in waits for a name"
        );
    }

    #[gpui_kit::test]
    async fn a_key_set_in_the_servers_environment_cannot_be_replaced_here(cx: &mut TestAppContext) {
        let open = claude_page(cx);
        open.edit(cx, |s, _| {
            s.providers.keys = Some(vec![harness::wire(
                json!({ "name": "ANTHROPIC_API_KEY", "set": true, "fromEnv": true }),
            )]);
        });
        assert!(
            !open.shows(cx, "key-edit-ANTHROPIC_API_KEY"),
            "no Replace for a key from the environment"
        );
        assert!(
            !open.shows(cx, "key-clear-ANTHROPIC_API_KEY"),
            "no Delete for a key from the environment"
        );
    }

    #[gpui_kit::test]
    async fn a_device_code_sign_in_offers_the_code_to_copy_instead_of_a_box(cx: &mut TestAppContext) {
        let open = claude_page(cx);
        open.store(cx, |s| s.accounts = vec![harness::account("work", "claude", false)]);
        open.edit(cx, |s, _| {
            s.providers.waiting.insert(
                "work".to_string(),
                LoginStart {
                    url: Some("https://claude.ai/device".to_string()),
                    output: Some("Open the page and enter ABCD-1234".to_string()),
                },
            );
        });
        assert!(
            open.shows(cx, "login-open-work"),
            "the sign-in page can be opened again"
        );
        assert!(open.shows(cx, "login-copy-work"), "the device code can be copied");
        assert!(
            !open.shows(cx, "send-code-work"),
            "a device code is typed on the page, not pasted back"
        );
    }

    #[gpui_kit::test]
    async fn the_agent_cli_offers_install_until_it_is_there_then_check_now(cx: &mut TestAppContext) {
        let open = claude_page(cx);
        let claude = |version: serde_json::Value| {
            harness::wire::<crate::net::types::CliState>(json!({
                "id": "claude", "name": "Claude Code", "version": version, "latest": "1.2.0",
                "keeper": "zorel", "behind": false, "update": false
            }))
        };
        open.edit(cx, |s, _| s.providers.clis = Some(vec![claude(json!(null))]));
        assert!(
            open.shows(cx, "cli-install-claude"),
            "a missing CLI is installed from its source"
        );
        open.edit(cx, |s, _| s.providers.clis = Some(vec![claude(json!("1.2.0"))]));
        assert!(open.shows(cx, "cli-check-claude"), "an installed CLI offers Check now");
        assert!(!open.shows(cx, "cli-install-claude"));
    }

    #[gpui_kit::test]
    async fn while_a_sign_in_is_open_the_accounts_are_read_again(cx: &mut TestAppContext) {
        let open = claude_page(cx);
        let mut waiting = harness::account("work", "claude", false);
        waiting.logging_in = true;
        open.store(cx, |s| s.accounts = vec![waiting]);
        open.edit(cx, |s, cx| s.watch_logins(cx));
        assert!(
            open.settings.read_with(cx, |s, _| s.providers.polling.is_some()),
            "a sign-in in the browser is watched: the accounts are read again until it lands"
        );
    }
}
