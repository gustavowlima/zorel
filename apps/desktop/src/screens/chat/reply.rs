// A finished reply: who answers, its text cut where its steps began, and the notes between replies.
use super::*;
use crate::ui::type_scale::{Step as TypeScale, TypeStep};

/// A reply's frame (prototype): the head is the face (26), the name (500) and the time (muted) on one line, and the
/// column sits under it, inset by the face and its gap. `time` is the head's; a reply that continues has no head.
pub(super) fn reply_frame(
    key: &str,
    who: Option<(usize, String, Rgba, Option<String>)>,
    time: Option<String>,
    state: FaceState,
    column: Vec<AnyElement>,
    tail: Vec<AnyElement>,
    p: &Palette,
) -> AnyElement {
    // A thin line in the agent's colour runs from the face down the whole reply (the prototype's), so each turn reads as one block.
    let line_hue = who.as_ref().map(|(_, _, hue, _)| *hue);
    let head = who.map(|(tone, name, _, model)| {
        div()
            .flex()
            .items_center()
            .gap(px(space::X2))
            .child(
                AgentFace::new(SharedString::from(format!("face-{key}")), tone)
                    .size(crate::ui::face::FACE_M)
                    .state(state),
            )
            .child(div().font_weight(FontWeight::MEDIUM).text_color(p.text).child(name))
            .when_some(time, |r, t| {
                r.child(div().type_size(TypeScale::Small).text_color(p.text_muted).child(t))
            })
            .when_some(model, |r, m| {
                r.child(div().type_size(TypeScale::Small).text_color(p.text_dim).child(m))
            })
    });
    div()
        .flex()
        .flex_col()
        .gap(px(space::X2))
        .children(head)
        .child(
            div()
                .relative()
                .children(line_hue.map(|hue| {
                    div()
                        .absolute()
                        .top_0()
                        .bottom_0()
                        .left(px(crate::ui::face::FACE_M / 2. - 1.))
                        .w(px(2.))
                        .rounded_full()
                        .bg(crate::ui::motion::fade(hue, 0.5))
                }))
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .min_w_0()
                        .gap(px(space::X2))
                        .pl(px(crate::ui::face::FACE_M) + px(space::X2))
                        .children(column),
                ),
        )
        // What hangs under the text (the hover actions, the link to a pending decision) is outside the agent's line,
        // which ends with the last line of text.
        .child(
            div()
                .flex()
                .flex_col()
                .gap(px(space::X2))
                .pl(px(crate::ui::face::FACE_M) + px(space::X2))
                .children(tail),
        )
        .into_any_element()
}

/// A centred line in the timeline (handoffs, failover moves, an agent's own copy): hairlines either side.
pub(super) fn separator(text: String, window: &Window) -> AnyElement {
    let p = theme::palette(window);
    div()
        .flex()
        .items_center()
        .gap(px(space::X3))
        .type_size(TypeScale::Body)
        .text_color(p.text_muted)
        .child(div().flex_1().h(px(1.)).bg(p.border))
        .child(div().max_w(px(576.)).text_center().child(text))
        .child(div().flex_1().h(px(1.)).bg(p.border))
        .into_any_element()
}

