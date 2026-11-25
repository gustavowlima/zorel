// Notificações (spec 030 T012): on top, what waits on the person ("Esperando você": the approval and question cards,
// the Check cards and the tasks in Sua vez, with Revisar); below, today's history (tasks closed, requests that expired)
// with an unread dot and "Marcar tudo como lido" (this session only). Tudo / Não lidas filter the history.
// Deciding here is the same as deciding in the chat; a routine's "Ask me" step can be edited before it is approved
// (approval::ask_card), and a routine's write that may have gone out (spec 013) is a Check card that opens its run.
// The list follows the chats' statuses (the Store's StatusChanged) and is a long list (ui/long_list): only the cards
// in view are built.
use gpui_kit::assets::IconName;
use gpui_kit::{base::input::TextareaState, prelude::FluentBuilder, *};
use rust_i18n::t;

use std::rc::Rc;

use crate::net::types::{Approval, RoutinesUncertainSuccessItem, Task, TaskClosed};
use crate::screens::approval::{self, is_question};
use crate::state::store::StoreData;
use crate::ui::button::{Button, Size, Variant};
use crate::ui::face::{self, AgentFace};
use crate::ui::long_list::LongList;
use crate::ui::nav::NavRow;
use crate::ui::space;
use crate::ui::task_row;
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    state::store::{StatusChanged, Store},
    theme::{self},
    ui::segmented::{self, Segmented},
};
use zorel_model::home::inbox;
use zorel_model::{
    format, labels,
    tasks::{self, TaskState},
};

#[derive(Clone, Copy, PartialEq, Eq)]
enum Filter {
    All,
    Unread,
}

pub enum InboxEvent {
    OpenChat(String),
    /// A Check card's "Open the run": the routine and the run, on its step-by-step page.
    OpenRun {
        routine: String,
        run: String,
    },
}

/// A Check card's "Open the run": the routine's id, the run's id, then the window and app as the kit's buttons give them.
type CheckOpen = Rc<dyn Fn(String, String, &mut Window, &mut App) + 'static>;

impl EventEmitter<InboxEvent> for Inbox {}

pub struct Inbox {
    store: Entity<Store>,
    filter: Filter,
    /// An answer box per open question.
    answers: std::collections::HashMap<String, Entity<TextareaState>>,
    /// The cards, as a long list: only the cards in view are built.
    cards: LongList,
    /// "Marcar tudo como lido": history before this time reads as read (this session only).
    read_before: f64,
}

/// One line of the day's history: a task closed or a request that expired.
struct Past {
    key: String,
    title: String,
    meta: String,
    at: f64,
    tone: usize,
    chat: String,
}

/// What the list shows: the waiting section's head, its cards (with the answer box, for a question), Check cards and
/// tasks in Sua vez, then the history's head and lines, and the line that closes the list. The approval and the step
/// are boxed so the closing line doesn't carry their size (clippy's large_enum_variant).
enum Row {
    /// "Esperando você · N".
    Waiting(usize),
    /// The card, its answer box, and whether it is the one in focus (the first: only it carries the blue Approve).
    Card(Box<Approval>, Option<Entity<TextareaState>>, bool),
    Check(Box<RoutinesUncertainSuccessItem>),
    Yours(Box<Task>),
    /// "Hoje", with Mark all as read when something is unread.
    History(bool),
    Past(Box<Past>, bool),
    End,
}

impl Inbox {
    pub fn new(store: Entity<Store>, cx: &mut Context<Self>) -> Self {
        // Approvals come and go with chat statuses: refresh on each change, as the web refetches on its key.
        cx.subscribe(&store, |this, _, _: &StatusChanged, cx| this.refresh(cx))
            .detach();
        cx.observe(&store, |_, _, cx| cx.notify()).detach(); // names and titles
        let mut inbox = Self {
            store,
            filter: Filter::All,
            answers: Default::default(),
            cards: LongList::default(),
            read_before: 0.,
        };
        inbox.refresh(cx);
        inbox
    }

