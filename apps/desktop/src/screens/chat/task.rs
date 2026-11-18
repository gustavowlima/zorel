// Tasks a teammate was given from a chat (the web app's src/features/task-drawer.tsx, task-panel.tsx, task-report.ts):
// its answer comes back in the shape the task asked for — "Status: done | partial | blocked. Result: … Evidence: …"
// then the link to the task — and shows as a card; "Open the task" opens its conversation beside the chat (as it goes,
// with what it waits on you for), with a way to open it full screen.
use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;

use super::{ChatEvent, ChatScreen, feed::Feed};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    route::Route,
    theme::{self, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        face::AgentFace,
        markdown, motion, space,
    },
};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Status {
    Done,
    Partial,
    Blocked,
}

impl Status {
    fn key(self) -> &'static str {
        match self {
            Status::Done => "done",
            Status::Partial => "partial",
            Status::Blocked => "blocked",
        }
    }

    fn color(self, p: &Palette) -> Rgba {
        match self {
            Status::Done => p.success,
            Status::Partial => p.warning,
            Status::Blocked => p.danger,
        }
    }
}

#[derive(Clone, PartialEq, Debug)]
pub struct Report {
    pub status: Status,
    pub result: String,
    pub evidence: String,
    pub task: String,
}

/// A teammate's report, when the text keeps the shape; anything else stays plain text.
pub fn report(text: &str) -> Option<Report> {
    let text = text.trim_end();
    // The link to the task closes it: [label](#/chat/<id>).
    let open = text.rfind("](#/chat/")?;
    let task = text[open + 9..].strip_suffix(')')?.to_string();
    if task.is_empty() || !task.chars().all(|c| c.is_alphanumeric() || c == '-' || c == '_') {
        return None;
    }
    let start = text[..open].rfind('[')?;
    // Labels may come bold either way ("**Status:**" or "**Status**:").
    let head = text[..start].replace("**", "");
    let lower = head.to_ascii_lowercase();
    let rest = lower
        .trim_start()
        .strip_prefix("status")?
        .trim_start()
        .strip_prefix(':')?
        .trim_start();
    let status = [
        ("done", Status::Done),
        ("partial", Status::Partial),
        ("blocked", Status::Blocked),
    ]
    .into_iter()
    .find(|(w, _)| rest.starts_with(w))?
    .1;
    let result_at = lower.find("result")?;
    let after = head[result_at + 6..].trim_start().strip_prefix(':')?;
    let (result, evidence) = match after.to_ascii_lowercase().find("evidence") {
        Some(e) => {
            let ev = after[e + 8..].trim_start();
            (after[..e].to_string(), ev.strip_prefix(':').unwrap_or(ev).to_string())
        }
        None => (after.to_string(), String::new()),
    };
    let tidy = |s: &str| s.trim().trim_end_matches(['.', ';', ',']).trim().to_string();
    Some(Report {
        status,
        result: tidy(&result),
        evidence: tidy(&evidence),
        task,
    })
}

impl ChatScreen {
    /// Opens a task's conversation beside the chat (one at a time).
    pub(super) fn open_task(&mut self, id: String, window: &mut Window, cx: &mut Context<Self>) {
        if self.task.as_ref().is_some_and(|t| t.read(cx).chat_id == id) {
            return;
        }
        let store = self.store.clone();
        let task = cx.new(|cx| ChatScreen::new(id, store, window, cx));
        cx.subscribe(&task, |_, _, e: &ChatEvent, cx| match e {
            ChatEvent::Navigate(r) => cx.emit(ChatEvent::Navigate(r.clone())),
            ChatEvent::ChatWith(a) => cx.emit(ChatEvent::ChatWith(a.clone())),
        })
        .detach();
        self.task = Some(task);
        cx.notify();
    }

