// Home's sections under the box (design spec, phases 1–2): Pendências (the first two decided in place), Working now,
// the brief ("Since your last brief"), the badges beside the greeting and "Start here". Which of them show, and how, is
// decided in zorel_model::home::feed; the brief's rules (dots, which page a run opens) in zorel_model::home::brief.
// This file only draws a decided state and sends the person's presses on.
use std::rc::Rc;

use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::json;
use zorel_model::home::{
    brief::{self, Dot},
    feed::{Brief, Facts, Shown, brief_rows},
    inbox,
};

use super::Home;
use crate::{
    format,
    i18n::tn,
    labels,
    net::types::{Chat, ChatStatus, Routine, RoutineRun},
    route::Route,
    runtime,
    screens::approval,
    state::store::Store,
    theme::tokens::{self, Palette},
    ui::{
        button::{Button, Size, Variant},
        face::{self, AgentFace, FaceState, WorkingRing},
        icon::{self, icon},
        layout,
        nav::NavRow,
        skeleton, space,
        type_scale::{Step, TypeStep},
    },
};

/// The ideas "Start here" offers (pt/en text in packages/i18n under home.start); a click puts one in the box.
const IDEAS: [(&str, IconName); 3] = [
    ("home.start.summarize", IconName::FileText),
    ("home.start.message", IconName::Mail),
    ("home.start.research", IconName::Search),
];

/// The next planned routine run, if any (the brief's last row).
fn next_routine(store: &Store) -> Option<&Routine> {
    store
        .routines
        .iter()
        .filter(|r| r.enabled && r.next_run_at.is_some())
        .min_by(|a, b| a.next_run_at.unwrap_or(0.).total_cmp(&b.next_run_at.unwrap_or(0.)))
}

/// The unread dot of a brief row: a small circle in the state's tone.
fn dot(p: &Palette, dot: Dot) -> AnyElement {
    let tone = match dot {
        Dot::Waiting => p.warning,
        Dot::Muted => p.text_muted,
    };
    div()
        .size(px(space::X1_5))
        .flex_none()
        .rounded_full()
        .bg(tone)
        .into_any_element()
}

/// The share of the window's height that Working now may take: past it, its rows scroll inside their box.
const WORKING_SHARE: f32 = 0.4;

/// One running chat as a row of Working now, and whether it is the last (a gap follows every other row).
struct Working {
    status: ChatStatus,
    chat: Chat,
    last: bool,
}

/// One running chat: its face (the lead agent's, or a ring), its title and what it does; a press opens the chat.
fn working_row(
    row: &Working,
    store: &Entity<Store>,
    view: &WeakEntity<Home>,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let p = crate::theme::palette(window);
    let s = store.read(cx);
    let lead = row.chat.agent_ids.first().and_then(|id| s.agent(id));
    let mark: AnyElement = match lead {
        Some(a) => AgentFace::new(
            SharedString::from(format!("working-{}", row.chat.id)),
            s.tone(Some(&a.id)),
        )
        .size(face::FACE_L)
        .state(FaceState::Working)
        .into_any_element(),
        None => WorkingRing::new(SharedString::from(format!("ring-{}", row.chat.id)))
            .size(face::FACE_L)
            .into_any_element(),
    };
    let (id, view) = (row.chat.id.clone(), view.clone());
    let card = NavRow::new(
        SharedString::from(format!("working-row-{}", row.chat.id)),
        labels::chat_title(&row.chat),
    )
    .in_card()
    .leading(mark)
    .detail(labels::status_label(&row.status, s), None)
    .emphasis(true)
    .trailing(icon(IconName::ChevronRight, icon::MD).text_color(p.text_muted))
    .on_click(move |_, _, cx| {
        let _ = view.update(cx, |this, cx| {
            this.go(
                Route::Chat {
                    id: id.clone(),
                    at: None,
                },
                cx,
            )
        });
    });
    div()
        .when(!row.last, |d| d.pb(px(space::X0_5)))
        .child(card)
        .into_any_element()
}