// The row as the list draws it: it reads the chat's shared state (feed.rs), never the chat entity.
impl Feed {
    /// A note in words (the web's TimelineNote).
    pub(super) fn note_text(&self, i: usize, cx: &App) -> String {
        use crate::{net::types::SubscribeChatItemVia as Via, state::chat::Note};
        let store = self.store.read(cx);
        match &self.log.borrow().notes[i] {
            Note::Failover { switch, .. } => crate::labels::switch_text(switch, store),
            Note::Worktree { agent_id, branch, .. } => t!(
                "chat.ownCopy",
                agent = store.agent_name(Some(agent_id)),
                branch = branch
            )
            .into_owned(),
            Note::Handoff {
                from,
                to,
                via,
                reason,
                stop,
                ..
            } => {
                use crate::net::types::SubscribeChatItemStop as Stop;
                let to = to
                    .iter()
                    .map(|id| store.agent_name(Some(id)))
                    .collect::<Vec<_>>()
                    .join(", ");
                let from = store.agent_name(from.as_deref());
                // The engine says why it stopped: repeat, stall, same (one agent's answer repeated), time (2 h without you) or budget (mentions: names past the cap weren't called). Anything else keeps the general line.
                match (via, stop) {
                    (Via::Limit, Some(Stop::Mentions)) => return t!("chat.stopMentions", to = to).into_owned(),
                    (Via::Limit, Some(Stop::Repeat)) => return t!("chat.stopRepeat").into_owned(),
                    (Via::Limit, Some(Stop::Stall)) => return t!("chat.stopStall").into_owned(),
                    (Via::Limit, Some(Stop::Same)) => return t!("chat.stopSame").into_owned(),
                    (Via::Limit, Some(Stop::Time)) => return t!("chat.stopTime").into_owned(),
                    (Via::Limit, Some(Stop::Budget)) => return t!("chat.stopBudget").into_owned(),
                    // An older engine's stop without its reason.
                    (Via::Limit, None) => return t!("chat.chainStopped").into_owned(),
                    _ => {}
                }
                match (via, reason.as_deref()) {
                    (Via::Reply, _) => t!("chat.handedBack", from = from, to = to).into_owned(),
                    (Via::Route, Some(r)) => t!("chat.routedWhy", to = to, reason = r).into_owned(),
                    (Via::Route, None) => t!("chat.routed", to = to).into_owned(),
                    _ => t!("chat.handoff", from = from, to = to).into_owned(),
                }
            }
        }
    }
    /// The agents a reply may mention, in their colours; a click starts a chat with one.
    pub(super) fn mentions(&self, window: &Window, cx: &mut App) -> markdown::Mentions {
        let p = theme::palette(window);
        let store = self.store.read(cx);
        let people = store
            .agents
            .iter()
            .filter(|a| a.archived_at.is_none())
            .map(|a| {
                let tone = store.tone(Some(&a.id));
                markdown::Person {
                    handle: crate::state::crew::handle_of(&a.name).to_lowercase(),
                    id: a.id.clone(),
                    name: a.name.clone(),
                    tone,
                    hue: face::hue(p, tone),
                }
            })
            .collect();
        // A mention opens the agent's page (the web's agent link), not a new chat with it.
        let view = self.chat.clone();
        let tasks = self.chat.clone();
        markdown::Mentions {
            people,
            open: Rc::new(move |id, _, cx| {
                let route = crate::route::Route::Agent { id };
                let _ = view.update(cx, |_, cx| cx.emit(ChatEvent::Navigate(route)));
            }),
            // A link to a task (`#/chat/<id>`) opens its conversation in the chat's task drawer (task.rs).
            open_task: Rc::new(move |id, window, cx| {
                let _ = tasks.update(cx, |this, cx| this.open_task(id, window, cx));
            }),
            task_titles: self.chat_titles(cx),
        }
    }
    /// A finished reply: who (unless solo or continuing), its text and steps as they happened, how it ended.
    pub(super) fn reply_row(&self, i: usize, m: &Message, window: &mut Window, cx: &mut App) -> AnyElement {
        if zorel_model::trace::is_pass(m) {
            return self.pass_line(m, window, cx);
        }
        let p = theme::palette(window);
        let mentions = self.mentions(window, cx);
        let continued = self.continues(i, m);
        let last = i + 1 == self.log.borrow().messages.len() && !self.busy();
        let mut column: Vec<AnyElement> = Vec::new();

        // The text cut where steps began; the long thoughts go on top of the first group.
        let work: Vec<Step> = m
            .steps
            .iter()
            .filter(|s| s.tool != "thought" && s.tool != "reply")
            .cloned()
            .collect();
        let thoughts: Vec<Step> = m.steps.iter().filter(|s| s.tool == "thought").cloned().collect();
        // A teammate's report on a task shows as its card, in place of the text.
        let report = task::report(&m.text);
        let text = if report.is_some() {
            String::new()
        } else {
            m.text.clone()
        };
        let pieces = steps::interleave(&text, &work, |s| s.at.map(|a| a.max(0.) as usize));
        let groups = pieces.iter().filter(|p| matches!(p, Piece::Steps(_))).count();
        let mut first = true;
        for (n, piece) in pieces.into_iter().enumerate() {
            match piece {
                Piece::Text(text) => {
                    let key = format!("{}-t{n}", m.id);
                    let mut parsed = self.parsed.borrow_mut();
                    let blocks = parsed.entry(key.clone()).or_insert_with(|| markdown::parse(&text));
                    column.push(markdown::render_with(&key, blocks, Some(&mentions), window).into_any_element());
                }
                // A reply with a turn shows its steps in the trace (its chip, below); an older one keeps its fold.
                Piece::Steps(_) if m.turn_id.is_some() => {}
                Piece::Steps(group) => {
                    let mut all = if first { thoughts.clone() } else { Vec::new() };
                    all.extend(group);
                    first = false;
                    let took = if groups == 1 {
                        m.duration_ms
                    } else {
                        Some(all.iter().filter_map(|s| s.ms).sum())
                    };
                    column.push(self.activity(&format!("{}-g{n}", m.id), &all, took, window, cx));
                }
            }
        }

        if let Some(r) = report {
            column.push(self.task_card(&format!("{}-task", m.id), &r, window));
        }
        column.extend(self.trace_chip(i, window));
        column.extend(self.turn_changes(m, window));
        column.extend(self.browser_card(i, m, window, cx));

        // How it ended: a warning line, or the failure as one quiet card — a red mark, the error in the body's own
        // voice (not code), and Retry beside it when it's the last turn.
        if let Some((tone, text)) = steps::ending(m.error.as_deref()) {
            let retry = (last && m.error.as_deref() != Some("monthly_limit")).then(|| {
                let id = m.id.clone();
                let label = if m.error.as_deref() == Some("reply_limit") {
                    "chat.continue"
                } else {
                    "chat.retry"
                };
                Button::new(SharedString::from(format!("retry-{}", m.id)), t!(label).into_owned())
                    .icon(IconName::RefreshCw)
                    .variant(Variant::Secondary)
                    .size(Size::Sm)
                    .on_click(self.intent(move |this, _, _, _| this.retry(id.clone())))
            });
            // A monthly limit is raised on the agent's page (the web's Raise the limit); it never retries on its own.
            let raise = (last && m.error.as_deref() == Some("monthly_limit"))
                .then(|| m.agent_id.clone())
                .flatten()
                .map(|agent| {
                    Button::new(
                        SharedString::from(format!("raise-{}", m.id)),
                        t!("chat.raiseLimit").into_owned(),
                    )
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .on_click(self.intent(move |_, _, _, cx| {
                        cx.emit(ChatEvent::Navigate(crate::route::Route::Agent { id: agent.clone() }))
                    }))
                });
            let retry = retry
                .or(raise)
                .map(|control| test_slot(&format!("retry-{}", m.id), control));
            let other = (last && tone == Tone::Danger)
                .then(|| self.other_model(&m.id, m.model.as_deref(), cx))
                .flatten();
            column.push(match tone {
                Tone::Warning => div()
                    .flex()
                    .items_center()
                    .gap(px(space::X3))
                    .child(
                        div()
                            .flex_1()
                            .type_size(TypeScale::Body)
                            .text_color(p.warning)
                            .child(text),
                    )
                    .children(retry)
                    .into_any_element(),
                Tone::Danger => div()
                    .flex()
                    .items_center()
                    .gap(px(space::X3))
                    .px(px(space::X3))
                    .py(px(space::X2_5))
                    .rounded(px(tokens::RADIUS_CARD))
                    .border_1()
                    .border_color(p.border)
                    .bg(p.bg_surface)
                    .child(icon(IconName::CircleAlert, icon::MD).text_color(p.danger))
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
                                    .font_weight(FontWeight::MEDIUM)
                                    .text_color(p.text)
                                    .child(t!("chat.failed").into_owned()),
                            )
                            .child(
                                div()
                                    .type_size(TypeScale::Body)
                                    .text_color(p.text_secondary)
                                    .child(text),
                            ),
                    )
                    .children(other)
                    .children(retry)
                    .into_any_element(),
            });
        }

        let store = self.store.read(cx);
        let tone = store.tone(m.agent_id.as_deref());
        let name = store.agent_name(m.agent_id.as_deref());
        let hue = face::hue(p, tone);
        let model = m
            .model
            .as_deref()
            .map(|id| crate::labels::model_name(id, &store.models));
        // The details behind ⓘ: model, tokens, how long, which account and what it cost (a subscription shows the
        // API equivalent, not a charge).
        let account = m
            .account_id
            .as_deref()
            .and_then(|id| store.accounts.iter().find(|a| a.id == id));
        let subscription =
            account.is_some_and(|a| matches!(a.kind, crate::net::types::ProviderAccountKind::Subscription));
        let details: Vec<String> = [
            model.clone(),
            (m.input_tokens > 0. || m.output_tokens > 0.).then(|| {
                t!(
                    "chat.tokens",
                    input = format::compact(m.input_tokens),
                    output = format::compact(m.output_tokens)
                )
                .into_owned()
            }),
            m.duration_ms
                .filter(|ms| *ms >= 1000.)
                .map(|ms| format::duration(ms, format::lang())),
            account.map(|a| a.label.clone()),
            m.cost.map(|c| {
                if subscription {
                    format!("{} {}", t!("usage.apiEquivalent"), format::cost(c))
                } else {
                    format::cost(c)
                }
            }),
        ]
        .into_iter()
        .flatten()
        .collect();
        let group = SharedString::from(format!("reply-{}", m.id));
        let time = format::time(m.at, format::now_ms(), format::lang());
        let copied = self.copied.borrow().as_deref() == Some(&m.id);
        let (id, body) = (m.id.clone(), m.text.clone());
        let actions = div()
            .flex()
            .items_center()
            .gap(px(space::X0_5))
            .ml(px(-space::X1_5))
            .h(px(tokens::CONTROL_H_XS))
            .opacity(0.)
            .group_hover(group.clone(), |s| s.opacity(1.))
            .when(!m.text.is_empty(), |r| {
                r.child(
                    Button::icon_only(
                        SharedString::from(format!("copy-{}", m.id)),
                        if copied { IconName::Check } else { IconName::Copy },
                        if copied { t!("common.copied") } else { t!("common.copy") }.into_owned(),
                    )
                    .size(Size::Xs)
                    .on_click(self.intent(move |this, _, _, cx| this.copy(id.clone(), body.clone(), cx))),
                )
            })
            .when(!details.is_empty(), |r| {
                r.child(
                    Button::icon_only(
                        SharedString::from(format!("details-{}", m.id)),
                        IconName::Info,
                        t!("chat.details").into_owned(),
                    )
                    .size(Size::Xs)
                    .tooltip(details.join("\n")),
                )
            })
            .when(continued, |r| {
                r.child(
                    div()
                        .px(px(space::X1_5))
                        .type_size(TypeScale::Small)
                        .text_color(p.text_dim)
                        .child(time.clone()),
                )
            })
            .into_any_element();
        // A decision this reply waits on is in the tray above the box; the link opens it in Pending.
        let mut tail = vec![actions];
        tail.extend(self.pending_link(m.turn_id.as_deref(), window));
        // Each failover move of this reply first, as a line of its own.
        let switches: Vec<AnyElement> = m
            .switches
            .iter()
            .map(|sw| separator(crate::labels::switch_text(sw, self.store.read(cx)), window))
            .collect();
        div()
            .group(group)
            .flex()
            .flex_col()
            .gap(px(space::X4))
            .children(switches)
            .child(reply_frame(
                &m.id,
                (!continued).then_some((tone, name, hue, model)),
                Some(time),
                FaceState::Idle,
                column,
                tail,
                p,
            ))
            .into_any_element()
    }
    /// Whether a yes-or-no decision of this turn is open.
    pub(super) fn waits_on_you(&self, turn: Option<&str>) -> bool {
        turn.is_some_and(|turn| {
            self.log
                .borrow()
                .approvals
                .iter()
                .any(|a| a.turn_id.as_deref() == Some(turn) && !approval::is_question(a))
        })
    }
    /// "See the request in Pending" under the reply whose turn waits on a decision (prototype): blue text, small.
    pub(super) fn pending_link(&self, turn: Option<&str>, _window: &Window) -> Option<AnyElement> {
        let turn = turn?;
        self.waits_on_you(Some(turn)).then(|| {
            div()
                .flex()
                .child(test_slot(
                    &format!("pending-link-{turn}"),
                    Button::new(
                        SharedString::from(format!("pending-link-{turn}")),
                        t!("chat.tray.seeInPending").into_owned(),
                    )
                    .variant(Variant::Link)
                    .size(Size::Xs)
                    .on_click(self.intent(|_, _, _, cx| cx.emit(ChatEvent::Navigate(crate::route::Route::Inbox)))),
                ))
                .into_any_element()
        })
    }
    /// Every reply shows who answers (face and name, as the prototype); it continues the previous one (no face again)
    /// when the same agent answers within 5 minutes.
    pub(super) fn continues(&self, i: usize, m: &Message) -> bool {
        i > 0 && {
            let prev = &self.log.borrow().messages[i - 1];
            matches!(prev.role, MessageRole::Assistant)
                && prev.agent_id == m.agent_id
                && m.at - prev.at < CONTINUES_MS
                && m.switches.is_empty()
        }
    }
    /// A failed turn's way out: a menu of the models ready on the other providers (the one that failed would likely
    /// fail again), each switching this chat's model and running the turn again. None when there is no other.
    pub(super) fn other_model(&self, message_id: &str, failed: Option<&str>, cx: &mut App) -> Option<AnyElement> {
        let store = self.store.read(cx);
        let failed_provider = failed.map(|m| crate::labels::split_model(m).0.to_string());
        let mut seen = std::collections::HashSet::new();
        let choices: Vec<(String, String)> = store
            .models
            .iter()
            .filter(|m| m.available && !m.id.ends_with('…'))
            .filter(|m| Some(crate::labels::split_model(&m.id).0) != failed_provider.as_deref())
            .filter(|m| seen.insert(m.id.clone()))
            .take(8)
            .map(|m| {
                let label = format!(
                    "{} · {}",
                    crate::labels::model_name(&m.id, &store.models),
                    crate::labels::provider_label(crate::labels::split_model(&m.id).0)
                );
                (m.id.clone(), label)
            })
            .collect();
        if choices.is_empty() {
            return None;
        }
        let view = self.chat.clone();
        let id = message_id.to_string();
        let items: crate::ui::menu::Items = std::rc::Rc::new(move || {
            let mut menu = crate::ui::menu::Menu::default();
            for (model, label) in &choices {
                let (view, model, id) = (view.clone(), model.clone(), id.clone());
                menu = menu.item(label.clone(), move |_, cx| {
                    let _ = view.update(cx, |this, cx| this.retry_with(model.clone(), id.clone(), cx));
                });
            }
            menu.build()
        });
        let trigger = Button::new(
            SharedString::from(format!("other-model-{message_id}")),
            t!("chat.useOtherModel").into_owned(),
        )
        .variant(Variant::Secondary)
        .size(Size::Sm)
        .trailing(IconName::ChevronDown)
        .name(t!("chat.useOtherModelHint").into_owned());
        Some(
            crate::ui::menu::dropdown(
                SharedString::from(format!("other-model-menu-{message_id}")),
                trigger,
                items,
            )
            .into_any_element(),
        )
    }
}

