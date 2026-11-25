// The sidebar's foot (parity/sidebar.md › Foot): where you work (this computer or a team server, the place picker), Usage (a popover with every signed-in account's limit windows, the
// account most at risk marked on the icon), Pause / Resume all agents, Settings. Folded, the same in a column.
// ponytail: Usage's "See all" opens its screen once that exists; until then it isn't offered.
use gpui_kit::{assets::IconName, component::popover::Popover, prelude::FluentBuilder, *};
use rust_i18n::t;

use crate::ui::space;
use crate::ui::{
    button::{Button, Size},
    layout,
};

use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    labels::{Tone, pace_of, tone_of, window_label, window_minutes},
    net::types::{ProviderAccount, ProviderAccountKind},
    screens::sidebar::Sidebar,
    state::store::Store,
    theme::{self, tokens::Palette},
};

/// One limit window as the usage popover and the model picker show it: its id, percent used, reset time and pace.
pub(crate) type LimitWindow = (String, f64, Option<f64>, crate::labels::Pace);

/// The limit windows of an account at `now`, each with its pace.
pub(crate) fn windows_of(account: &ProviderAccount, now: f64) -> Vec<LimitWindow> {
    account
        .usage
        .iter()
        .flat_map(|u| u.windows.iter())
        .map(|w| {
            (
                w.id.clone(),
                w.used_percent,
                w.resets_at,
                pace_of(&w.id, w.used_percent, w.resets_at, now),
            )
        })
        .collect()
}

/// One account's windows with their pace, and its riskiest limited window.
struct Row<'a> {
    account: &'a ProviderAccount,
    windows: Vec<LimitWindow>,
    worst: Option<f64>,
    worst_tone: Option<Tone>,
}

fn rows(store: &Store) -> Vec<Row<'_>> {
    let now = format::now_ms();
    let mut rows: Vec<Row> = store
        .accounts
        .iter()
        .filter(|a| a.logged_in)
        .map(|account| {
            let windows = windows_of(account, now);
            let worst = windows
                .iter()
                .filter(|w| window_minutes(&w.0).is_some())
                .max_by(|a, b| a.3.risk.total_cmp(&b.3.risk));
            let (worst_risk, worst_tone) = (worst.map(|w| w.3.risk), worst.map(|w| tone_of(&w.3)));
            Row {
                account,
                windows,
                worst: worst_risk,
                worst_tone,
            }
        })
        .collect();
    rows.sort_by(|a, b| b.worst.unwrap_or(-1.).total_cmp(&a.worst.unwrap_or(-1.)));
    rows
}

fn tone_color(tone: Tone, p: &Palette) -> Rgba {
    match tone {
        Tone::Ok => p.text,
        Tone::Warning => p.warning,
        Tone::Critical => p.danger,
    }
}

/// An account's limit windows, drawn as the usage popover and the model picker both show them: each window its name, a
/// thin bar as full as it is in its pace's colour, and the percent (its reset time in a tooltip). An account with none
/// says why: it has no limits, or it is an API key.
pub(crate) fn limit_windows(account: &ProviderAccount, windows: &[LimitWindow], p: &Palette) -> Vec<AnyElement> {
    if windows.is_empty() {
        let key = if matches!(account.kind, ProviderAccountKind::ApiKey) {
            "nav.usageKey"
        } else {
            "nav.usageNoLimits"
        };
        return vec![
            div()
                .type_size(Step::Small)
                .text_color(p.text_muted)
                .child(t!(key).into_owned())
                .into_any_element(),
        ];
    }
    windows
        .iter()
        .map(|(id, _, resets, pace)| {
            let color = tone_color(tone_of(pace), p);
            let tip: SharedString = resets
                .map(|at| {
                    t!(
                        "usage.resets",
                        time = format::time(at, format::now_ms(), format::lang())
                    )
                    .into_owned()
                })
                .unwrap_or_else(|| window_label(id))
                .into();
            div()
                .id(SharedString::from(format!("usage-{}-{id}", account.id)))
                .test_support()
                .flex()
                .items_center()
                .gap(px(space::X2_5))
                .type_size(Step::Label)
                .child(
                    div()
                        .w(px(108.))
                        .flex_none()
                        .truncate()
                        .text_color(p.text_secondary)
                        .child(window_label(id)),
                )
                .child(
                    div().flex_1().h(px(4.)).rounded_full().bg(p.bg_control).child(
                        div()
                            .h_full()
                            .w(relative(pace.used.clamp(0., 1.) as f32))
                            .rounded_full()
                            .bg(color),
                    ),
                )
                .child(
                    div()
                        .w(px(34.))
                        .flex_none()
                        .text_right()
                        .font_weight(FontWeight::MEDIUM)
                        .text_color(color)
                        .child(format::percent(pace.used)),
                )
                .tooltip(move |window, cx| gpui_kit::component::tooltip::Tooltip::new(tip.clone()).build(window, cx))
                .into_any_element()
        })
        .collect()
}

