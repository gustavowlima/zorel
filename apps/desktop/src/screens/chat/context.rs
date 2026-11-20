// The context meter beside the model in the message box (the web app's src/features/context-meter.tsx): a 20px ring with
// how full the next turn's context is (the warning tone from 80%), opening a popover with the parts Zorel puts in it
// (instructions, memories, skills, summary, messages) against the model's window, the free room, what the last reply
// read, when Zorel compacts on its own, and two ways out: compact now or start a new chat. The server estimates the
// numbers from the turn it would send (~4 characters a token); the screen reads them on open and after each turn.
// Tokens are a dev tool (design spec phase 3 §1): without them the parts show as shares and the counts stay out.
use super::*;

use crate::net::types::{ContextUsage, ContextUsagePartsItemId as Part};
use crate::ui::type_scale::{Step as TypeScale, TypeStep};

const ALERT: f64 = 0.8;

impl ChatScreen {
    /// Reads the chat's context usage again.
    pub(super) fn load_context(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        let path = format!("/api/chats/{}/context", self.chat_id);
        cx.spawn(async move |this, cx| {
            match runtime::spawn(async move { http.get::<ContextUsage>(&path).await }).await {
                Ok(Ok(usage)) => {
                    let _ = this.update(cx, |this, cx| {
                        this.context.replace(Some(usage));
                        cx.notify();
                    });
                }
                Ok(Err(e)) => eprintln!("context: {e}"),
                Err(_) => {}
            }
        })
        .detach();
    }
}

fn color_of(part: Part, p: &Palette) -> Rgba {
    match part {
        Part::Instructions => p.series_1,
        Part::Memories => p.series_3,
        Part::Skills => p.series_7,
        Part::Summary => p.series_4,
        Part::Messages => p.text_secondary,
    }
}

fn key_of(part: Part) -> &'static str {
    match part {
        Part::Instructions => "context.parts.instructions",
        Part::Memories => "context.parts.memories",
        Part::Skills => "context.parts.skills",
        Part::Summary => "context.parts.summary",
        Part::Messages => "context.parts.messages",
    }
}

fn ratio_of(usage: &ContextUsage) -> Option<f64> {
    usage
        .window_tokens
        .filter(|w| *w > 0.)
        .map(|w| (usage.used_tokens / w).min(1.))
}

/// The meter: the ring as a popover's trigger, the details inside.
pub(super) fn meter(
    chat: WeakEntity<ChatScreen>,
    usage: Option<ContextUsage>,
    dev: bool,
    window: &mut Window,
) -> AnyElement {
    let p = theme::palette(window);
    let ratio = usage.as_ref().and_then(ratio_of);
    let label = match (&usage, ratio) {
        (Some(_), Some(r)) => t!("context.used", percent = format::percent(r)).into_owned(),
        (Some(u), None) if dev => t!("context.tokensOnly", tokens = format::compact(u.used_tokens)).into_owned(),
        _ => t!("context.title").into_owned(),
    };
    let tone = if ratio.is_some_and(|r| r >= ALERT) {
        p.warning
    } else {
        p.text_muted
    };
    let trigger = Button::mark(
        "context-meter",
        crate::ui::ring::ring(ratio.unwrap_or(0.) as f32, 20., 2.5, tone, p.control_active),
        // "Context · 42% used"; only "Context" when the label is that already.
        if label == t!("context.title") {
            label
        } else {
            format!("{} · {label}", t!("context.title"))
        },
    )
    .round();
    // Opening the meter reads the context again: it may have moved since the chat last looked (the web's refetch on open).
    let reload = chat.clone();
    gpui_kit::component::popover::Popover::new("context-popover")
        .anchor(Anchor::BottomRight)
        .offset(px(6.))
        .appearance(false)
        .on_open_change(move |open, _, cx| {
            if *open {
                let _ = reload.update(cx, |this, cx| this.load_context(cx));
            }
        })
        .trigger(trigger)
        .content(move |_, window, cx| {
            let popover = cx.entity();
            details(chat.clone(), usage.clone(), dev, popover, window)
        })
        .into_any_element()
}