impl Home {
    /// What the feed is decided from (feed.rs): the store's lists, what waits, who works, the brief.
    pub(super) fn facts(&self, cx: &App) -> Facts {
        let store = self.store.read(cx);
        let project = self.scope.read(cx).project_id();
        let brief = match (&self.today, self.today_failed) {
            (Some(today), _) => Brief::Rows(brief_rows(
                today.needs.len(),
                today.found.len(),
                today.quiet,
                next_routine(store).is_some(),
            )),
            (None, true) => Brief::Failed,
            (None, false) => Brief::Loading,
        };
        Facts {
            lists_loaded: store.loaded,
            waiting: store.needs_you_in(project).len(),
            working: store.working_chats_in(project).len(),
            brief,
        }
    }

    /// What sits beside the greeting: one badge per kind that has something, its dot in the state's colour (amber =
    /// Pendências, blue = working). Nothing to say (or still loading): no badge.
    /// The day at a glance (the dashboard strip): what waits for you, who is working, how many agents there are. Each
    /// card opens the place that has the rest.
    pub(super) fn summary(&self, p: &Palette, f: &Facts, cx: &mut Context<Self>) -> Div {
        let agents = self
            .store
            .read(cx)
            .agents
            .iter()
            .filter(|a| a.builtin.is_none() && a.archived_at.is_none())
            .count();
        let card = |id: &'static str,
                    glyph: IconName,
                    n: usize,
                    label: String,
                    tone: Rgba,
                    route: Route,
                    cx: &mut Context<Self>| {
            layout::card(p)
                .id(id)
                .flex_1()
                .min_w_0()
                .px(px(space::X4))
                .py(px(space::X3_5))
                .flex()
                .items_center()
                .gap(px(space::X3))
                .cursor_pointer()
                .hover(|d| d.bg(p.bg_control))
                .child(crate::ui::layout::power_lead(
                    crate::ui::icon::icon(glyph, crate::ui::icon::MD)
                        .text_color(tone)
                        .into_any_element(),
                    p,
                ))
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .min_w_0()
                        .child(
                            div()
                                .type_step(Step::Lead)
                                .font_weight(FontWeight::SEMIBOLD)
                                .tabular_nums()
                                .child(n.to_string()),
                        )
                        .child(
                            div()
                                .type_size(Step::Small)
                                .text_color(p.text_muted)
                                .truncate()
                                .child(label),
                        ),
                )
                .on_click(cx.listener(move |this, _, _, cx| this.go(route.clone(), cx)))
        };
        div()
            .flex()
            .gap(px(space::X3))
            .child(card(
                "sum-pending",
                IconName::Inbox,
                f.waiting,
                t!("home.sum.pending").into_owned(),
                if f.waiting > 0 { p.warning } else { p.text_secondary },
                Route::Inbox,
                cx,
            ))
            .child(card(
                "sum-working",
                IconName::Activity,
                f.working,
                t!("home.sum.working").into_owned(),
                if f.working > 0 { p.accent } else { p.text_secondary },
                Route::Agents,
                cx,
            ))
            .child(card(
                "sum-agents",
                IconName::Users,
                agents,
                t!("home.sum.agents").into_owned(),
                p.text_secondary,
                Route::Agents,
                cx,
            ))
    }

    pub(super) fn badges(&self, p: &Palette, f: &Facts) -> Vec<AnyElement> {
        if !f.lists_loaded {
            return Vec::new();
        }
        let mut out = Vec::new();
        if f.waiting > 0 {
            let label = tn("home.badge.pending", f.waiting as i64);
            out.push(layout::badge(p, "badge-pending", p.warning, label).into_any_element());
        }
        if f.working > 0 {
            let label = tn("home.badge.working", f.working as i64);
            out.push(layout::badge(p, "badge-working", p.accent, label).into_any_element());
        }
        out
    }

    // The first two approvals and questions, decided here; all of them in Pendências.
    pub(super) fn needs_you(&mut self, p: &Palette, shown: Shown, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let title = t!("home.needsYou").into_owned();
        if shown != Shown::Rows {
            // Until the lists arrive, nothing is known: the shape of two cards, never "all clear".
            let cards = div()
                .flex()
                .flex_col()
                .gap(px(space::X3))
                .child(skeleton::card("needs-sk-0", tokens::ROW_H * 2., window, cx))
                .child(skeleton::card("needs-sk-1", tokens::ROW_H * 2., window, cx));
            return layout::lead_section(p, title, None, None, cards);
        }
        let project = self.scope.read(cx).project_id();
        let approvals = self.store.read(cx).needs_you_in(project);
        let (count, all_link) = needs_you_plan(approvals.len(), project.is_some());
        let see_all = all_link.then(|| {
            Button::new("see-all", t!("home.seeAll", count = approvals.len()).into_owned())
                .variant(Variant::Ghost)
                .size(Size::Sm)
                .on_click(cx.listener(|this, _, _, cx| this.go(Route::Inbox, cx)))
                .into_any_element()
        });
        let mut cards: Vec<AnyElement> = Vec::new();
        for a in approvals.iter().take(count) {
            let answer =
                approval::is_question(a).then(|| approval::answer_box(&mut self.answers, &a.id, 2, window, cx));
            let store = self.store.clone();
            let decide: approval::Decide = Rc::new(move |id, outcome, reason, _, cx| {
                store.update(cx, |s, cx| s.decide(id, outcome, reason, cx));
            });
            let view = cx.entity().downgrade();
            let open: approval::OpenChat = Rc::new(move |chat_id, _, cx| {
                let _ = view.update(cx, |this, cx| this.go(Route::Chat { id: chat_id, at: None }, cx));
            });
            let card = if inbox::is_ask_me(a) {
                approval::ask_card(
                    a,
                    &self.store,
                    decide,
                    Some(open),
                    approval::CardFace::Large,
                    window,
                    cx,
                )
            } else {
                let name = self.store.read(cx).agent_name(a.agent_id.as_deref());
                let details = approval::details(a, &name, window, cx);
                approval::card(
                    a,
                    self.store.read(cx),
                    answer.as_ref(),
                    decide,
                    approval::Place {
                        open: Some(open),
                        face: approval::CardFace::Large,
                    },
                    &details,
                    window,
                )
            };
            cards.push(card.into_any_element());
        }
        layout::lead_section(
            p,
            title,
            Some(layout::count_pill(p, approvals.len())),
            see_all,
            div().flex().flex_col().gap(px(space::X3)).children(cards),
        )
    }

    // Chats an agent works in now, each with its face and what it does: a long list (ui/long_list) in a box as tall as its
    // rows, up to a share of the window; past that the box scrolls, so only the rows in view are built.
    pub(super) fn working_now(
        &mut self,
        p: &Palette,
        shown: Shown,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Div {
        let title = t!("home.workingNow").into_owned();
        if shown != Shown::Rows {
            return layout::lead_section(p, title, None, None, skeleton::rows("working-sk", 1, window, cx));
        }
        let project = self.scope.read(cx).project_id();
        let live: Vec<(ChatStatus, Chat)> = self
            .store
            .read(cx)
            .working_chats_in(project)
            .into_iter()
            .map(|(status, chat)| (status.clone(), chat.clone()))
            .collect();
        let count = live.len();
        let rows: Vec<(String, Working)> = live
            .into_iter()
            .enumerate()
            .map(|(i, (status, chat))| {
                let row = Working {
                    status,
                    chat,
                    last: i + 1 == count,
                };
                (row.chat.id.clone(), row)
            })
            .collect();
        let (store, view) = (self.store.clone(), cx.entity().downgrade());
        let list = self
            .working
            .list(rows, move |row, window, cx| working_row(row, &store, &view, window, cx));
        // Each row is ROW_H high, with X0_5 between rows: the box is as tall as they are, up to its share of the window.
        let rows_h = px(tokens::ROW_H) * count as f32 + px(space::X0_5) * count.saturating_sub(1) as f32;
        let cap = window.viewport_size().height * WORKING_SHARE;
        let height = if rows_h < cap { rows_h } else { cap };
        layout::lead_section(
            p,
            title,
            Some(layout::count_pill(p, count)),
            None,
            layout::rows(p).child(list.h(height)),
        )
    }

    // What the routines brought since the last brief: the runs that need the person (until opened), then what they
    // found, the quiet runs counted, and the next run. Loading: two rows' skeleton (its height kept); a failed first
    // read: the reason and Try again.
    pub(super) fn brief(&self, p: &Palette, shown: Shown, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let title = t!("home.today").into_owned();
        let today = match (shown, self.today.as_ref()) {
            (Shown::Rows, Some(today)) => today,
            (Shown::Failed, _) => {
                let retry = layout::retry_row(
                    p,
                    "today-retry",
                    t!("home.todayFailed").into_owned(),
                    cx.listener(|this, _, _, cx| this.retry_today(cx)),
                );
                return layout::lead_section(p, title, None, None, retry);
            }
            _ => return layout::lead_section(p, title, None, None, skeleton::rows("today-sk", 2, window, cx)),
        };
        let store = self.store.read(cx);
        let mut rows: Vec<AnyElement> = Vec::new();
        for run in today.needs.iter().chain(&today.found) {
            rows.push(self.brief_run(p, run, store, cx));
        }
        // The quiet runs and the next run open Routines (the week shows them all).
        if today.quiet > 0. {
            rows.push(
                NavRow::new("today-quiet", tn("today.quiet", today.quiet as i64))
                    .in_card()
                    .on_click(cx.listener(|this, _, _, cx| this.go(Route::Routines, cx)))
                    .into_any_element(),
            );
        }
        if let Some(next) = next_routine(store) {
            let label = t!(
                "home.nextRun",
                name = next.name,
                time = format::time(next.next_run_at.unwrap_or(0.), format::now_ms(), format::lang())
            )
            .into_owned();
            rows.push(
                NavRow::new("today-next", label)
                    .in_card()
                    .icon(IconName::AlarmClock)
                    .on_click(cx.listener(|this, _, _, cx| this.go(Route::Routines, cx)))
                    .into_any_element(),
            );
        }
        // Like the other sections: the title (and since when) above, the rows in a card.
        let since = div()
            .type_step(Step::Small)
            .text_color(p.text_muted)
            .child(
                t!(
                    "home.todaySince",
                    time = format::time(today.from, format::now_ms(), format::lang())
                )
                .into_owned(),
            )
            .into_any_element();
        layout::lead_section(p, title, None, Some(since), layout::rows(p).children(rows))
    }

    /// One run of the brief: its agent's face, what it found (or "something" when it gave no summary), the routine and
    /// when it came, a dot until it is opened. Its page (a flow run) or its chat opens on press.
    fn brief_run(&self, p: &Palette, run: &RoutineRun, store: &Store, cx: &Context<Self>) -> AnyElement {
        let routine = store.routines.iter().find(|r| r.id == run.routine_id);
        let title = if run.summary.is_empty() {
            t!("routines.runs.outcome.something").into_owned()
        } else {
            run.summary.clone()
        };
        let hint = routine
            .map(|r| r.name.clone())
            .into_iter()
            .chain(std::iter::once(format::time(
                run.created_at,
                format::now_ms(),
                format::lang(),
            )))
            .collect::<Vec<_>>()
            .join(" · ");
        let mut row = NavRow::new(SharedString::from(format!("today-{}", run.id)), title)
            .in_card()
            .detail(hint, None);
        if let Some(routine) = routine {
            let tone = store.tone(Some(&routine.agent_id));
            row = row
                .leading(AgentFace::new(SharedString::from(format!("today-face-{}", run.id)), tone).size(face::FACE_M));
        }
        if let Some(unread) = brief::unread_dot(run) {
            row = row.trailing(dot(p, unread));
        }
        if let Some(routine) = routine {
            let (run, routine_id, chat) = (run.clone(), routine.id.clone(), routine.chat_id.clone());
            row =
                row.on_click(cx.listener(move |this, _, _, cx| {
                    this.open_brief_run(&run, routine_id.clone(), Some(chat.clone()), cx)
                }));
        }
        row.into_any_element()
    }

    /// A run from the brief: an unread one is marked read first (it leaves the "needs" list and loses its dot), then its
    /// page (a flow run) or its chat opens.
    fn open_brief_run(&mut self, run: &RoutineRun, routine_id: String, chat: Option<String>, cx: &mut Context<Self>) {
        if brief::unread_dot(run).is_some() {
            self.mark_read(run.id.clone(), cx);
        }
        let route = if brief::opens_run_page(run) {
            Route::RoutineRun {
                id: routine_id,
                run: run.id.clone(),
            }
        } else {
            match chat {
                Some(id) => Route::Chat { id, at: None },
                None => return,
            }
        };
        self.go(route, cx);
    }

    /// Marks a run read at the engine (POST /api/today/read): it shows read at once, then the brief is read again.
    fn mark_read(&mut self, run_id: String, cx: &mut Context<Self>) {
        let now = format::now_ms();
        if let Some(today) = self.today.as_mut() {
            for run in today
                .needs
                .iter_mut()
                .chain(today.found.iter_mut())
                .filter(|r| r.id == run_id)
            {
                run.read_at = Some(now);
            }
        }
        cx.notify();
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let body = json!({ "runIds": [run_id] });
            let sent =
                runtime::spawn(async move { http.post::<_, serde_json::Value>("/api/today/read", &body).await }).await;
            if !matches!(sent, Ok(Ok(_))) {
                eprintln!("today/read: the run didn't stay read");
            }
            let _ = this.update(cx, |this, cx| this.refresh(cx));
        })
        .detach();
    }

    /// One block in place of three empty sections: what Home is for, and ideas that fill the box.
    pub(super) fn start_here(&self, p: &Palette, cx: &mut Context<Self>) -> Div {
        let ideas: Vec<AnyElement> = IDEAS
            .iter()
            .map(|&(key, glyph)| {
                Button::new(SharedString::from(format!("idea-{key}")), t!(key).into_owned())
                    .icon(glyph)
                    .variant(Variant::Secondary)
                    .size(Size::Xs)
                    .on_click(cx.listener(move |this, _, window, cx| this.use_idea(key, window, cx)))
                    .into_any_element()
            })
            .collect();
        // The prototype's starter: the card radius, the face beside the invitation, small chips with an icon each, and
        // the muted line; the way to build an agent is Agents' "Build with AI" and @zorel, not a button here.
        div()
            .rounded(px(tokens::RADIUS_CARD))
            .bg(p.bg_surface)
            .border_1()
            .border_color(p.border)
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X3))
                    .px(px(space::X6))
                    .py(px(space::X5))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X3))
                            .child(AgentFace::new("start-face", 0).size(face::FACE_L))
                            .child(
                                div()
                                    .flex()
                                    .flex_col()
                                    .min_w_0()
                                    .child(div().type_step(Step::Body).child(t!("home.start.title").into_owned()))
                                    .child(
                                        div()
                                            .type_step(Step::Body)
                                            .font_weight(FontWeight::NORMAL)
                                            .text_color(p.text_muted)
                                            .child(t!("home.start.hint").into_owned()),
                                    ),
                            ),
                    )
                    .child(div().flex().flex_wrap().gap(px(space::X2)).children(ideas))
                    // Zorel (the built-in Builder) makes the rest of the team when asked.
                    .child(
                        div()
                            .type_step(Step::Small)
                            .text_color(p.text_muted)
                            .child(t!("home.start.team").into_owned()),
                    ),
            )
    }
}

