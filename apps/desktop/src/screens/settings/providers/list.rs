// Settings › Providers, the list: the signed-in subscriptions in the order Zorel uses them, the other providers as
// cards, the API keys of the vendors that also have a subscription, then the agent CLI. Each opens its page.
use super::*;
use crate::ui::{icon, layout};

/// Every provider with what it has here.
type States = [(&'static Provider, ProviderState)];

impl Settings {
    pub(super) fn provider_list(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        if !self.store.read(cx).loaded {
            return crate::ui::skeleton::rows("providers-sk", 5, window, cx);
        }
        let states: Vec<(&'static Provider, ProviderState)> =
            PROVIDERS.iter().map(|pr| (pr, self.state_of(pr, cx))).collect();
        let subscriptions = self.subscription_rows(&states, p, cx);
        let cards = self.provider_cards(&states, p, cx);
        let keys = self.key_rows(&states, p, cx);
        let retry = (self.providers.keys_failed || self.providers.clis_failed).then(|| {
            let view = cx.entity().downgrade();
            layout::retry_row(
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
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .children(retry)
            .when(!subscriptions.is_empty(), |d| {
                d.child(layout::section_note(
                    p,
                    t!("providers.subscriptions").into_owned(),
                    t!("providers.subscriptionsNote").into_owned(),
                    None,
                    card(subscriptions, ROW_INSET, p),
                ))
            })
            .when(!cards.is_empty(), |d| {
                d.child(layout::section(
                    p,
                    t!("providers.others").into_owned(),
                    None,
                    div().grid().grid_cols(2).gap(px(space::X3)).children(cards),
                ))
            })
            .when(!keys.is_empty(), |d| {
                d.child(layout::section_note(
                    p,
                    t!("providers.apiKeys").into_owned(),
                    t!("providers.apiKeysNote").into_owned(),
                    None,
                    card(keys, space::X3, p),
                ))
            })
            .child(cli)
            .into_any_element()
    }

    /// The provider's logo tile.
    fn provider_tile(pr: &Provider, p: &theme::tokens::Palette) -> AnyElement {
        crate::screens::model_picker::mark(pr.mark, tokens::CONN_TILE, p.text)
    }

    /// One row per signed-in account of a vendor that has a subscription: who, how many agents use it, Manage.
    fn subscription_rows(
        &self,
        states: &States,
        p: &theme::tokens::Palette,
        cx: &mut Context<Self>,
    ) -> Vec<AnyElement> {
        let mut rows = Vec::new();
        for (pr, s) in states.iter().filter(|(pr, _)| pr.has_subscription_and_key()) {
            for a in s.accounts.iter().filter(|a| a.logged_in) {
                let users = self
                    .store
                    .read(cx)
                    .agents
                    .iter()
                    .filter(|x| x.account_id.as_deref() == Some(a.id.as_str()))
                    .count();
                let name = t!(format!("providers.names.{}", pr.id)).into_owned();
                let title = if a.label == name || a.label.is_empty() {
                    name
                } else {
                    format!("{name} · {}", a.label)
                };
                let open = pr.id;
                rows.push(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X3_5))
                        .px(px(space::X3))
                        .py(px(space::X3))
                        .child(Self::provider_tile(pr, p))
                        .child(
                            div()
                                .flex()
                                .flex_col()
                                .flex_1()
                                .min_w_0()
                                .child(div().font_weight(FontWeight::MEDIUM).truncate().child(title))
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
                                .child(icon::icon(IconName::Check, icon::XS))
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
        rows
    }

    /// The other providers: a card each, its one action in the corner. A vendor with a signed-in subscription is
    /// already listed above.
    fn provider_cards(&self, states: &States, p: &theme::tokens::Palette, cx: &mut Context<Self>) -> Vec<AnyElement> {
        // The agent CLIs with an update: their provider's line says so.
        let updating = |pr: &Provider| pr.program.is_some_and(|id| self.cli_update(id));
        let signed =
            |pr: &Provider, s: &ProviderState| pr.has_subscription_and_key() && s.accounts.iter().any(|a| a.logged_in);
        states
            .iter()
            .filter(|(pr, s)| !signed(pr, s))
            .map(|&(pr, ref s)| {
                let warning = summary(pr, s).1 || updating(pr);
                // What it is, and where it stands when that isn't obvious (a local server or a CLI).
                let what = t!(format!("providers.blurb.{}", pr.id)).into_owned();
                let hint = if pr.account.is_none() && pr.key.is_none() {
                    format!("{what} · {}", summary(pr, s).0.to_lowercase())
                } else {
                    what
                };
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
                layout::card(p)
                    .id(SharedString::from(format!("provider-{}", pr.id)))
                    .p(px(space::X4))
                    .flex()
                    .flex_col()
                    .gap(px(space::X4))
                    .child(
                        div()
                            .flex()
                            .items_start()
                            .justify_between()
                            .child(Self::provider_tile(pr, p))
                            .child(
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
            .collect()
    }

    /// The vendors with both a subscription and a key: the key's state and the move that fits.
    fn key_rows(&self, states: &States, p: &theme::tokens::Palette, cx: &mut Context<Self>) -> Vec<AnyElement> {
        states
            .iter()
            .filter(|(pr, _)| pr.has_subscription_and_key())
            .map(|(pr, s)| {
                let set = s.key.as_ref().is_some_and(|k| k.set);
                let open = pr.id;
                row(
                    t!(format!("providers.vendors.{}", pr.id)).into_owned(),
                    if set {
                        t!("providers.keyKept")
                    } else {
                        t!("providers.noKeyShort")
                    }
                    .into_owned(),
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
            .collect()
    }
}
