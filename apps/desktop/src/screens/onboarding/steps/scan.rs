use super::super::*;

impl Onboarding {
    /// Your AIs: what this computer already has, found live (the AIs' sign-ins and local models), in one card.
    pub(in crate::screens::onboarding) fn scan(
        &mut self,
        p: &Palette,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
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

    /// Claude or ChatGPT: found and signed in, or installed and signed out (Sign in), or missing (Install).
    pub(in crate::screens::onboarding) fn subscription(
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
    pub(in crate::screens::onboarding) fn antigravity(&mut self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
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
    pub(in crate::screens::onboarding) fn local(
        &mut self,
        loaded: bool,
        p: &Palette,
        cx: &mut Context<Self>,
    ) -> AnyElement {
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

/// One AI in the list: its mark on a light tile, its name and where it stands, and the one move that fits.
pub(in crate::screens::onboarding) fn engine_line(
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
pub(in crate::screens::onboarding) fn radar(p: &Palette) -> Div {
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

/// "Allowed" / "Connected" / "Ready": a success disc with its check, then the word.
pub(in crate::screens::onboarding) fn ok_badge(label: String, p: &Palette) -> AnyElement {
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