impl Sidebar {
    pub(super) fn foot(&self, folded: bool, place: AnyElement, window: &Window, cx: &Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let store = self.store.read(cx);
        let rows = rows(store);
        let risk = rows.first().and_then(|r| r.worst_tone).filter(|t| *t != Tone::Ok);
        let refreshing = store.refreshing_limits;

        let list: Vec<AnyElement> = if rows.is_empty() {
            vec![
                div()
                    .py(px(space::X2))
                    .type_size(Step::Body)
                    .text_color(p.text_muted)
                    .child(t!("nav.usageNone").into_owned())
                    .into_any_element(),
            ]
        } else {
            rows.iter()
                .map(|r| {
                    let account = r.account;
                    let windows = limit_windows(account, &r.windows, p);
                    div()
                        .flex()
                        .flex_col()
                        .gap(px(space::X2))
                        .py(px(space::X3))
                        .border_t_1()
                        .border_color(p.border)
                        .child(
                            div()
                                .flex()
                                .items_center()
                                .gap(px(space::X2))
                                .child(crate::screens::model_picker::mark(&account.provider, 18., p.text))
                                .child(
                                    div()
                                        .type_size(Step::Body)
                                        .font_weight(FontWeight::MEDIUM)
                                        .truncate()
                                        .child(account.label.clone()),
                                ),
                        )
                        .children(windows)
                        .into_any_element()
                })
                .collect()
        };
        let store_entity = self.store.clone();
        let view = cx.entity().downgrade();
        let usage = Popover::new("usage")
            .anchor(Anchor::BottomLeft) // opens above the foot, folded or not
            .appearance(false)
            .open(self.usage_open)
            .on_open_change(move |open, _, cx| {
                let open = *open;
                let _ = view.update(cx, |this, cx| {
                    this.usage_open = open;
                    cx.notify();
                });
            })
            .trigger(
                Button::icon_only("usage-trigger", IconName::ChartColumn, t!("nav.usage").into_owned())
                    .size(if folded { Size::Md } else { Size::Sm }),
            )
            .child(
                layout::panel("usage-panel", p)
                    .w(px(320.))
                    .flex()
                    .flex_col()
                    .gap(px(space::X2))
                    .p(px(space::X3))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .justify_between()
                            .child(
                                div()
                                    .type_size(Step::Body)
                                    .font_weight(FontWeight::MEDIUM)
                                    .child(t!("nav.usage").into_owned()),
                            )
                            .child(if refreshing {
                                // Reading: the arrows turn, and it can't be pressed again until it's done.
                                let turning = crate::ui::icon::icon(IconName::RefreshCw, crate::ui::icon::SM)
                                    .text_color(p.text_dim);
                                let turning: AnyElement = if cx.reduce_motion() {
                                    turning.into_any_element()
                                } else {
                                    turning
                                        .with_animation(
                                            "usage-refresh-turn",
                                            Animation::new(crate::ui::motion::ms(900)).repeat(),
                                            |i, t| i.rotate(radians(t * std::f32::consts::TAU)),
                                        )
                                        .into_any_element()
                                };
                                div()
                                    .size(px(crate::theme::tokens::CONTROL_H_SM))
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .child(turning)
                                    .into_any_element()
                            } else {
                                Button::icon_only(
                                    "usage-refresh",
                                    IconName::RefreshCw,
                                    t!("usage.refresh").into_owned(),
                                )
                                .size(Size::Xs)
                                .disabled(rows.is_empty())
                                .on_click(move |_, _, cx| store_entity.update(cx, |s, cx| s.refresh_limits(cx)))
                                .into_any_element()
                            }),
                    )
                    .child(div().flex().flex_col().children(list))
                    .child(
                        Button::new("usage-open", t!("nav.usageOpen").into_owned())
                            .icon(IconName::ChartColumn)
                            .variant(crate::ui::button::Variant::Secondary)
                            .size(Size::Sm)
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.usage_open = false;
                                cx.emit(crate::screens::sidebar::SidebarEvent::Navigate(
                                    crate::route::Route::Usage { agent: None },
                                ))
                            })),
                    ),
            );
        let usage = div().relative().child(usage).when_some(risk, |c, tone| {
            c.child(
                div()
                    .absolute()
                    .top(px(5.))
                    .right(px(5.))
                    .size(px(8.))
                    .rounded_full()
                    .bg(tone_color(tone, p))
                    .border_2()
                    .border_color(theme::frame(p)),
            )
        });
        let pause = folded.then(|| pause_button(&self.store, Size::Md, cx));
        let settings = Button::icon_only("settings", IconName::Settings, t!("nav.settings").into_owned())
            .size(if folded { Size::Md } else { Size::Sm })
            .on_click(cx.listener(|_, _, _, cx| {
                cx.emit(crate::screens::sidebar::SidebarEvent::Navigate(
                    crate::route::Route::Settings {
                        section: crate::screens::settings::Section::General,
                        provider: None,
                        skill: None,
                    },
                ))
            }));
        // Folded, the update's download mark leads the column (ui/update_card.rs, the web's UpdateItem). Then where you
        // work (this computer or a team server) on the left, then the tools.
        let update = folded.then(|| crate::ui::update_card::rail_mark(window, cx)).flatten();
        div()
            .flex()
            .flex_none()
            .items_center()
            .gap(px(space::X1))
            .when(folded, |f| f.flex_col())
            .children(update)
            .child(place)
            .when(!folded, |f| f.child(div().flex_1()))
            .child(usage)
            .children(pause)
            .child(settings)
            .into_any_element()
    }
}