fn details(
    chat: WeakEntity<ChatScreen>,
    usage: Option<ContextUsage>,
    dev: bool,
    popover: Entity<gpui_kit::component::popover::PopoverState>,
    window: &mut Window,
) -> AnyElement {
    let p = theme::palette(window);
    let panel = crate::ui::layout::panel("context-details", p)
        .w(px(320.))
        .flex()
        .flex_col();
    let Some(usage) = usage else {
        return panel
            .child(
                div()
                    .p(px(space::X4))
                    .text_color(p.text_muted)
                    .child(t!("context.reading").into_owned()),
            )
            .into_any_element();
    };
    let ratio = ratio_of(&usage);
    let total = usage.window_tokens.unwrap_or(usage.used_tokens).max(1.);
    let parts: Vec<_> = usage.parts.iter().filter(|x| x.tokens > 0.).collect();
    let free = usage.window_tokens.map(|w| (w - usage.used_tokens).max(0.));
    let dot = |c: Rgba| div().flex_none().size(px(8.)).rounded_full().bg(c);
    let line = |mark: Div, name: String, tokens: f64| {
        div()
            .flex()
            .items_center()
            .gap(px(space::X2_5))
            .type_size(TypeScale::Body)
            .child(mark)
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .truncate()
                    .text_color(p.text_secondary)
                    .child(name),
            )
            .child(div().tabular_nums().child(if dev {
                format::compact(tokens)
            } else {
                format::percent(tokens / total)
            }))
    };
    let (compact, fresh) = (chat.clone(), chat);
    let (close_a, close_b) = (popover.clone(), popover);
    panel
        .child(
            div()
                .flex()
                .flex_col()
                .gap(px(space::X3))
                .p(px(space::X3))
                .child(
                    div()
                        .flex()
                        .items_baseline()
                        .justify_between()
                        .gap(px(space::X3))
                        .child(
                            div()
                                .font_weight(FontWeight::SEMIBOLD)
                                .child(t!("context.title").into_owned()),
                        )
                        .when_some(ratio, |d, r| {
                            d.child(
                                div()
                                    .type_size(TypeScale::Body)
                                    .text_color(if r >= ALERT { p.warning } else { p.text_muted })
                                    .child(t!("context.used", percent = format::percent(r)).into_owned()),
                            )
                        }),
                )
                // One whole split into its parts, the free room as the track.
                .child(
                    div()
                        .flex()
                        .gap(px(2.))
                        .h(px(6.))
                        .rounded_full()
                        .overflow_hidden()
                        .bg(p.bg_control)
                        .children(parts.iter().map(|x| {
                            div()
                                .h_full()
                                .min_w(px(4.))
                                .w(relative((x.tokens / total) as f32))
                                .rounded_full()
                                .bg(color_of(x.id, p))
                        })),
                )
                .when(dev, |d| {
                    d.child(
                        div()
                            .type_size(TypeScale::Body)
                            .text_color(p.text_muted)
                            .child(match usage.window_tokens {
                                Some(w) => t!(
                                    "context.ofWindow",
                                    used = format::compact(usage.used_tokens),
                                    window = format::compact(w)
                                )
                                .into_owned(),
                                None => {
                                    t!("context.windowUnknown", used = format::compact(usage.used_tokens)).into_owned()
                                }
                            }),
                    )
                })
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .gap(px(space::X1_5))
                        .children(
                            parts
                                .iter()
                                .map(|x| line(dot(color_of(x.id, p)), t!(key_of(x.id)).into_owned(), x.tokens)),
                        )
                        .when_some(free, |d, f| {
                            d.child(line(dot(p.bg_control), t!("context.free").into_owned(), f))
                        }),
                )
                .when_some(usage.last_input_tokens.filter(|_| dev), |d, n| {
                    d.child(
                        div()
                            .type_size(TypeScale::Body)
                            .text_color(p.text_secondary)
                            .child(t!("context.lastRead", tokens = format::compact(n)).into_owned()),
                    )
                })
                .child(div().type_size(TypeScale::Body).text_color(p.text_muted).child(format!(
                    "{} {}",
                    t!(
                        "context.autoCompact",
                        after = usage.compact_after,
                        now = usage.messages_since_summary
                    ),
                    t!("context.estimate")
                ))),
        )
        .child(
            div()
                .flex()
                .flex_col()
                .pt(px(space::X1))
                .border_t_1()
                .border_color(p.border)
                .child(
                    crate::ui::nav::NavRow::new("context-compact", t!("context.compactNow").into_owned())
                        .icon(IconName::Minimize2)
                        .on_click(move |_, window, cx| {
                            close_a.update(cx, |s, cx| s.dismiss(window, cx));
                            let _ = compact.update(cx, |this, cx| this.compact(cx));
                        }),
                )
                .child(
                    crate::ui::nav::NavRow::new("context-new", t!("context.newChat").into_owned())
                        .icon(IconName::SquarePen)
                        .on_click(move |_, window, cx| {
                            close_b.update(cx, |s, cx| s.dismiss(window, cx));
                            let _ = fresh.update(cx, |this, cx| {
                                let project_id = this
                                    .store
                                    .read(cx)
                                    .chat(&this.chat_id)
                                    .and_then(|c| c.project_id.clone());
                                cx.emit(ChatEvent::Navigate(crate::route::Route::Home { project_id }))
                            });
                        }),
                ),
        )
        .into_any_element()
}

#[cfg(test)]
mod tests {
    use gpui_kit::{
        AppContext as _, Context, IntoElement, Render, TestAppContext, WeakEntity, Window, div, prelude::*,
    };
    use rust_i18n::t;
    use serde_json::json;

    use std::time::{Duration, Instant};

    use super::meter;
    use crate::format;
    use crate::net::types::{Chat, ContextUsage};
    use crate::screens::agents::testing::{Sent, frame, host, recording_engine_with, store_at};
    use crate::screens::chat::ChatScreen;
    use crate::state::prefs::Prefs;
    use gpui_kit::{WindowHandle, base::Root, test::TestWindowExt as _};

    /// The meter alone, over a chat that has no window size to take a share of (so only its tokens can say how full).
    struct Meter {
        usage: Option<ContextUsage>,
        dev: bool,
    }

