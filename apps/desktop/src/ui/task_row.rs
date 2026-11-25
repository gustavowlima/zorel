// A task as a row (specs 027 and 030), shared by Tarefas and Notificações so the two never disagree: the assignee's
// face, the title, "{agent} · # {chat} · {by} · {detail}", the actions, and the live state as a dot and a label.
// Also the group heading both screens use ("PRECISA DE VOCÊ  2 · note").
use std::rc::Rc;

use gpui_kit::{prelude::FluentBuilder, *};
use rust_i18n::t;
use zorel_model::{
    format,
    tasks::{self, TaskState},
    types::Task,
};

use crate::state::store::{Method, Store, StoreData};
use crate::theme::tokens::Palette;
use crate::ui::button::{Button, Size, Variant};
use crate::ui::{
    face::{self, AgentFace},
    layout,
    nav::NavRow,
    space,
    type_scale::{Step, TypeStep},
};
use gpui_kit::assets::IconName;

/// Opens a chat by its id (the row's click, Revisar, Ver pedido).
pub type OpenChat = Rc<dyn Fn(String, &mut Window, &mut App) + 'static>;

/// The opener a screen hands its rows: `view` emits `event(chat)`.
pub fn opener<V: EventEmitter<E> + 'static, E: 'static>(view: WeakEntity<V>, event: fn(String) -> E) -> OpenChat {
    Rc::new(move |chat, _, cx| {
        let _ = view.update(cx, |_, cx| cx.emit(event(chat)));
    })
}

/// The row's actions for its state: Ver pedido (Precisa de você); Revisar and, when `close` is given, ✓ (Sua vez)
/// and Iniciar (a planned task).
/// `prefix` names the buttons (`{prefix}-review-{task}`).
pub fn actions(
    prefix: &str,
    task: &Task,
    state: TaskState,
    open: &OpenChat,
    close: Option<Entity<Store>>,
) -> Vec<AnyElement> {
    let chat = tasks::work_chat(task).to_string();
    let open = open.clone();
    match state {
        TaskState::Needs => vec![
            Button::new(
                SharedString::from(format!("{prefix}-see-{}", task.id)),
                t!("tasks.seeRequest").into_owned(),
            )
            .variant(Variant::Primary)
            .size(Size::Sm)
            .on_click(move |_, window, cx| open(chat.clone(), window, cx))
            .into_any_element(),
        ],
        TaskState::Yours => {
            let review = Button::new(
                SharedString::from(format!("{prefix}-review-{}", task.id)),
                t!("tasks.review").into_owned(),
            )
            .size(Size::Sm)
            .on_click(move |_, window, cx| open(chat.clone(), window, cx))
            .into_any_element();
            let done = close.map(|store| {
                let id = task.id.clone();
                Button::icon_only(
                    SharedString::from(format!("{prefix}-done-{}", task.id)),
                    IconName::Check,
                    t!("tasks.markDone").into_owned(),
                )
                .variant(Variant::Ghost)
                .size(Size::Sm)
                .on_click(move |_, _, cx| store.update(cx, |s, cx| s.close_task(&id, Some("done"), cx)))
                .into_any_element()
            });
            [Some(review), done].into_iter().flatten().collect()
        }
        // Planned (made by hand, not started): Iniciar starts it; the engine's tasks change brings it back running.
        TaskState::Queued if task.task_chat_id.is_none() => close
            .map(|store| {
                let id = task.id.clone();
                Button::new(
                    SharedString::from(format!("{prefix}-start-{}", task.id)),
                    t!("tasks.begin").into_owned(),
                )
                .size(Size::Sm)
                .on_click(move |_, _, cx| start(&store, &id, cx))
                .into_any_element()
            })
            .into_iter()
            .collect(),
        _ => Vec::new(),
    }
}

/// Starts a planned task; the engine's tasks change brings it back running.
pub fn start(store: &Entity<Store>, task_id: &str, cx: &mut App) {
    let path = format!("/api/tasks/{task_id}/start");
    store.update(cx, |s, cx| {
        s.write(Method::Post, path, serde_json::json!({}), cx).detach()
    });
}

/// The state's colour (027 design, "Live states").
pub fn state_color(p: &Palette, state: TaskState) -> Rgba {
    match state {
        TaskState::Needs => p.warning,
        TaskState::Blocked => p.danger,
        TaskState::Yours | TaskState::Working => p.accent,
        TaskState::Waiting => p.text_muted,
        TaskState::Queued => p.text_dim,
        TaskState::Done => p.success,
    }
}