/// Parity 3.9 (a link to a task is a chip) and 9.1 (a reply's code block): UI tests of a reply's text.
#[cfg(test)]
mod tests {
    // Not `super::*`: gpui_kit's glob brings its own `test` attribute.
    use core::prelude::v1::test;

    use gpui_kit::{AppContext as _, TestAppContext, point, px, test::TestWindowExt};

    use crate::ui::space;
    use serde_json::json;

    use crate::screens::chat::draws::{add_chat, drawn, feed, frame, message, settled_chat};

    /// A link to a task is a chip: a rounded mark with a room for its arrow and the label "Task: name" (the chat's title
    /// without the teammate in front). The chip is clickable (a `test_support` wrapper around its text); the click is
    /// tested below.
    #[gpui_kit::test]
    async fn a_task_link_is_drawn_as_a_chip_in_its_reply(cx: &mut TestAppContext) {
        let (window, chat) = settled_chat(cx, 0);
        add_chat(cx, &chat, "child-1", "Plan: write the summary", "", 0.0);
        feed(
            cx,
            &chat,
            json!({ "_tag": "message", "message": message("m1", "assistant", "[Open the task](#/chat/child-1)") }),
        );
        frame(cx, window);
        frame(cx, window);
        assert!(
            drawn(cx, window, "m1-t0-0-text"),
            "the reply's text is drawn, with its chip"
        );
    }

