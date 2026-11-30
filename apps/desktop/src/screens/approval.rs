// One open approval or question as a card (the web app's src/features/inbox.tsx ApprovalItem): who waits, in which chat and
// project and since when, the kind on the right; a command as code, a tool call as its title and tool, the folder it runs
// in; a question with an answer box; a routine's "Ask me" step with its text and an edit. Its actions are callbacks, so
// Pending and Home share the very same card. The words and the context line come from zorel_model::home::inbox.
use std::{collections::HashMap, rc::Rc};

use gpui_kit::assets::IconName;
use gpui_kit::{
    base::input::{Textarea, TextareaState},
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use zorel_model::home::inbox as rules;

use crate::ui::space;
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    net::types::{Approval, ApprovalKind},
    state::store::Store,
    theme::{self, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        code::code_block,
        face::{AgentFace, FaceState},
        layout,
    },
};

/// Decide an approval: (approval id, "approved" | "always" | "denied", the answer or reason).
pub type Decide = Rc<dyn Fn(String, &'static str, Option<String>, &mut Window, &mut App) + 'static>;
/// Open a chat by id.
pub type OpenChat = Rc<dyn Fn(String, &mut Window, &mut App) + 'static>;

/// The asking agent's face on a card, by where the card sits (design spec, phases 1–2): large (34) on Home and in
/// Pendências; none inside a chat, where the agent's message beside it already shows the face.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CardFace {
    Large,
    None,
}

pub use zorel_model::home::inbox::is_question;

pub fn answer_box(
    answers: &mut HashMap<String, Entity<TextareaState>>,
    id: &str,
    min_rows: usize,
    window: &mut Window,
    cx: &mut App,
) -> Entity<TextareaState> {
    answers
        .entry(id.to_string())
        .or_insert_with(|| {
            cx.new(|cx| {
                let mut state = TextareaState::new(window, cx).placeholder(t!("question.placeholder").into_owned());
                state.set_auto_grow(min_rows, 6, cx);
                state
            })
        })
        .clone()
}

/// One card (the prototype's approval card): a lead row with the face (glowing, it is waiting for you), the title and
/// the quiet meta line under it, then the body and actions the caller adds. Surface tone, the hairline border, 24 px by 20 px inset.
pub fn item(p: &Palette, face: Option<AnyElement>, title: String, meta: Option<String>) -> Div {
    layout::card(p)
        .px(px(space::X6))
        .py(px(space::X5))
        .flex()
        .flex_col()
        .gap(px(space::X3))
        .child(
            div().flex().items_center().gap(px(space::X3)).children(face).child(
                div()
                    .flex()
                    .flex_col()
                    .flex_1()
                    .min_w_0()
                    .child(
                        div()
                            .min_w_0()
                            .truncate()
                            .type_size(Step::Body)
                            .font_weight(FontWeight::MEDIUM)
                            .child(title),
                    )
                    .when_some(meta, |d, m| {
                        d.child(
                            div()
                                .min_w_0()
                                .truncate()
                                .type_size(Step::Small)
                                .text_color(p.text_muted)
                                .child(m),
                        )
                    }),
            ),
        )
}

/// The prototype's command: one slim mono line with the command itself (the engine holds it in an approval's args).
pub fn command_line(p: &Palette, id: &str, command: &str) -> impl IntoElement {
    div()
        .id(SharedString::from(format!("approval-cmd-{id}")))
        .test_support()
        .px(px(space::X3_5))
        .py(px(space::X2_5))
        .rounded(px(crate::theme::tokens::RADIUS_BLOCK))
        .bg(p.bg_code)
        .font_family(crate::ui::code::MONO)
        .type_size(Step::Small)
        .child(command.chars().take(2000).collect::<String>())
}

/// A phrase with its first letter upper-case (the server's phrases are lower case, with no subject).
pub fn capitalized(text: String) -> String {
    let mut chars = text.chars();
    chars
        .next()
        .map_or(text.clone(), |c| c.to_uppercase().chain(chars).collect())
}