    /// The one count (spec 030 D9, SC-002): open approvals and questions of the chats the person sees and the tasks
    /// in Sua vez. The Check cards are listed but not counted.
    pub fn count(&self, cx: &App) -> usize {
        let store = self.store.read(cx);
        tasks::waiting_on_you(store.needs_you().len(), &store.tasks)
    }

    /// Re-reads the proposed memories and the expired requests (approvals live in the Store, refreshed with every
    /// status change; tasks with the engine's "tasks" change).
    pub fn refresh(&mut self, cx: &mut Context<Self>) {
        self.store.update(cx, |s, cx| {
            s.reload_memories(cx);
            s.reload_expired(cx);
        });
    }

    fn decide(&mut self, id: String, outcome: &'static str, reason: Option<String>, cx: &mut Context<Self>) {
        self.store.update(cx, |store, cx| store.decide(id, outcome, reason, cx));
    }

    /// Today's history, newest first: the tasks closed today and the requests that expired today.
    fn history(&self, store: &StoreData) -> Vec<Past> {
        let now = format::now_ms();
        let today = format::today_at(now, 0.);
        let chat_title = |id: &str| store.chat(id).map(labels::chat_title).unwrap_or_default();
        let mut past: Vec<Past> = store
            .closed_tasks
            .iter()
            .filter_map(|t| {
                let at = t.closed_at.filter(|at| *at >= today)?;
                let agent = store.agent_name(Some(&t.agent_id));
                let title = match t.closed {
                    Some(TaskClosed::Dropped) => t!("notifications.dropped", title = t.title.as_str()),
                    _ => t!("notifications.finished", agent = agent, title = t.title.as_str()),
                };
                Some(Past {
                    key: format!("past-task-{}", t.id),
                    title: title.into_owned(),
                    meta: format!("# {}", t.chat_title),
                    at,
                    tone: store.tone(Some(&t.agent_id)),
                    chat: tasks::work_chat(t).to_string(),
                })
            })
            .collect();
        past.extend(store.expired.iter().filter(|a| a.expires_at >= today).map(|a| {
            let agent = store.agent_name(a.agent_id.as_deref());
            Past {
                key: format!("past-expired-{}", a.id),
                title: t!("notifications.expired", agent = agent).into_owned(),
                meta: [format!("# {}", chat_title(&a.chat_id)), inbox::receipt_title(a)].join(" · "),
                at: a.expires_at,
                tone: store.tone(a.agent_id.as_deref()),
                chat: a.chat_id.clone(),
            }
        }));
        past.sort_by(|a, b| b.at.total_cmp(&a.at));
        past
    }
}

impl Render for Inbox {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl Inbox {
    /// The tabs, for the window's strip: Tudo, Não lidas.
    pub fn tabs(inbox: &Entity<Self>, cx: &App) -> Segmented {
        let this = inbox.read(cx);
        const TABS: [(Filter, &str); 2] = [
            (Filter::All, "notifications.tabs.all"),
            (Filter::Unread, "notifications.tabs.unread"),
        ];
        // The prototype's segmented choice (ui/segmented): its marker slides to the filter picked.
        let selected = TABS.iter().position(|(f, _)| *f == this.filter).unwrap_or(0);
        let labels = TABS.iter().map(|(_, key)| t!(*key).into_owned().into()).collect();
        let view = inbox.downgrade();
        let pick: segmented::OnPick = Rc::new(move |ix, _, cx| {
            let _ = view.update(cx, |this, cx| {
                this.filter = TABS[ix].0;
                cx.notify();
            });
        });
        Segmented::new(
            "inbox-filter",
            t!("notifications.title").into_owned(),
            labels,
            selected,
            pick,
        )
        .quiet()
    }

    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let store = self.store.read(cx);
        let approvals = store.needs_you();
        let checks = store.uncertain.clone();
        let yours: Vec<Task> = store.tasks.iter().filter(|t| tasks::is_yours(t)).cloned().collect();
        let history = self.history(store);
        let loaded = store.loaded;
        let read_before = self.read_before;