/// The state's dot (Sua vez: a ring, so it reads apart from Working) in the state's colour, with or without its name.
pub fn state_dot(p: &Palette, state: TaskState) -> Div {
    let color = state_color(p, state);
    let dot = div().flex_none().size(px(space::X1_5 + space::X0_5)).rounded_full();
    if state == TaskState::Yours {
        dot.border_1().border_color(color)
    } else {
        dot.bg(color)
    }
}

/// The dot and the state's name, right-aligned on a row; a screen reader hears it as a status.
pub fn state_mark(p: &Palette, id: impl Into<ElementId>, state: TaskState) -> Stateful<Div> {
    let label = t!(format!("tasks.state.{}", state.key())).into_owned();
    div()
        .id(id)
        .role(Role::Status)
        .aria_label(label.clone())
        .flex()
        .flex_none()
        .items_center()
        .gap(px(space::X1_5))
        .type_size(Step::Small)
        .text_color(state_color(p, state))
        .child(state_dot(p, state))
        .child(label)
}

/// A group's heading: the small caps title, its count in a pill, an optional note after a dot, an action on the right.
pub fn group(
    p: &Palette,
    title: String,
    count: usize,
    note: Option<String>,
    action: Option<AnyElement>,
    body: impl IntoElement,
) -> Div {
    div()
        .flex()
        .flex_col()
        .gap(px(space::X2))
        .child(
            div()
                .flex()
                .items_center()
                .justify_between()
                .gap(px(space::X3))
                .min_h(px(space::X6))
                .px(px(space::X1))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X2))
                        .child(
                            div()
                                .type_step(Step::Label)
                                .font_weight(FontWeight::SEMIBOLD)
                                .text_color(p.text_muted)
                                .child(title.to_uppercase()),
                        )
                        .child(layout::count_pill(p, count))
                        .when_some(note, |d, note| {
                            d.child(
                                div()
                                    .type_size(Step::Small)
                                    .text_color(p.text_muted)
                                    .child(format!("· {note}")),
                            )
                        }),
                )
                .children(action),
        )
        .child(body)
}

/// The line under a task's title: who does it, where, who asked, then what the state says about it.
pub fn meta(task: &Task, state: TaskState, store: &StoreData) -> String {
    let now = format::now_ms();
    let l = format::lang();
    let by = match &task.by_agent_id {
        None => t!("tasks.byYou").into_owned(),
        Some(id) => t!("tasks.by", name = store.agent_name(Some(id))).into_owned(),
    };
    let detail = match state {
        TaskState::Yours => Some(t!("tasks.finished", age = format::age(task.updated_at, now, l)).into_owned()),
        TaskState::Queued => Some(t!("tasks.openFor", age = format::age(task.created_at, now, l)).into_owned()),
        TaskState::Working => store
            .status(tasks::work_chat(task))
            .map(|s| s.label.clone())
            .filter(|s| !s.is_empty()),
        TaskState::Done => task.closed_at.map(|at| format::time(at, now, l)),
        _ => None,
    };
    [
        Some(store.agent_name(Some(&task.agent_id))),
        Some(format!("# {}", task.chat_title)),
        Some(by),
        detail,
    ]
    .into_iter()
    .flatten()
    .collect::<Vec<_>>()
    .join(" · ")
}

/// The assignee's face, in its tone.
pub fn face(task: &Task, store: &StoreData) -> AgentFace {
    AgentFace::new(
        SharedString::from(format!("task-face-{}", task.id)),
        store.tone(Some(&task.agent_id)),
    )
    .size(face::FACE_M)
}

/// A task's row in a card: a click opens the chat its work happens in. `actions` sit before the state's mark.
pub fn row(
    p: &Palette,
    task: &Task,
    state: TaskState,
    store: &StoreData,
    actions: Vec<AnyElement>,
    open: OpenChat,
) -> NavRow {
    let chat = tasks::work_chat(task).to_string();
    NavRow::new(
        SharedString::from(format!("task-row-{}", task.id)),
        task.title.to_string(),
    )
    .in_card()
    .emphasis(true)
    .leading(face(task, store))
    .detail(meta(task, state, store), None)
    .trailing(
        div()
            .flex()
            .items_center()
            .gap(px(space::X3))
            .children(actions)
            .child(state_mark(
                p,
                SharedString::from(format!("task-state-{}", task.id)),
                state,
            )),
    )
    .on_click(move |_, window, cx| open(chat.clone(), window, cx))
}