/// The ready answers a question offers (its args' `options`), if any.
fn options_of(a: &Approval) -> Vec<String> {
    serde_json::from_str::<serde_json::Value>(&a.args)
        .ok()
        .and_then(|v| v["options"].as_array().cloned())
        .unwrap_or_default()
        .iter()
        .filter_map(|o| o.as_str().map(str::to_string))
        .filter(|o| !o.trim().is_empty())
        .collect()
}

/// Where a card waits: the chat's title, its project and how long ago it was asked (outside the chat only).
fn context_line(store: &Store, a: &Approval) -> String {
    let chat = store.chat(&a.chat_id);
    let project = chat
        .and_then(|c| c.project_id.as_deref())
        .and_then(|id| store.projects.iter().find(|p| p.id == id))
        .map(|p| p.name.clone());
    let place = chat
        .map(crate::labels::chat_title)
        .map(|title| t!("inbox.card.inChat", title = title).into_owned());
    let age = format::age(a.created_at, format::now_ms(), format::lang());
    [place, project, Some(age)]
        .into_iter()
        .flatten()
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" · ")
}

/// The asking agent's face, large on Home and in Pending.
fn face_of(a: &Approval, tone: usize, face: CardFace) -> Option<AnyElement> {
    (face == CardFace::Large).then(|| {
        AgentFace::new(SharedString::from(format!("approval-face-{}", a.id)), tone)
            .size(crate::ui::face::FACE_M)
            .glow(true)
            .state(FaceState::Waiting)
            .into_any_element()
    })
}

/// "Open the chat", outside the chat.
fn open_button(a: &Approval, open: OpenChat) -> Button {
    let chat_id = a.chat_id.clone();
    Button::new(
        SharedString::from(format!("open-{}", a.id)),
        t!("inbox.openChat").into_owned(),
    )
    .variant(Variant::Ghost)
    .size(Size::Sm)
    .on_click(move |_, window, cx| open(chat_id.clone(), window, cx))
}

/// A button that decides the approval `outcome`; `answer` (a question's box) is sent as the reason. An empty answer to
/// an approval isn't one, so the button does nothing.
fn decision(
    a_id: &str,
    decide: &Decide,
    key: &str,
    label: String,
    variant: Variant,
    outcome: &'static str,
    answer: Option<Entity<TextareaState>>,
) -> Button {
    let (id, decide) = (a_id.to_string(), decide.clone());
    Button::new(SharedString::from(format!("{key}-{a_id}")), label)
        .variant(variant)
        .size(Size::Sm)
        .on_click(move |_, window, cx| {
            let text = answer.as_ref().map(|r| r.read(cx).value().trim().to_string());
            if outcome == "approved" && text.as_deref() == Some("") {
                return;
            }
            decide(id.clone(), outcome, text, window, cx)
        })
}

fn with_decisions(row: Div, a: &Approval, decide: &Decide, focus: bool) -> Div {
    row
        // Only when the action can be allowed for good (an MCP tool, the browser): it saves a rule on the agent.
        .when(a.always_key.is_some(), |row| {
            row.child(
                decision(
                    &a.id,
                    decide,
                    "always",
                    t!("approval.allowAlways").into_owned(),
                    Variant::Ghost,
                    "always",
                    None,
                )
                .tooltip(t!("approval.allowAlwaysHint").into_owned()),
            )
        })
        .child(decision(
            &a.id,
            decide,
            "deny",
            t!("approval.deny").into_owned(),
            Variant::Secondary,
            "denied",
            None,
        ))
        .child(decision(
            &a.id,
            decide,
            "allow",
            t!("approval.allow").into_owned(),
            if focus { Variant::Primary } else { Variant::Secondary },
            "approved",
            None,
        ))
}

/// An approval's command or tool call, with its arguments folded (parity 2.9): the command (or the tool's title and
/// name) shows, and a toggle opens the arguments as the engine holds them, as the web's tray does. Its own entity, so a
/// press draws only this block; the caller keeps it (`details`) while the card is drawn.
pub struct Details {
    id: String,
    kind: ApprovalKind,
    title: String,
    tool: String,
    summary: String,
    args: String,
    open: bool,
}