    impl Render for Meter {
        fn render(&mut self, window: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            div().child(meter(WeakEntity::new_invalid(), self.usage.clone(), self.dev, window))
        }
    }

    /// The accessible name of the meter's button, in Simple or Advanced mode.
    fn meter_name(cx: &mut TestAppContext, dev: bool) -> String {
        let usage: ContextUsage = serde_json::from_value(json!({
            "model": "claude-cli/sonnet", "windowTokens": null, "usedTokens": 12000, "parts": [],
            "messagesSinceSummary": 3, "compactAfter": 80000, "lastInputTokens": null
        }))
        .expect("a context usage");
        let window = host(cx, move |_, cx| {
            cx.new(|_| Meter {
                usage: Some(usage),
                dev,
            })
        });
        frame(cx, window);
        cx.update_window(window.into(), |_, window, _| {
            window
                .find("context-meter".to_string())
                .label()
                .expect("the meter has a name")
                .to_string()
        })
        .expect("the window is open")
    }

    // The meter's tokens are an Advanced reading (owner decision 3): Simple names the meter "Context", Advanced adds
    // the count to it.
    fn the_context_count_is_advanced_only_checks(cx: &mut TestAppContext) {
        cx.update(|cx| cx.set_global(Prefs::default()));
        let title = t!("context.title").into_owned();
        assert_eq!(meter_name(cx, false), title, "Simple names only the meter");
        let tokens = t!("context.tokensOnly", tokens = format::compact(12000.)).into_owned();
        assert_eq!(
            meter_name(cx, true),
            format!("{title} · {tokens}"),
            "Advanced adds the tokens"
        );
    }

    #[gpui_kit::test]
    async fn the_context_count_is_advanced_only(cx: &mut TestAppContext) {
        the_context_count_is_advanced_only_checks(cx);
    }

    /// The chat's context as the engine answers it: 12000 tokens, and no window size to take a share of.
    fn context_answer(sent: &Sent) -> Option<String> {
        (sent.method == "GET" && sent.path == "/api/chats/chat-1/context").then(|| {
            json!({
                "model": "claude-cli/sonnet", "windowTokens": null, "usedTokens": 12000, "parts": [],
                "messagesSinceSummary": 3, "compactAfter": 80000, "lastInputTokens": null
            })
            .to_string()
        })
    }

    /// Lets the requests in flight land: the engine's answer arrives on its own thread, within a few milliseconds.
    fn let_requests_land(cx: &mut TestAppContext) {
        let until = Instant::now() + Duration::from_millis(200);
        while Instant::now() < until {
            cx.run_until_parked();
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    /// The meter's accessible name in the chat's composer, drawn now.
    fn composer_meter_name(cx: &mut TestAppContext, window: WindowHandle<Root>) -> String {
        frame(cx, window);
        cx.update_window(window.into(), |_, window, _| {
            window
                .find("context-meter".to_string())
                .label()
                .expect("the meter has a name")
                .to_string()
        })
        .expect("the window is open")
    }

    // The composer's meter gets the mode from the chat (chat.rs's tools row): opening it reads the chat's context, and
    // its count shows only in Advanced mode.
    fn the_composers_meter_counts_tokens_only_in_advanced_mode_checks(cx: &mut TestAppContext) {
        let (url, _sent) = recording_engine_with(context_answer);
        let chat: Chat = serde_json::from_value(json!({
            "id": "chat-1", "projectId": null, "agentIds": [], "title": "Ideas", "parentId": null,
            "accountId": null, "effort": null, "access": null, "model": "claude-cli/sonnet", "summary": "",
            "summaryUntil": 0, "learnedUntil": 0, "position": null, "worktree": null,
            "agentWorktrees": {}, "resumeAt": null, "preview": null, "lastAt": 5, "createdAt": 0
        }))
        .expect("a chat");
        cx.update(|cx| cx.set_global(Prefs::default()));
        let store = store_at(cx, &url, |s| {
            s.loaded = true;
            s.chats.chats = vec![chat];
        });
        let window = host(cx, move |window, cx| {
            cx.new(|cx| ChatScreen::new("chat-1".to_string(), store, window, cx))
        });
        // Opening the meter reads the context; the answer then gives it its count.
        cx.update_window(window.into(), |_, window, cx| window.click("context-meter", cx))
            .expect("the window is open");
        let_requests_land(cx);
        let title = t!("context.title").into_owned();
        assert_eq!(composer_meter_name(cx, window), title, "Simple names only the meter");
        cx.update(|cx| Prefs::update(cx, |p| p.advanced = true));
        let tokens = t!("context.tokensOnly", tokens = format::compact(12000.)).into_owned();
        assert_eq!(
            composer_meter_name(cx, window),
            format!("{title} · {tokens}"),
            "Advanced adds the count to it"
        );
    }

    #[gpui_kit::test]
    async fn the_composers_meter_counts_tokens_only_in_advanced_mode(cx: &mut TestAppContext) {
        the_composers_meter_counts_tokens_only_in_advanced_mode_checks(cx);
    }
}