/// How many approval cards "Needs you" builds, and whether it links to the inbox. Inside a project it shows every one:
/// the inbox is not filtered by project, so a link there would not match the count. Outside it, two cards and a link past two.
fn needs_you_plan(total: usize, in_project: bool) -> (usize, bool) {
    if in_project {
        (total, false)
    } else {
        (total.min(2), total > 2)
    }
}

#[cfg(test)]
mod tests {
    use std::{cell::RefCell, rc::Rc};

    use gpui_kit::{AppContext as _, TestAppContext, test::TestWindowExt as _};
    use serde_json::json;

    use super::super::{Home, HomeEvent, harness};
    use crate::{net::types::Today, route::Route};

    /// A run as the engine sends it: its outcome, when it was read, and the flow version it ran on (None: a spec 012 run).
    fn run(id: &str, outcome: &str, read_at: Option<f64>, version: Option<f64>) -> crate::net::types::RoutineRun {
        harness::wire(json!({
            "id": id, "routineId": "routine-1", "trigger": "schedule", "label": null, "state": "done",
            "outcome": outcome, "summary": "Two invoices are late", "report": null, "turnId": null,
            "messageId": null, "triageTokens": 0, "cost": null, "held": false, "deliveredAt": null,
            "deliveryNote": null, "readAt": read_at, "createdAt": 1.0, "startedAt": null, "endedAt": null,
            "version": version, "chatId": "chat-1"
        }))
    }