/// The arguments fold of an approval's card, kept by the window while the card is drawn (`name` is the asking agent's).
pub fn details(a: &Approval, name: &str, window: &mut Window, cx: &mut App) -> Entity<Details> {
    let title = rules::title(a, name);
    let (id, kind, tool, summary, args) = (a.id.clone(), a.kind, a.tool.clone(), a.summary.clone(), a.args.clone());
    window.use_keyed_state(
        SharedString::from(format!("approval-details-{}", a.id)),
        cx,
        move |_, _| Details {
            id,
            kind,
            title,
            tool,
            summary,
            args,
            open: false,
        },
    )
}

impl Render for Details {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl Details {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let head = match self.kind {
            // The prototype's command: one slim mono line with the command itself (the engine holds it in the args).
            ApprovalKind::Command => command_line(
                p,
                &self.id,
                if self.args.is_empty() {
                    &self.summary
                } else {
                    &self.args
                },
            )
            .into_any_element(),
            _ => div()
                .flex()
                .flex_col()
                .gap(px(space::X1))
                .child(div().font_weight(FontWeight::MEDIUM).child(self.title.clone()))
                .child(
                    div()
                        .type_size(Step::Small)
                        .text_color(p.text_muted)
                        .child(self.tool.clone()),
                )
                .into_any_element(),
        };
        let toggle = Button::new(
            SharedString::from(format!("approval-args-toggle-{}", self.id)),
            t!("flows.form.args").into_owned(),
        )
        .icon(if self.open {
            IconName::ChevronUp
        } else {
            IconName::ChevronDown
        })
        .variant(Variant::Ghost)
        .size(Size::Sm)
        .on_click(cx.listener(|this, _, _, cx| {
            this.open = !this.open;
            cx.notify();
        }));
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(head)
            .when(self.kind != ApprovalKind::Command, |col| {
                col.child(
                    div()
                        .id(SharedString::from(format!("approval-args-slot-{}", self.id)))
                        .test_support()
                        .flex()
                        .self_start()
                        .child(toggle),
                )
            })
            .when(self.open && self.kind != ApprovalKind::Command, |col| {
                col.child(code_block(
                    &format!("approval-args-{}", self.id),
                    p,
                    "",
                    self.args.clone(),
                ))
            })
    }
}

/// Where a card sits: outside its chat, `open` adds the chat's name, project and age and "Open the chat" (inside it,
/// neither is needed), and `face` follows the place (the asking agent's face is large on Home and in Pending).
pub struct Place {
    pub open: Option<OpenChat>,
    pub face: CardFace,
}

/// The card for one approval; `answer` is the question's answer box (a question only). `details` is the command or the
/// tool call with its arguments folded (made by the caller, `details`).
pub fn card(
    a: &Approval,
    store: &Store,
    answer: Option<&Entity<TextareaState>>,
    decide: Decide,
    place: Place,
    details: &Entity<Details>,
    window: &Window,
) -> Div {
    card_focus(a, store, answer, decide, place, details, true, window)
}

