// Home's sections under the box (design spec, phases 1–2): Pendências (the first two decided in place), Working now,
// the brief ("Since your last brief"), the badges beside the greeting and "Start here". Which of them show, and how, is
// decided in feed.rs; this file only draws a decided state.
use std::rc::Rc;

use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;

use super::{
    Home,
    feed::{Brief, Facts, Shown, brief_rows},
};
use crate::{
    format,
    i18n::tn,
    labels,
    net::types::Routine,
    route::Route,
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
const IDEAS: [&str; 3] = ["home.start.summarize", "home.start.message", "home.start.research"];

/// The next planned routine run, if any (the brief's last row).
fn next_routine(store: &Store) -> Option<&Routine> {
    store
        .routines
        .iter()
        .filter(|r| r.enabled && r.next_run_at.is_some())
        .min_by(|a, b| a.next_run_at.unwrap_or(0.).total_cmp(&b.next_run_at.unwrap_or(0.)))
}

impl Home {
    /// What the feed is decided from (feed.rs): the store's lists, what waits, who works, the brief.
    pub(super) fn facts(&self, cx: &App) -> Facts {
        let store = self.store.read(cx);
        let brief = match (&self.today, self.today_failed) {
            (Some(today), _) => Brief::Rows(brief_rows(
                today.found.len(),
                today.quiet,
                next_routine(store).is_some(),
            )),
            (None, true) => Brief::Failed,
            (None, false) => Brief::Loading,
        };
        Facts {
            lists_loaded: store.loaded,
            waiting: store.needs_you().len(),
            working: store.working_chats().len(),
            brief,
        }
    }

    /// What sits beside the greeting: one badge per kind that has something, its dot in the state's colour (amber =
    /// Pendências, blue = working). Nothing to say (or still loading): no badge.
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
        let approvals = self.store.read(cx).needs_you();
        let see_all = (approvals.len() > 2).then(|| {
            Button::new("see-all", t!("home.seeAll", count = approvals.len()).into_owned())
                .variant(Variant::Ghost)
                .size(Size::Sm)
                .on_click(cx.listener(|this, _, _, cx| this.go(Route::Inbox, cx)))
                .into_any_element()
        });
        let mut cards = Vec::new();
        for a in approvals.iter().take(2) {
            let answer = approval::is_question(a).then(|| self.answer_box(&a.id, window, cx));
            let store = self.store.clone();
            let decide: approval::Decide = Rc::new(move |id, outcome, reason, _, cx| {
                store.update(cx, |s, cx| s.decide(id, outcome, reason, cx));
            });
            let view = cx.entity().downgrade();
            let open: approval::OpenChat = Rc::new(move |chat_id, _, cx| {
                let _ = view.update(cx, |this, cx| this.go(Route::Chat { id: chat_id }, cx));
            });
            cards.push(approval::card(
                a,
                self.store.read(cx),
                answer.as_ref(),
                decide,
                Some(open),
                approval::CardFace::Large,
                window,
            ));
        }
        layout::lead_section(
            p,
            title,
            Some(layout::count_pill(p, approvals.len())),
            see_all,
            div().flex().flex_col().gap(px(space::X3)).children(cards),
        )
    }

    // Chats an agent works in now, each with its face and what it does.
    pub(super) fn working_now(&self, p: &Palette, shown: Shown, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let title = t!("home.workingNow").into_owned();
        if shown != Shown::Rows {
            return layout::lead_section(p, title, None, None, skeleton::rows("working-sk", 1, window, cx));
        }
        let store = self.store.read(cx);
        let live = store.working_chats();
        let count = live.len();
        let rows: Vec<AnyElement> = live
            .into_iter()
            .map(|(status, chat)| {
                let lead = chat.agent_ids.first().and_then(|id| store.agent(id));
                let mark: AnyElement = match lead {
                    Some(a) => AgentFace::new(
                        SharedString::from(format!("working-{}", chat.id)),
                        store.tone(Some(&a.id)),
                    )
                    .size(face::FACE_L)
                    .state(FaceState::Working)
                    .into_any_element(),
                    None => WorkingRing::new(SharedString::from(format!("ring-{}", chat.id)))
                        .size(face::FACE_L)
                        .into_any_element(),
                };
                let id = chat.id.clone();
                NavRow::new(
                    SharedString::from(format!("working-row-{}", chat.id)),
                    labels::chat_title(chat),
                )
                .in_card()
                .leading(mark)
                .detail(labels::status_label(status, store), None)
                .emphasis(true)
                .trailing(icon(IconName::ChevronRight, icon::MD).text_color(p.text_muted))
                .on_click(cx.listener(move |this, _, _, cx| this.go(Route::Chat { id: id.clone() }, cx)))
                .into_any_element()
            })
            .collect();
        layout::lead_section(
            p,
            title,
            Some(layout::count_pill(p, count)),
            None,
            layout::rows(p).children(rows),
        )
    }

    // What the routines brought since the last brief, the quiet runs counted, and the next run. Loading: two rows'
    // skeleton (its height kept); a failed first read: the reason and Try again.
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
        let l = format::lang();
        let now = format::now_ms();
        let mut rows: Vec<AnyElement> = Vec::new();
        for run in &today.found {
            let routine = store.routines.iter().find(|r| r.id == run.routine_id);
            let tone = routine.map(|r| store.tone(Some(&r.agent_id)));
            let title = if run.summary.is_empty() {
                t!("routines.runs.outcome.something").into_owned()
            } else {
                run.summary.clone()
            };
            let hint = routine
                .map(|r| r.name.clone())
                .into_iter()
                .chain(std::iter::once(format::time(run.created_at, now, l)))
                .collect::<Vec<_>>()
                .join(" · ");
            // ponytail: a versioned run opens its own page with the routines screen (T054); its chat until then.
            let chat_id = routine.map(|r| r.chat_id.clone());
            rows.push(
                NavRow::new(SharedString::from(format!("today-{}", run.id)), title)
                    .in_card()
                    .when_some(tone, |r, tone| {
                        r.leading(
                            AgentFace::new(SharedString::from(format!("today-face-{}", run.id)), tone)
                                .size(face::FACE_M),
                        )
                    })
                    .detail(hint, None)
                    .when_some(chat_id, |r, id| {
                        r.on_click(cx.listener(move |this, _, _, cx| this.go(Route::Chat { id: id.clone() }, cx)))
                    })
                    .into_any_element(),
            );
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
                time = format::time(next.next_run_at.unwrap_or(0.), now, l)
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
            .child(t!("home.todaySince", time = format::time(today.from, now, l)).into_owned())
            .into_any_element();
        layout::lead_section(p, title, None, Some(since), layout::rows(p).children(rows))
    }

    /// One block in place of three empty sections: what Home is for, and ideas that fill the box.
    pub(super) fn start_here(&self, p: &Palette, cx: &mut Context<Self>) -> Div {
        let ideas: Vec<AnyElement> = IDEAS
            .iter()
            .map(|&key| {
                Button::new(SharedString::from(format!("idea-{key}")), t!(key).into_owned())
                    .variant(Variant::Secondary)
                    .size(Size::Sm)
                    .round()
                    .on_click(cx.listener(move |this, _, window, cx| this.use_idea(key, window, cx)))
                    .into_any_element()
            })
            .collect();
        layout::card(p).child(
            div()
                .flex()
                .flex_col()
                .gap(px(space::X4))
                .px(px(space::X3))
                .py(px(space::X3))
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
                                .child(div().type_step(Step::Lead).child(t!("home.start.title").into_owned()))
                                .child(
                                    div()
                                        .type_step(Step::Small)
                                        .text_color(p.text_muted)
                                        .child(t!("home.start.hint").into_owned()),
                                ),
                        ),
                )
                .child(div().flex().flex_wrap().gap(px(space::X2)).children(ideas)),
        )
    }
}