        // What waits, newest first, the Check cards among the approvals (the web's inbox.tsx), then Sua vez. The answer
        // boxes are made here, where the window is: a row only reads them.
        let mut shown: Vec<(f64, String, Row)> = Vec::new();
        for a in approvals {
            let answer = is_question(&a).then(|| approval::answer_box(&mut self.answers, &a.id, 2, window, cx));
            shown.push((a.created_at, a.id.clone(), Row::Card(Box::new(a), answer, false)));
        }
        for step in checks {
            let key = format!("check-{}-{}", step.run_id, step.step_id);
            shown.push((step.at, key, Row::Check(Box::new(step))));
        }
        shown.sort_by(|a, b| b.0.total_cmp(&a.0));
        shown.extend(
            yours
                .into_iter()
                .map(|t| (t.updated_at, format!("yours-{}", t.id), Row::Yours(Box::new(t)))),
        );
        // The first card in the list is the one in focus.
        if let Some((_, _, Row::Card(_, _, focus))) = shown.iter_mut().find(|(_, _, r)| matches!(r, Row::Card(..))) {
            *focus = true;
        }
        let past: Vec<(Past, bool)> = history
            .into_iter()
            .map(|p| {
                let unread = p.at > read_before;
                (p, unread)
            })
            .filter(|(_, unread)| self.filter != Filter::Unread || *unread)
            .collect();