/// `card`, where only the card in focus (`focus`) carries the blue Approve; the others use the secondary tone.
#[allow(clippy::too_many_arguments)]
pub fn card_focus(
    a: &Approval,
    store: &Store,
    answer: Option<&Entity<TextareaState>>,
    decide: Decide,
    place: Place,
    details: &Entity<Details>,
    focus: bool,
    window: &Window,
) -> Div {
    let Place { open, face } = place;
    let p = theme::palette(window);
    let question = is_question(a);
    let name = store.agent_name(a.agent_id.as_deref());
    let tone = store.tone(a.agent_id.as_deref());
    let who = if question {
        t!("question.label", agent = name).into_owned()
    } else {
        name
    };
    let context = open.as_ref().map(|_| context_line(store, a));
    let who_label = who.clone();
    // Outside its chat a request is titled by what it does ("Run a command on this computer") and the agent leads the
    // quiet line under it (the prototype's card); a proposal's own title already names who proposes.
    let action = (open.is_some() && a.proposal.is_none() && !question)
        .then(|| a.title.as_ref().map(rules::action_of).map(capitalized))
        .flatten();
    let (head, meta) = match action {
        Some(action) => (action, context.map(|c| format!("{who} · {c}"))),
        None => (who, context),
    };
    let card = item(p, face_of(a, tone, face), head, meta);
    let open_chat = open.map(|open| open_button(a, open));
    match (question, answer) {
        (true, Some(answer)) => {
            // The prototype's question: an amber head (icon and "X asks you"), the question in bold, the ready answers
            // as rows with a radio mark, then "Or type your own", the box and Skip / Send.
            let options = options_of(a);
            let rows = options.iter().enumerate().map(|(n, o)| {
                let (id, decide, label) = (a.id.clone(), decide.clone(), o.clone());
                div()
                    .id(SharedString::from(format!("option-{}-{n}", a.id)))
                    .test_support()
                    .role(Role::Button)
                    .aria_label(o.clone())
                    .flex()
                    .items_center()
                    .gap(px(space::X3))
                    .px(px(space::X3_5))
                    .py(px(space::X2_5))
                    .rounded(px(crate::theme::tokens::RADIUS_ITEM))
                    .bg(p.bg_control)
                    .cursor_pointer()
                    .hover(|d| d.bg(p.bg_control_hover))
                    .child(
                        div()
                            .flex_none()
                            .size(px(18.))
                            .rounded_full()
                            .border_1()
                            .border_color(p.text_dim),
                    )
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .font_weight(FontWeight::MEDIUM)
                            .child(o.clone()),
                    )
                    .on_click(move |_, window, cx| decide(id.clone(), "approved", Some(label.clone()), window, cx))
            });
            layout::card(p)
                .px(px(space::X6))
                .py(px(space::X5))
                .flex()
                .flex_col()
                .gap(px(space::X3))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X2))
                        .type_size(Step::Small)
                        .text_color(p.warning)
                        .child(crate::ui::icon::icon(IconName::TriangleAlert, crate::ui::icon::XS))
                        .child(who_label),
                )
                .child(
                    div()
                        .type_step(Step::Lead)
                        .font_weight(FontWeight::SEMIBOLD)
                        .child(a.summary.clone()),
                )
                .when(!options.is_empty(), |c| {
                    c.child(div().flex().flex_col().gap(px(space::X1_5)).children(rows))
                })
                .when(!options.is_empty(), |c| {
                    c.child(
                        div()
                            .type_size(Step::Small)
                            .text_color(p.text_muted)
                            .child(t!("question.other").into_owned()),
                    )
                })
                .child(crate::ui::field::area(Textarea::new(answer), p))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X2))
                        .children(open_chat)
                        .child(div().flex_1())
                        .child(decision(
                            &a.id,
                            &decide,
                            "skip",
                            t!("question.skip").into_owned(),
                            Variant::Ghost,
                            "denied",
                            None,
                        ))
                        .child(decision(
                            &a.id,
                            &decide,
                            "send",
                            t!("question.send").into_owned(),
                            Variant::Primary,
                            "approved",
                            Some(answer.clone()),
                        )),
                )
        }
        _ => {
            // What approving does, in the server's words; the folder when it has none.
            let folder = a
                .consequence
                .as_ref()
                .map(|c| capitalized(rules::action_of(c)))
                .or_else(|| {
                    a.cwd
                        .as_deref()
                        .filter(|c| !c.is_empty())
                        .map(|c| t!("approval.folder", path = c).into_owned())
                });
            card.child(details.clone())
                .when_some(folder, |c, folder| {
                    c.child(div().type_size(Step::Small).text_color(p.text_muted).child(folder))
                })
                .child(with_decisions(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X2))
                        .children(open_chat)
                        .child(div().flex_1()),
                    a,
                    &decide,
                    focus,
                ))
        }
    }
}