    #[gpui_kit::test]
    async fn the_brief_lists_what_needs_you_first_and_opening_a_run_marks_it_read(cx: &mut TestAppContext) {
        harness::globals(cx);
        let store = harness::store(cx);
        let (window, home) = cx.update(|cx| {
            let for_view = store.clone();
            let (window, home) = gpui_kit::open_window(harness::options(), cx, move |window, cx| {
                cx.new(|cx| Home::new(for_view, window, cx))
            })
            .expect("the window opens");
            (window.downcast::<gpui_kit::base::Root>().expect("the root"), home)
        });
        let needs = run("needs-1", "needs", None, None);
        let flow = run("flow-1", "something", None, Some(3.));
        home.update(cx, |h, cx| {
            h.today = Some(harness::wire::<Today>(json!({
                "from": 0.0, "needs": [needs.clone()], "found": [flow.clone()], "quiet": 0.0
            })));
            cx.notify();
        });
        // Needs come first, and each unread run has its row.
        let rows = harness::frame(cx, window, |w| {
            (
                w.try_find("today-needs-1".to_string()).is_some(),
                w.try_find("today-flow-1".to_string()).is_some(),
            )
        });
        assert_eq!(rows, (true, true));

        let routes = Rc::new(RefCell::new(Vec::new()));
        let sink = routes.clone();
        cx.update(|cx| {
            cx.subscribe(&home, move |_, event: &HomeEvent, _| {
                let HomeEvent::Navigate(route) = event;
                sink.borrow_mut().push(route.clone());
            })
            .detach();
        });
        // A spec 012 run opens its chat; a flow run (with a version) its own page. Opening marks it read at once.
        home.update(cx, |h, cx| {
            h.open_brief_run(&needs, "routine-1".into(), Some("chat-1".into()), cx)
        });
        home.update(cx, |h, cx| {
            h.open_brief_run(&flow, "routine-1".into(), Some("chat-1".into()), cx)
        });
        cx.run_until_parked();
        assert_eq!(
            *routes.borrow(),
            vec![
                Route::Chat {
                    id: "chat-1".into(),
                    at: None
                },
                Route::RoutineRun {
                    id: "routine-1".into(),
                    run: "flow-1".into()
                },
            ]
        );
        let read = home.read_with(cx, |h, _| {
            let today = h.today.as_ref().expect("the brief");
            (today.needs[0].read_at.is_some(), today.found[0].read_at.is_some())
        });
        assert_eq!(read, (true, true), "opened runs are read at once, so their dots go");
    }