        // The title and the filter sit in the window's strip (app.rs › strip, Inbox::tabs).
        let body = if shown.is_empty() && past.is_empty() {
            div()
                .id("inbox")
                .flex_1()
                .min_h_0()
                .overflow_y_scroll()
                .child(
                    div()
                        .max_w(px(crate::ui::layout::PAGE_W))
                        .mx_auto()
                        .px(px(space::X6))
                        .py(px(space::X10))
                        .flex()
                        .flex_col()
                        .gap(px(space::X5))
                        .when(!loaded, |c| {
                            c.child(crate::ui::skeleton::rows("inbox-sk", 3, window, cx))
                        })
                        .when(loaded, |c| {
                            c.child(div().id("inbox-empty").child(crate::ui::scene::empty(
                                "inbox-empty-scene",
                                crate::ui::scene::Moment::AllClear,
                                t!("inbox.empty").into_owned(),
                                Some(t!("inbox.emptyDesc").into_owned().into()),
                                window,
                                cx,
                            )))
                        }),
                )
                .into_any_element()
        } else {
            let mut rows: Vec<(String, Row)> = Vec::new();
            if !shown.is_empty() {
                rows.push(("inbox-waiting".to_string(), Row::Waiting(shown.len())));
                rows.extend(shown.into_iter().map(|(_, key, row)| (key, row)));
            }
            if !past.is_empty() {
                let unread = past.iter().any(|(_, u)| *u);
                rows.push((format!("inbox-history-{unread}"), Row::History(unread)));
                rows.extend(
                    past.into_iter()
                        .map(|(p, u)| (format!("{}-{u}", p.key), Row::Past(Box::new(p), u))),
                );
            }
            rows.push(("inbox-end".to_string(), Row::End));
            let (store, view) = (self.store.clone(), cx.entity().downgrade());
            let list = self.cards.list(rows, move |row, window, cx| match row {
                Row::End => div()
                    .mt(px(space::X3))
                    .text_center()
                    .type_size(Step::Body)
                    .text_color(theme::palette(window).text_muted)
                    .child(t!("inbox.thatsAll").into_owned())
                    .into_any_element(),
                Row::Waiting(count) => task_row::group(
                    theme::palette(window),
                    t!("notifications.waiting").into_owned(),
                    *count,
                    Some(t!("notifications.waitingNote").into_owned()),
                    None,
                    div(),
                )
                .pb(px(space::X2))
                .into_any_element(),
                Row::History(unread) => {
                    let mark = unread.then(|| {
                        let view = view.clone();
                        Button::new("inbox-mark-read", t!("notifications.markAllRead").into_owned())
                            .variant(Variant::Link)
                            .size(Size::Sm)
                            .on_click(move |_, _, cx| {
                                let _ = view.update(cx, |this, cx| {
                                    this.read_before = format::now_ms();
                                    cx.notify();
                                });
                            })
                            .into_any_element()
                    });
                    task_row::group(
                        theme::palette(window),
                        t!("notifications.today").into_owned(),
                        0,
                        None,
                        mark,
                        div(),
                    )
                    .pt(px(space::X4))
                    .pb(px(space::X2))
                    .into_any_element()
                }
                Row::Past(past, unread) => {
                    let p = theme::palette(window);
                    let open = {
                        let (view, chat) = (view.clone(), past.chat.clone());
                        move |_: &ClickEvent, _: &mut Window, cx: &mut App| {
                            let _ = view.update(cx, |_, cx| cx.emit(InboxEvent::OpenChat(chat.clone())));
                        }
                    };
                    let dot = div()
                        .id(SharedString::from(format!("{}-dot", past.key)))
                        .size(px(space::X1_5 + space::X0_5))
                        .rounded_full()
                        .when(*unread, |d| {
                            d.bg(p.accent).aria_label(t!("notifications.unread").into_owned())
                        });
                    let row = NavRow::new(SharedString::from(past.key.clone()), past.title.clone())
                        .in_card()
                        .leading(
                            AgentFace::new(SharedString::from(format!("{}-face", past.key)), past.tone)
                                .size(face::FACE_M),
                        )
                        .detail(past.meta.clone(), None)
                        .trailing(
                            div()
                                .flex()
                                .items_center()
                                .gap(px(space::X3))
                                .child(
                                    div()
                                        .type_size(Step::Small)
                                        .tabular_nums()
                                        .text_color(p.text_muted)
                                        .child(format::clock(past.at, format::lang())),
                                )
                                .child(dot),
                        )
                        .on_click(open);
                    div().pb(px(space::X1)).child(row).into_any_element()
                }
                Row::Yours(task) => {
                    let p = theme::palette(window);
                    let open = task_row::opener(view.clone(), InboxEvent::OpenChat);
                    let actions = task_row::actions("inbox", task, TaskState::Yours, &open, None);
                    let row = task_row::row(p, task, TaskState::Yours, store.read(cx), actions, open);
                    div()
                        .id(SharedString::from(format!("inbox-yours-{}", task.id)))
                        .pb(px(space::X4))
                        .child(row)
                        .into_any_element()
                }
                Row::Card(a, answer, focus) => {
                    let decide: approval::Decide = {
                        let view = view.clone();
                        Rc::new(move |id, outcome, reason, _, cx| {
                            let _ = view.update(cx, |this, cx| this.decide(id, outcome, reason, cx));
                        })
                    };
                    let open: approval::OpenChat = {
                        let view = view.clone();
                        Rc::new(move |chat_id, _, cx| {
                            let _ = view.update(cx, |_, cx| cx.emit(InboxEvent::OpenChat(chat_id)));
                        })
                    };
                    let card = if inbox::is_ask_me(a) {
                        approval::ask_card(a, &store, decide, Some(open), approval::CardFace::Large, window, cx)
                    } else {
                        let name = store.read(cx).agent_name(a.agent_id.as_deref());
                        let details = approval::details(a, &name, window, cx);
                        approval::card_focus(
                            a,
                            store.read(cx),
                            answer.as_ref(),
                            decide,
                            approval::Place {
                                open: Some(open),
                                face: approval::CardFace::Large,
                            },
                            &details,
                            *focus,
                            window,
                        )
                    };
                    div()
                        .id(SharedString::from(format!("inbox-row-{}", a.id)))
                        .test_support()
                        .pb(px(space::X4))
                        .child(card)
                        .into_any_element()
                }
                Row::Check(step) => {
                    let open: CheckOpen = {
                        let view = view.clone();
                        Rc::new(move |routine, run, _, cx| {
                            let _ = view.update(cx, |_, cx| cx.emit(InboxEvent::OpenRun { routine, run }));
                        })
                    };
                    let routine = store
                        .read(cx)
                        .routines
                        .iter()
                        .find(|r| r.id == step.routine_id)
                        .map(|r| r.name.clone());
                    div()
                        .id(SharedString::from(format!(
                            "inbox-check-{}-{}",
                            step.run_id, step.step_id
                        )))
                        .test_support()
                        .pb(px(space::X4))
                        .child(check_card(step, routine, open, window))
                        .into_any_element()
                }
            });
            div()
                .flex_1()
                .min_h_0()
                .child(
                    list.size_full()
                        .max_w(px(crate::ui::layout::PAGE_W))
                        .mx_auto()
                        .px(px(space::X6))
                        .pt(px(space::X10)),
                )
                .into_any_element()
        };
        div().flex().flex_col().size_full().child(body)
    }
}

