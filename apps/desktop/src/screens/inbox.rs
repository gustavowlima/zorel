// Pending (spec 019 T034, the web app's src/features/inbox.tsx): every open approval and question across chats, newest first,
// filtered by kind. Deciding here is the same as deciding in the chat; a routine's "Ask me" step can be edited before it
// is approved (approval::ask_card). The list refreshes when a chat's status changes (the Store's StatusChanged), as the
// web refetches on its key. The cards are a long list (ui/long_list): only the cards in view are built.
// A routine's write that may have gone out (spec 013) waits here too, as a Check card: it opens the run, where the
// person decides (parity 5.21, the web app's src/features/inbox.tsx UncertainItem).
use gpui_kit::assets::IconName;
use gpui_kit::{base::input::TextareaState, prelude::FluentBuilder, *};
use rust_i18n::t;

use std::rc::Rc;

use crate::net::types::{Approval, RoutinesUncertainSuccessItem};
use crate::screens::approval::{self, is_question};
use crate::ui::button::{Button, Size, Variant};
use crate::ui::long_list::LongList;
use crate::ui::space;
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    state::store::{StatusChanged, Store},
    theme::{self},
    ui::segmented::{self, Segmented},
};
use zorel_model::home::inbox;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Filter {
    All,
    Approvals,
    Questions,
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
}

/// What the list shows: a card (with its answer box, for a question), a Check card, then the line that closes the list.
/// The approval and the step are boxed so the closing line doesn't carry their size (clippy's large_enum_variant).
enum Row {
    /// The line above the cards: how many wait.
    Intro(usize),
    /// The card, its answer box, and whether it is the one in focus (the first: only it carries the blue Approve).
    Card(Box<Approval>, Option<Entity<TextareaState>>, bool),
    Check(Box<RoutinesUncertainSuccessItem>),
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
        };
        inbox.refresh(cx);
        inbox
    }

    /// Open approvals and questions (what agents learn is kept at once, with Undo in the chat: nothing waits here).
    pub fn count(&self, cx: &App) -> usize {
        let store = self.store.read(cx);
        inbox::counts(&store.needs_you(), store.uncertain.len()).all
    }

    /// Re-reads the proposed memories (approvals live in the Store, refreshed with every status change).
    pub fn refresh(&mut self, cx: &mut Context<Self>) {
        self.store.update(cx, |s, cx| s.reload_memories(cx));
    }

    fn decide(&mut self, id: String, outcome: &'static str, reason: Option<String>, cx: &mut Context<Self>) {
        self.store.update(cx, |store, cx| store.decide(id, outcome, reason, cx));
    }
}

impl Render for Inbox {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl Inbox {
    /// The filter, for the window's strip: All, Approvals, Questions, each with how many wait.
    pub fn tabs(inbox: &Entity<Self>, cx: &App) -> Segmented {
        let this = inbox.read(cx);
        let store = this.store.read(cx);
        let counts = inbox::counts(&store.needs_you(), store.uncertain.len());
        let tabs = [
            (Filter::All, "inbox.all", counts.all),
            (Filter::Approvals, "inbox.approvals", counts.approvals),
            (Filter::Questions, "inbox.questions", counts.questions),
        ];
        // The prototype's segmented choice (ui/segmented): its marker slides to the filter picked.
        let selected = tabs.iter().position(|(f, _, _)| *f == this.filter).unwrap_or(0);
        let order: Vec<Filter> = tabs.iter().map(|(f, _, _)| *f).collect();
        let labels = tabs
            .into_iter()
            .map(|(_, key, count)| {
                if count > 0 {
                    format!("{} · {count}", t!(key)).into()
                } else {
                    t!(key).into_owned().into()
                }
            })
            .collect();
        let view = inbox.downgrade();
        let pick: segmented::OnPick = Rc::new(move |ix, _, cx| {
            let _ = view.update(cx, |this, cx| {
                this.filter = order[ix];
                cx.notify();
            });
        });
        Segmented::new("inbox-filter", t!("inbox.title").into_owned(), labels, selected, pick).quiet()
    }

    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let approvals = self.store.read(cx).needs_you();
        let checks = self.store.read(cx).uncertain.clone();
        let loaded = self.store.read(cx).loaded;
        let show = |f: Filter, filter: Filter| filter == Filter::All || filter == f;
        let filter = self.filter;

        // Newest first, the Check cards among the approvals (the web's inbox.tsx). The answer boxes are made here, where
        // the window is: a row only reads them.
        let mut shown: Vec<(f64, String, Row)> = Vec::new();
        for a in approvals {
            let question = is_question(&a);
            if !show(if question { Filter::Questions } else { Filter::Approvals }, filter) {
                continue;
            }
            let answer = question.then(|| approval::answer_box(&mut self.answers, &a.id, 2, window, cx));
            shown.push((a.created_at, a.id.clone(), Row::Card(Box::new(a), answer, false)));
        }
        if show(Filter::Approvals, filter) {
            for step in checks {
                let key = format!("check-{}-{}", step.run_id, step.step_id);
                shown.push((step.at, key, Row::Check(Box::new(step))));
            }
        }
        shown.sort_by(|a, b| b.0.total_cmp(&a.0));
        // The first card in the list is the one in focus.
        if let Some((_, _, Row::Card(_, _, focus))) = shown.iter_mut().find(|(_, _, r)| matches!(r, Row::Card(..))) {
            *focus = true;
        }

        // The title and the filter sit in the window's strip (app.rs › strip, Inbox::tabs).
        let body = if shown.is_empty() {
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
                        .when(loaded, |c| c.child(empty_state(window))),
                )
                .into_any_element()
        } else {
            let mut rows: Vec<(String, Row)> = shown.into_iter().map(|(_, key, row)| (key, row)).collect();
            rows.insert(0, ("inbox-intro".to_string(), Row::Intro(rows.len())));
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
                Row::Intro(count) => div()
                    .pb(px(space::X4))
                    .type_size(Step::Body)
                    .text_color(theme::palette(window).text_muted)
                    .child(if *count == 1 {
                        t!("inbox.intro.one").into_owned()
                    } else {
                        t!("inbox.intro.many", count = count).into_owned()
                    })
                    .into_any_element(),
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

/// The empty list (the prototype's "Nenhuma pendência"): a 40 px tile with the check-circle, the title and a hint.
fn empty_state(window: &Window) -> Div {
    let p = theme::palette(window);
    div()
        .flex()
        .flex_col()
        .items_center()
        .gap(px(space::X2))
        .py(px(space::X12))
        .text_center()
        .child(
            div()
                .mb(px(space::X2))
                .size(px(space::X10))
                .rounded(px(crate::theme::tokens::RADIUS_CONTROL))
                .bg(p.bg_control)
                .flex()
                .items_center()
                .justify_center()
                .text_color(p.text_secondary)
                .child(crate::ui::icon::icon(IconName::CircleCheck, crate::ui::icon::MD)),
        )
        .child(
            div()
                .id("inbox-empty")
                .type_step(Step::Lead)
                .font_weight(FontWeight::SEMIBOLD)
                .child(t!("inbox.empty").into_owned()),
        )
        .child(
            div()
                .max_w(px(crate::ui::layout::LIST_W))
                .type_size(Step::Body)
                .text_color(p.text_muted)
                .child(t!("inbox.emptyDesc").into_owned()),
        )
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