    /// A chat as the engine lists it: chat 0 is the newest.
    fn chat(i: usize) -> crate::net::types::Chat {
        harness::wire(json!({
            "id": format!("chat-{i}"), "title": format!("Chat {i}"), "createdAt": 1000.0 - i as f64, "position": null,
            "lastAt": null, "parentId": null, "projectId": null, "agentIds": [], "model": "a/b", "accountId": null,
            "effort": null, "access": null, "agentWorktrees": {}, "learnedUntil": 0, "preview": null,
            "resumeAt": null, "summary": "", "modelPinned": false, "summaryUntil": 0, "worktree": null
        }))
    }

    /// A chat whose turn runs.
    fn running(i: usize) -> crate::net::types::ChatStatus {
        harness::wire(json!({
            "chatId": format!("chat-{i}"), "state": "running", "label": "", "unread": false, "updatedAt": 0,
            "agentId": null, "agentIds": [], "waits": []
        }))
    }

    #[gpui_kit::test]
    async fn a_long_working_list_mounts_the_rows_in_view_and_follows_the_scroll(cx: &mut TestAppContext) {
        harness::globals(cx);
        let store = harness::store(cx);
        store.update(cx, |s, cx| {
            s.chats.chats = (0..500).map(chat).collect();
            s.chats.statuses = (0..500).map(|i| (format!("chat-{i}"), running(i))).collect();
            s.loaded = true;
            cx.notify();
        });
        let (window, home) = cx.update(|cx| {
            let for_view = store.clone();
            let (window, home) = gpui_kit::open_window(harness::options(), cx, move |window, cx| {
                cx.new(|cx| Home::new(for_view, window, cx))
            })
            .expect("the window opens");
            (window.downcast::<gpui_kit::base::Root>().expect("the root"), home)
        });
        // The chats whose rows the frame drew: the ones a person can see, with the overscan.
        let mounted = |cx: &mut TestAppContext| {
            harness::frame(cx, window, |w| {
                (0..500)
                    .filter(|i| w.try_find(format!("working-row-chat-{i}")).is_some())
                    .collect::<Vec<usize>>()
            })
        };
        let top = mounted(cx);
        assert!(top.contains(&0), "the newest running chat is in view");
        assert!(
            !top.is_empty() && top.len() < 20,
            "{} of 500 running chats mounted at the top",
            top.len()
        );
        home.update(cx, |h, cx| {
            h.working.state().scroll_to_end();
            cx.notify();
        });
        let end = mounted(cx);
        assert!(
            end.contains(&499) && !end.contains(&0),
            "the last running chat is in view after scrolling"
        );
        assert!(
            !end.is_empty() && end.len() < 20,
            "{} of 500 running chats mounted at the end",
            end.len()
        );
    }