/// A Check card (the web's UncertainItem): a warning shield, the routine's name, what happened, and "Open the run",
/// which goes to the run's page where the step is decided (spec 013). It is drawn as the approval cards are.
fn check_card(
    step: &RoutinesUncertainSuccessItem,
    routine: Option<String>,
    open: CheckOpen,
    window: &mut Window,
) -> AnyElement {
    let p = theme::palette(window);
    let who = routine.unwrap_or_else(|| t!("flows.run.title").into_owned());
    let shield = crate::ui::icon::icon(IconName::ShieldAlert, crate::ui::icon::MD).text_color(p.warning);
    let (routine_id, run_id) = (step.routine_id.clone(), step.run_id.clone());
    let open_run = Button::new(
        SharedString::from(format!("inbox-check-open-{}-{}", step.run_id, step.step_id)),
        t!("flows.uncertain.open").into_owned(),
    )
    .variant(Variant::Secondary)
    .size(Size::Sm)
    .on_click(move |_, window, cx| open(routine_id.clone(), run_id.clone(), window, cx));
    approval::item(
        p,
        Some(shield.into_any_element()),
        who,
        Some(t!("flows.uncertain.context").into_owned()),
    )
    .child(
        div()
            .type_size(Step::Body)
            .text_color(p.text_secondary)
            .child(t!("flows.uncertain.title").into_owned()),
    )
    .child(div().flex().justify_end().child(open_run))
    .into_any_element()
}

#[cfg(test)]
mod tests {
    // The built-in #[test]: the parent glob-imports gpui_kit, whose `test` macro would otherwise shadow it.
    use core::prelude::v1::test;
    use std::{cell::RefCell, rc::Rc};

    use gpui_kit::{AppContext as _, TestAppContext, base::Root, test::TestWindowExt as _};
    use serde_json::json;

    use super::{Inbox, InboxEvent};
    use crate::{
        net::types::{Approval, RoutinesUncertainSuccessItem},
        screens::home::harness,
    };

    /// A routine step whose write may have gone out, in run `run`.
    fn check(run: &str, at: f64) -> RoutinesUncertainSuccessItem {
        harness::wire(json!({
            "at": at, "nodeId": "node-1", "routineId": "routine-1", "runId": run, "stepId": "step-1"
        }))
    }