/// Pause / Resume every agent (the engine's pause): the sidebar's head has it open, the foot's column folded. While
/// paused, the content card shows a fixed notice with Resume (app.rs `paused_notice`).
pub(crate) fn pause_button(store: &Entity<Store>, size: Size, cx: &App) -> Button {
    let paused = store.read(cx).paused;
    let store = store.clone();
    Button::icon_only(
        "pause",
        if paused { IconName::Play } else { IconName::Pause },
        if paused {
            t!("pause.resume").into_owned()
        } else {
            t!("pause.all").into_owned()
        },
    )
    .size(size)
    .on_click(move |_, _, cx| store.update(cx, |s, cx| s.set_paused(!paused, cx)))
}

#[cfg(test)]
mod tests {
    use gpui_kit::{
        AppContext as _, Context, IntoElement, ParentElement as _, Render, TestAppContext, Window, base::Root, div,
        test::TestWindowExt,
    };
    use serde_json::json;

    use super::{limit_windows, windows_of};
    use crate::{format, net::types::ProviderAccount, screens::home::harness, theme};

    /// A subscription account as the engine lists it, with the limit windows it reads.
    fn account(windows: serde_json::Value) -> ProviderAccount {
        harness::wire(json!({
            "createdAt": 1.0, "id": "acc-1", "identity": null, "installed": true, "isDefault": true,
            "kind": "subscription", "label": "Claude", "limitedUntil": null, "loggedIn": true, "loggingIn": false,
            "provider": "claude-cli", "usage": { "readAt": 1.0, "windows": windows }
        }))
    }

    /// The windows an account's picker pane draws (the same function the usage popover uses).
    struct Windows {
        account: ProviderAccount,
    }

    impl Render for Windows {
        fn render(&mut self, window: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            let windows = windows_of(&self.account, format::now_ms());
            div().children(limit_windows(&self.account, &windows, theme::palette(window)))
        }
    }

    /// An account's limit windows are drawn one row each, by window; an account with no window draws none (it says why
    /// in text).
    #[gpui_kit::test]
    async fn an_accounts_limit_windows_are_drawn_one_row_each(cx: &mut TestAppContext) {
        harness::globals(cx);
        let read = |cx: &mut TestAppContext, account: ProviderAccount| {
            let window = cx.update(|cx| {
                let (window, _) =
                    gpui_kit::open_window(harness::options(), cx, move |_, cx| cx.new(|_| Windows { account }))
                        .expect("the window opens");
                window.downcast::<Root>().expect("the root")
            });
            harness::frame(cx, window, |w| {
                (
                    w.try_find("usage-acc-1-5h".to_string()).is_some(),
                    w.try_find("usage-acc-1-7d".to_string()).is_some(),
                )
            })
        };
        let both = account(json!([
            { "id": "5h", "usedPercent": 42.0, "resetsAt": null },
            { "id": "7d", "usedPercent": 91.0, "resetsAt": null }
        ]));
        assert_eq!(read(cx, both), (true, true), "each window is a row");
        assert_eq!(read(cx, account(json!([]))), (false, false), "no window, no row");
    }
}