    /// The open task's panel: who does it and its title, Open full screen, close; its conversation under.
    pub(super) fn task_panel(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Option<AnyElement> {
        let task = self.task.clone()?;
        let p = theme::palette(window);
        let id = task.read(cx).chat_id.clone();
        let store = self.store.read(cx);
        let chat = store.chat(&id).cloned();
        let title = chat.as_ref().map(crate::labels::chat_title).unwrap_or_default();
        let doer = chat.as_ref().and_then(|c| c.agent_ids.first().cloned());
        let tone = store.tone(doer.as_deref());
        let full = id.clone();
        Some(motion::slide_in(
            div()
                .flex()
                .flex_col()
                .flex_none()
                .w(px(480.))
                .h_full()
                .border_l_1()
                .border_color(p.border)
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X2))
                        .px(px(space::X3))
                        .py(px(space::X2))
                        .border_b_1()
                        .border_color(p.border)
                        .child(
                            AgentFace::new(SharedString::from(format!("task-face-{id}")), tone)
                                .size(crate::ui::face::FACE_S),
                        )
                        .child(
                            div()
                                .flex_1()
                                .min_w_0()
                                .truncate()
                                .type_size(Step::Body)
                                .font_weight(FontWeight::MEDIUM)
                                .child(title),
                        )
                        .child(
                            Button::new("task-full", t!("task.openFull").into_owned())
                                .variant(Variant::Ghost)
                                .size(Size::Sm)
                                .on_click(cx.listener(move |_, _, _, cx| {
                                    cx.emit(ChatEvent::Navigate(Route::Chat {
                                        id: full.clone(),
                                        at: None,
                                    }))
                                })),
                        )
                        .child(
                            Button::icon_only("task-close", IconName::X, t!("task.close").into_owned())
                                .size(Size::Sm)
                                .on_click(cx.listener(|this, _, _, cx| {
                                    this.task = None;
                                    cx.notify();
                                })),
                        ),
                )
                .child(div().flex_1().min_h_0().child(task)),
            SharedString::from(format!("task-panel-{id}")),
            motion::DRAWER_MS,
            24.,
        ))
    }
}

// The row as the list draws it: it reads the chat's shared state (feed.rs), never the chat entity.
impl Feed {
    /// The report as a card: how it went, what came of it, how it was checked, Open the task.
    pub(super) fn task_card(&self, key: &str, r: &Report, window: &mut Window) -> AnyElement {
        let p = theme::palette(window);
        let color = r.status.color(p);
        let result = markdown::render(
            &format!("{key}-result"),
            self.parsed
                .borrow_mut()
                .entry(format!("{key}-result"))
                .or_insert_with(|| markdown::parse(&r.result)),
            window,
        );
        let task = r.task.clone();
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2_5))
            .px(px(space::X4))
            .py(px(space::X3))
            .rounded(px(theme::tokens::RADIUS_CARD))
            .border_1()
            .border_color(p.border)
            .bg(p.bg_surface)
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .child(div().size(px(8.)).rounded_full().bg(color))
                    .child(
                        div()
                            .type_size(Step::Body)
                            .font_weight(FontWeight::MEDIUM)
                            .text_color(color)
                            .child(t!(format!("task.status.{}", r.status.key())).into_owned()),
                    ),
            )
            .child(result)
            .when(!r.evidence.is_empty(), |d| {
                d.child(
                    div()
                        .flex()
                        .flex_col()
                        .gap(px(space::X0_5))
                        .child(
                            div()
                                .type_size(Step::Small)
                                .text_color(p.text_dim)
                                .child(t!("task.evidence").into_owned()),
                        )
                        .child(
                            div()
                                .type_size(Step::Body)
                                .text_color(p.text_secondary)
                                .child(r.evidence.clone()),
                        ),
                )
            })
            .child(
                div().flex().child(
                    Button::new(SharedString::from(format!("{key}-open")), t!("task.open").into_owned())
                        .icon(IconName::PanelRight)
                        .variant(Variant::Secondary)
                        .size(Size::Sm)
                        .on_click(self.intent(move |this, _, window, cx| this.open_task(task.clone(), window, cx))),
                ),
            )
            .into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::{Status, report};

    #[test]
    fn a_report_reads_its_shape_and_anything_else_stays_text() {
        let r = report(
            "**Status:** done. **Result:** Added the tests. **Evidence:** 12 pass.\n\n[Open the task](#/chat/abc-1)",
        )
        .unwrap();
        assert_eq!(r.status, Status::Done);
        assert_eq!(r.result, "Added the tests");
        assert_eq!(r.evidence, "12 pass");
        assert_eq!(r.task, "abc-1");
        let r = report("Status: blocked; Result: no access\n[x](#/chat/t2)").unwrap();
        assert_eq!((r.status, r.evidence.as_str()), (Status::Blocked, ""));
        assert_eq!(report("Just text [x](#/chat/t2)"), None);
        assert_eq!(report("Status: done. Result: ok"), None);
        // Letters whose lowercase changes byte length must not slice off a char boundary.
        let r = report("Status: done. İİ Result: KİLO ẞ Evidence: İ\n[x](#/chat/t3)").unwrap();
        assert_eq!((r.result.as_str(), r.evidence.as_str()), ("KİLO ẞ", "İ"));
    }
}