    /// A tool call waiting for a decision: one card in the inbox. The inbox lists the newest first, so call 0 is the newest.
    fn call(i: usize) -> Approval {
        harness::wire(json!({
            "actionLabel": null, "agentId": null, "alwaysKey": null, "args": "{}", "chatId": "chat-1",
            "consequence": null, "createdAt": (500 - i) as f64, "cwd": null, "decidedAt": null, "expiresAt": 2.0,
            "id": format!("call-{i}"), "kind": "tool", "outcome": null, "preview": null, "proposal": null,
            "runStepId": null, "stepId": null, "summary": format!("Read note {i}"), "title": null,
            "tool": "Read", "turnId": null
        }))
    }

    #[gpui_kit::test]
    async fn a_long_inbox_mounts_the_cards_in_view_and_follows_the_scroll(cx: &mut TestAppContext) {
        harness::globals(cx);
        let store = harness::store(cx);
        store.update(cx, |s, cx| {
            s.approvals = (0..500).map(call).collect();
            s.loaded = true;
            cx.notify();
        });
        let (window, inbox) = cx.update(|cx| {
            let store = store.clone();
            let (window, inbox) =
                gpui_kit::open_window(harness::options(), cx, move |_, cx| cx.new(|cx| Inbox::new(store, cx)))
                    .expect("the window opens");
            (window.downcast::<Root>().expect("the window's root"), inbox)
        });
        // The cards whose rows the frame drew: the ones a person can see, with the overscan.
        let mounted = |cx: &mut TestAppContext| {
            harness::frame(cx, window, |w| {
                (0..500)
                    .filter(|i| w.try_find(format!("inbox-row-call-{i}")).is_some())
                    .collect::<Vec<usize>>()
            })
        };
        let top = mounted(cx);
        assert!(top.contains(&0), "the newest card is in view");
        assert!(
            !top.is_empty() && top.len() < 20,
            "{} of 500 cards mounted at the top",
            top.len()
        );
        inbox.update(cx, |this, cx| {
            this.cards.state().scroll_to_end();
            cx.notify();
        });
        let end = mounted(cx);
        assert!(
            end.contains(&499) && !end.contains(&0),
            "the last card is in view after scrolling"
        );
        assert!(
            !end.is_empty() && end.len() < 20,
            "{} of 500 cards mounted at the end",
            end.len()
        );
    }

    #[gpui_kit::test]
    async fn a_routine_write_that_may_have_gone_out_waits_as_a_check_card_that_opens_its_run(cx: &mut TestAppContext) {
        harness::globals(cx);
        let store = harness::store(cx);
        store.update(cx, |s, cx| {
            s.uncertain = vec![check("run-1", 400.0)];
            s.loaded = true;
            cx.notify();
        });
        let (window, inbox) = cx.update(|cx| {
            let store = store.clone();
            let (window, inbox) =
                gpui_kit::open_window(harness::options(), cx, move |_, cx| cx.new(|cx| Inbox::new(store, cx)))
                    .expect("the window opens");
            (window.downcast::<Root>().expect("the window's root"), inbox)
        });
        let opened: Rc<RefCell<Vec<(String, String)>>> = Rc::default();
        let log = opened.clone();
        let _subscription = cx.update(|cx| {
            cx.subscribe(&inbox, move |_, event: &InboxEvent, _| {
                if let InboxEvent::OpenRun { routine, run } = event {
                    log.borrow_mut().push((routine.clone(), run.clone()));
                }
            })
        });
        let drawn = harness::frame(cx, window, |w| w.try_find("inbox-check-run-1-step-1").is_some());
        assert!(drawn, "the step that may have sent something is listed as a Check card");
        assert_eq!(
            inbox.read_with(cx, |this, cx| this.count(cx)),
            0,
            "a Check card is listed but not counted (SC-002)"
        );
        cx.update_window(window.into(), |_, window, cx| {
            window.click("inbox-check-open-run-1-step-1", cx)
        })
        .expect("the window is open");
        assert_eq!(
            opened.borrow().as_slice(),
            [("routine-1".to_string(), "run-1".to_string())],
            "Open the run goes to that run, once"
        );
    }
}