/// A routine's "Ask me" step: a yes or no on the text the next steps get. The text reads in a code block; Edit changes
/// it first, and Approve sends the edited text on as the answer. The edit state (open or not, the text) lives on the
/// card, keyed by the approval, so the view that draws it holds nothing more.
pub fn ask_card(
    a: &Approval,
    store: &Entity<Store>,
    decide: Decide,
    open: Option<OpenChat>,
    face: CardFace,
    window: &mut Window,
    cx: &mut App,
) -> Div {
    let (name, tone, context) = {
        let s = store.read(cx);
        let context = open.as_ref().map(|_| context_line(s, a));
        (
            s.agent_name(a.agent_id.as_deref()),
            s.tone(a.agent_id.as_deref()),
            context,
        )
    };
    let editing = window.use_keyed_state(ElementId::from(format!("ask-editing-{}", a.id)), cx, |_, _| false);
    let text = window.use_keyed_state(ElementId::from(format!("ask-text-{}", a.id)), cx, |window, cx| {
        let mut state = TextareaState::new(window, cx).placeholder(t!("question.placeholder").into_owned());
        state.set_auto_grow(3, 8, cx);
        state
    });
    let p = theme::palette(window);
    let is_editing = *editing.read(cx);
    let args: String = a.args.chars().take(2000).collect();
    let card = item(p, face_of(a, tone, face), name, context);
    let body = if is_editing {
        div().flex().flex_col().child(
            div()
                .id(SharedString::from(format!("ask-slot-field-{}", a.id)))
                .test_support()
                .child(crate::ui::field::area(Textarea::new(&text), p)),
        )
    } else {
        code_block(&format!("ask-args-{}", a.id), p, "", args.clone())
    };
    let actions = if is_editing {
        let empty = text.read(cx).value().trim().is_empty();
        let (id, approve_decide, approve_text, approve_editing) =
            (a.id.clone(), decide.clone(), text.clone(), editing.clone());
        let approve = Button::new(
            SharedString::from(format!("ask-approve-{}", a.id)),
            t!("flows.ask.approveEdited").into_owned(),
        )
        .variant(Variant::Primary)
        .size(Size::Sm)
        .disabled(empty)
        .on_click(move |_, window, cx| {
            let reason = approve_text.read(cx).value().trim().to_string();
            approve_editing.update(cx, |e, cx| {
                *e = false;
                cx.notify();
            });
            approve_decide(id.clone(), "approved", Some(reason), window, cx)
        });
        let cancel_editing = editing.clone();
        let cancel = Button::new(
            SharedString::from(format!("ask-cancel-{}", a.id)),
            t!("common.cancel").into_owned(),
        )
        .variant(Variant::Ghost)
        .size(Size::Sm)
        .on_click(move |_, _, cx| {
            cancel_editing.update(cx, |e, cx| {
                *e = false;
                cx.notify();
            })
        });
        div()
            .flex()
            .items_center()
            .gap(px(space::X2))
            .child(slot("ask-slot-approve", &a.id, approve))
            .child(slot("ask-slot-cancel", &a.id, cancel))
    } else {
        let (edit_text, edit_editing, edit_args) = (text.clone(), editing.clone(), args.clone());
        let edit = Button::new(
            SharedString::from(format!("ask-edit-{}", a.id)),
            t!("flows.ask.edit").into_owned(),
        )
        .variant(Variant::Ghost)
        .size(Size::Sm)
        .on_click(move |_, window, cx| {
            edit_text.update(cx, |s, cx| s.set_value(edit_args.clone(), window, cx));
            edit_editing.update(cx, |e, cx| {
                *e = true;
                cx.notify();
            });
        });
        with_decisions(
            div()
                .flex()
                .items_center()
                .gap(px(space::X2))
                .children(open.map(|open| open_button(a, open)))
                .child(div().flex_1())
                .child(slot("ask-slot-edit", &a.id, edit)),
            a,
            &decide,
            true,
        )
    };
    card.child(body).child(actions)
}

/// A button in an addressable slot: the slot carries the id the tests press, so a press lands on the button inside.
fn slot(key: &str, id: &str, button: impl IntoElement) -> impl IntoElement {
    div()
        .id(SharedString::from(format!("{key}-{id}")))
        .test_support()
        .child(button)
}