    /// With the lists read and nothing to show, Home is the start card: ideas that fill the box, and no build button
    /// (the Builder is Agents' "Build with AI" and @zorel).
    #[gpui_kit::test]
    async fn the_start_card_offers_ideas_and_no_build_button(cx: &mut TestAppContext) {
        harness::globals(cx);
        let store = harness::store(cx);
        store.update(cx, |s, cx| {
            s.loaded = true;
            cx.notify();
        });
        let (window, home) = cx.update(|cx| {
            let for_view = store.clone();
            let (window, home) = gpui_kit::open_window(harness::options(), cx, move |window, cx| {
                cx.new(|cx| Home::new(for_view, window, cx))
            })
            .expect("the window opens");
            (window.downcast::<gpui_kit::base::Root>().expect("the root"), home)
        });
        home.update(cx, |h, cx| {
            h.today = Some(harness::wire::<Today>(json!({
                "from": 0.0, "needs": [], "found": [], "quiet": 0.0
            })));
            cx.notify();
        });
        assert!(
            harness::frame(cx, window, |w| w
                .try_find("idea-home.start.summarize".to_string())
                .is_some()),
            "the start card is on Home, with its ideas"
        );
        assert!(
            !harness::frame(cx, window, |w| w.try_find("home-start-build".to_string()).is_some()),
            "and no build button"
        );
    }

    /// Inside a project every approval of it is on screen and there is no link to the inbox, which lists them all.
    #[test]
    fn a_project_needs_you_shows_every_approval_and_no_link() {
        assert_eq!(super::needs_you_plan(5, true), (5, false));
        assert_eq!(super::needs_you_plan(0, true), (0, false));
    }

    /// Outside a project it keeps the first two and links to the inbox only past two.
    #[test]
    fn outside_a_project_needs_you_keeps_two_and_links_past_two() {
        assert_eq!(super::needs_you_plan(5, false), (2, true));
        assert_eq!(super::needs_you_plan(2, false), (2, false));
        assert_eq!(super::needs_you_plan(0, false), (0, false));
    }
}