    /// A click on a task's chip opens the task beside the chat (task.rs `open_task`): the press reaches the chip's link
    /// through the text's hit-test (ui/selectable.rs), which the release must still see after the press repainted.
    #[gpui_kit::test]
    async fn a_click_on_a_task_chip_opens_the_task(cx: &mut TestAppContext) {
        let (window, chat) = settled_chat(cx, 0);
        add_chat(cx, &chat, "child-1", "Plan: write the summary", "", 0.0);
        feed(
            cx,
            &chat,
            json!({ "_tag": "message", "message": message("m1", "assistant", "[Open the task](#/chat/child-1)") }),
        );
        frame(cx, window);
        frame(cx, window);
        assert!(
            chat.read_with(cx, |c, _| c.task.is_none()),
            "no task is open before the click"
        );

        // On the chip's label: the text's box is the whole column, so its centre is past the chip.
        cx.update_window(window, |_, window, cx| {
            window.click_at("m1-t0-0-text", point(px(space::X8), px(space::X2)), cx)
        })
        .expect("the chat window is open");
        cx.run_until_parked();
        let opened = chat.read_with(cx, |c, app| c.task.as_ref().map(|t| t.read(app).chat_id.clone()));
        assert_eq!(
            opened.as_deref(),
            Some("child-1"),
            "the click opened the task beside the chat"
        );
    }

    /// A code block in a reply names its language above the text and copies the text as it is.
    #[gpui_kit::test]
    async fn a_reply_code_block_names_its_language_and_copies_its_text(cx: &mut TestAppContext) {
        let (window, chat) = settled_chat(cx, 0);
        feed(
            cx,
            &chat,
            json!({ "_tag": "message", "message": message("m1", "assistant", "```rust\nfn main() {}\n```") }),
        );
        frame(cx, window);
        frame(cx, window);
        assert!(
            drawn(cx, window, "m1-t0-0-lang"),
            "the fence's language shows above the code"
        );
        assert!(drawn(cx, window, "m1-t0-0-copy-slot"), "the block has a Copy button");

        cx.update_window(window, |_, window, cx| window.click("m1-t0-0-copy-slot", cx))
            .expect("the chat window is open");
        cx.run_until_parked();
        let copied = cx.update(|cx| cx.read_from_clipboard().and_then(|item| item.text()));
        assert_eq!(copied.as_deref(), Some("fn main() {}"), "Copy takes the code as it is");
    }
}