#[cfg(test)]
mod tests {
    use std::{cell::RefCell, rc::Rc};

    use gpui_kit::{
        AppContext as _, Context, Entity, IntoElement, Render, TestAppContext, Window, test::TestWindowExt,
    };
    use serde_json::json;

    use super::{CardFace, Decide, ask_card, details};
    use crate::{net::types::Approval, screens::home::harness, state::store::Store};

    /// A command approval's details on their own (the command as a code block). They read window state, so they are
    /// made in a render.
    struct CommandView {
        approval: Approval,
    }

    impl Render for CommandView {
        fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            details(&self.approval, "Zorel", window, cx)
        }
    }

    /// The ask-me card on its own, with the decisions it sends kept for the test.
    struct AskView {
        store: Entity<Store>,
        approval: Approval,
        decide: Decide,
    }

    impl Render for AskView {
        fn render(&mut self, window: &mut Window, cx: &mut gpui_kit::Context<Self>) -> impl gpui_kit::IntoElement {
            ask_card(
                &self.approval,
                &self.store,
                self.decide.clone(),
                None,
                CardFace::Large,
                window,
                cx,
            )
        }
    }

    fn ask_me(text: &str) -> Approval {
        harness::wire(json!({
            "actionLabel": null, "agentId": null, "alwaysKey": null, "args": text, "chatId": "chat-1",
            "consequence": null, "createdAt": 1.0, "cwd": null, "decidedAt": null, "expiresAt": 2.0,
            "id": "ask-1", "kind": "question", "outcome": null, "preview": null, "proposal": null,
            "runStepId": "step-1", "stepId": null, "summary": "Send the summary?", "title": null,
            "tool": "routine", "turnId": null
        }))
    }

    /// A command approval shows the command itself on one slim mono line (the prototype's), without a Copy button.
    #[gpui_kit::test]
    async fn a_command_approval_shows_its_command_on_one_slim_line(cx: &mut TestAppContext) {
        harness::globals(cx);
        let window = cx.update(|cx| {
            let command: Approval = harness::wire(json!({
                "actionLabel": null, "agentId": null, "alwaysKey": null, "args": "{}", "chatId": "chat-1",
                "consequence": null, "createdAt": 1.0, "cwd": "/work", "decidedAt": null, "expiresAt": 2.0,
                "id": "cmd-1", "kind": "command", "outcome": null, "preview": null, "proposal": null,
                "runStepId": null, "stepId": null, "summary": "cargo test --all", "title": null,
                "tool": "shell", "turnId": null
            }));
            let (window, _) = gpui_kit::open_window(harness::options(), cx, move |_, cx| {
                cx.new(|_| CommandView { approval: command })
            })
            .expect("the window opens");
            window.downcast::<gpui_kit::base::Root>().expect("the root")
        });
        let (shown, copy) = harness::frame(cx, window, |w| {
            (
                w.try_find("approval-cmd-cmd-1".to_string()).is_some(),
                w.try_find("approval-cmd-cmd-1-copy-slot".to_string()).is_some(),
            )
        });
        assert!(shown, "the command shows");
        assert!(!copy, "and carries no Copy button");
    }

    /// "Edit" opens the step's text; "Approve with this text" sends that text as the answer; "Cancel" keeps the step.
    #[gpui_kit::test]
    async fn an_ask_me_step_is_edited_then_approved_with_its_text(cx: &mut TestAppContext) {
        harness::globals(cx);
        let store = harness::store(cx);
        let decisions = Rc::new(RefCell::new(Vec::new()));
        let log = decisions.clone();
        let decide: Decide = Rc::new(move |id, outcome, reason, _, _| log.borrow_mut().push((id, outcome, reason)));
        let window = cx.update(|cx| {
            let (store, approval) = (store.clone(), ask_me("Send it to Ana"));
            let (window, _) = gpui_kit::open_window(harness::options(), cx, move |_, cx| {
                cx.new(|_| AskView {
                    store,
                    approval,
                    decide,
                })
            })
            .expect("the window opens");
            window.downcast::<gpui_kit::base::Root>().expect("the root")
        });
        // The step reads as its text, with Edit and no field yet.
        let before = harness::frame(cx, window, |w| {
            (
                w.try_find("ask-slot-edit-ask-1".to_string()).is_some(),
                w.try_find("ask-slot-field-ask-1".to_string()).is_some(),
            )
        });
        assert_eq!(before, (true, false));

        cx.update_window(window.into(), |_, window, cx| window.click("ask-slot-edit-ask-1", cx))
            .expect("the window is open");
        let editing = harness::frame(cx, window, |w| w.try_find("ask-slot-field-ask-1".to_string()).is_some());
        assert!(editing, "Edit opens the text in a field");

        cx.update_window(window.into(), |_, window, cx| {
            window.click("ask-slot-approve-ask-1", cx)
        })
        .expect("the window is open");
        cx.run_until_parked();
        assert_eq!(
            *decisions.borrow(),
            vec![("ask-1".to_string(), "approved", Some("Send it to Ana".to_string()))],
            "Approve sends the text, as it reads when edited"
        );
    }

    /// A tool approval's card, with the fold the card keeps (the test reads it).
    struct CardView {
        store: Entity<Store>,
        approval: Approval,
        fold: Rc<RefCell<Option<Entity<super::Details>>>>,
    }

    impl Render for CardView {
        fn render(&mut self, window: &mut Window, cx: &mut gpui_kit::Context<Self>) -> impl gpui_kit::IntoElement {
            let name = self.store.read(cx).agent_name(self.approval.agent_id.as_deref());
            let details = super::details(&self.approval, &name, window, cx);
            *self.fold.borrow_mut() = Some(details.clone());
            super::card(
                &self.approval,
                self.store.read(cx),
                None,
                Rc::new(|_, _, _, _, _| {}),
                super::Place {
                    open: None,
                    face: CardFace::None,
                },
                &details,
                window,
            )
        }
    }

    /// The arguments of a tool call fold under its title: the toggle opens them, and pressing it again shuts them.
    #[gpui_kit::test]
    async fn a_tool_calls_arguments_fold_open_and_shut(cx: &mut TestAppContext) {
        harness::globals(cx);
        let store = harness::store(cx);
        let fold = Rc::new(RefCell::new(None));
        let call = harness::wire::<Approval>(json!({
            "actionLabel": null, "agentId": null, "alwaysKey": null, "args": "{\"path\":\"notes.md\"}",
            "chatId": "chat-1", "consequence": null, "createdAt": 1.0, "cwd": null, "decidedAt": null,
            "expiresAt": 2.0, "id": "call-1", "kind": "tool", "outcome": null, "preview": null, "proposal": null,
            "runStepId": null, "stepId": null, "summary": "Read notes.md", "title": null, "tool": "Read",
            "turnId": null
        }));
        let window = cx.update(|cx| {
            let (store, fold) = (store.clone(), fold.clone());
            let (window, _) = gpui_kit::open_window(harness::options(), cx, move |_, cx| {
                cx.new(|_| CardView {
                    store,
                    approval: call,
                    fold,
                })
            })
            .expect("the window opens");
            window.downcast::<gpui_kit::base::Root>().expect("the root")
        });
        let folded = |cx: &mut TestAppContext| {
            let details = fold.borrow().clone().expect("the card drew its fold");
            details.read_with(cx, |d, _| d.open)
        };
        harness::frame(cx, window, |_| ());
        assert!(!folded(cx), "the arguments start folded");
        cx.update_window(window.into(), |_, window, cx| {
            window.click("approval-args-slot-call-1", cx)
        })
        .expect("the window is open");
        harness::frame(cx, window, |_| ());
        assert!(folded(cx), "pressing the command opens its arguments");
        cx.update_window(window.into(), |_, window, cx| {
            window.click("approval-args-slot-call-1", cx)
        })
        .expect("the window is open");
        harness::frame(cx, window, |_| ());
        assert!(!folded(cx), "and pressing it again shuts them");
    }
}
