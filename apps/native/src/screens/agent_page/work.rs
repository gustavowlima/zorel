// Agent page › Work: what the agent is doing and its sessions.
use super::*;
use crate::ui::type_scale::{Step as TypeScale, TypeStep};

impl AgentPage {
    pub(super) fn work(&mut self, a: &Agent, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let store = self.store.read(cx);
        let now = store
            .chats
            .statuses
            .values()
            .find(|s| s.agent_id.as_deref() == Some(&a.id) && !matches!(s.state, ChatStatusState::Idle))
            .cloned();
        let mut sessions: Vec<_> = store
            .chats
            .chats
            .iter()
            .filter(|c| c.agent_ids.contains(&a.id))
            .cloned()
            .collect();
        sessions.sort_by(|x, y| y.last_at.unwrap_or(0.).total_cmp(&x.last_at.unwrap_or(0.)));
        let (when_now, l) = (format::now_ms(), format::lang());
        // What it's on: a dot in its state's colour, the chat it's working in (opens it), or that it's free.
        let dot = |color: Rgba| div().flex_none().size(px(8.)).rounded_full().bg(color);
        let now_row: AnyElement = match now {
            Some(s) => {
                let (word, color) = match s.state {
                    ChatStatusState::Running => (t!("agent.work.running"), p.accent),
                    ChatStatusState::Waiting => (t!("agent.work.waiting"), p.warning),
                    _ => (t!("agent.work.failed"), p.danger),
                };
                let chat = s.chat_id.clone();
                let title = store.chat(&chat).map(crate::labels::chat_title).unwrap_or_default();
                NavRow::new("agent-now", title)
                    .leading(
                        div()
                            .size(px(16.))
                            .flex()
                            .items_center()
                            .justify_center()
                            .child(dot(color)),
                    )
                    .detail(
                        if s.label.is_empty() {
                            word.to_string()
                        } else {
                            format!("{word} · {}", s.label)
                        },
                        Some(color),
                    )
                    .emphasis(true)
                    .trailing(icon(IconName::ChevronRight, icon::SM).text_color(p.text_muted))
                    .on_click(cx.listener(move |_, _, _, cx| {
                        cx.emit(AgentPageEvent::Navigate(Route::Chat { id: chat.clone() }))
                    }))
                    .into_any_element()
            }
            None => div()
                .flex()
                .items_center()
                .gap(px(space::X3))
                .px(px(space::X3))
                .py(px(space::X3))
                .child(
                    div()
                        .size(px(16.))
                        .flex()
                        .items_center()
                        .justify_center()
                        .child(dot(p.text_dim)),
                )
                .child(
                    div()
                        .type_size(TypeScale::Body)
                        .text_color(p.text_muted)
                        .child(t!("agent.work.idle").into_owned()),
                )
                .into_any_element(),
        };
        let rows: Vec<AnyElement> = sessions
            .iter()
            .take(50)
            .map(|c| {
                let id = c.id.clone();
                NavRow::new(
                    SharedString::from(format!("agent-session-{}", c.id)),
                    crate::labels::chat_title(c),
                )
                .leading(icon(IconName::MessageCircle, icon::SM).text_color(p.text_muted))
                .trailing(
                    div()
                        .type_size(TypeScale::Body)
                        .text_color(p.text_muted)
                        .child(c.last_at.map(|at| format::age(at, when_now, l)).unwrap_or_default()),
                )
                .on_click(
                    cx.listener(move |_, _, _, cx| cx.emit(AgentPageEvent::Navigate(Route::Chat { id: id.clone() }))),
                )
                .into_any_element()
            })
            .collect();
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .child(list(t!("agent.work.now").into_owned(), vec![now_row], space::X3, p))
            .child(list(
                t!("agent.work.sessions").into_owned(),
                if rows.is_empty() {
                    vec![note(t!("agent.work.noSessions").into_owned(), p)]
                } else {
                    rows
                },
                space::X3 + 16. + space::X3,
                p,
            ))
            .into_any_element()
    }
}
