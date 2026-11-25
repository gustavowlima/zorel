// The pending tray: the decisions an agent of this chat waits on, one card at a time, right above the box (prototype
// "Premium · Chat"). Questions keep their own card with the answer box (approval.rs); the tray is for yes-or-no asks.
use super::*;

use crate::net::types::{Approval, ApprovalKind};
use crate::ui::type_scale::{Step as TypeScale, TypeStep};

/// The tray's position after a step by `by` over `n` decisions: it stops at the ends (the arrows disable there).
pub(super) fn step(at: usize, by: isize, n: usize) -> usize {
    at.saturating_add_signed(by).min(n.saturating_sub(1))
}

impl ChatScreen {
    /// The row the decision was asked from: its live reply, or the finished reply of its turn.
    fn asked_row(&self, a: &Approval) -> Option<usize> {
        let turn = a.turn_id.as_deref()?;
        let log = self.feed.log.borrow();
        self.feed.rows.borrow().iter().position(|r| match r {
            Row::Live(t) => t == turn,
            Row::Message(i) => log
                .messages
                .get(*i)
                .is_some_and(|m| m.role != MessageRole::User && m.turn_id.as_deref() == Some(turn)),
            _ => false,
        })
    }

    /// "See where it asked": the transcript moves to the reply that asked. Nothing moves when that reply is not in the
    /// list (a turn from before the chat was opened).
    fn show_request(&mut self, a: &Approval, cx: &mut Context<Self>) {
        if let Some(ix) = self.asked_row(a) {
            self.scroller.update(cx, |s, cx| s.scroll_to_item(ix, cx));
        }
    }

    /// The tray for `decisions` (none: no tray). Approve and Deny are the engine calls the approval card makes.
    pub(super) fn tray(
        &mut self,
        decisions: &[Approval],
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Option<AnyElement> {
        let n = decisions.len();
        if n == 0 {
            return None;
        }
        self.tray_at = self.tray_at.min(n - 1);
        let at = self.tray_at;
        let a = &decisions[at];
        let p = theme::palette(window);
        let name = self.store.read(cx).agent_name(a.agent_id.as_deref());
        // Titled by what it does ("Run a command on this computer"); a proposal's own title names who proposes.
        let title = match (&a.proposal, &a.title) {
            (None, Some(phrase)) => approval::capitalized(zorel_model::home::inbox::action_of(phrase)),
            _ => zorel_model::home::inbox::title(a, &name),
        };
        let store = self.store.clone();
        let decide: approval::Decide = Rc::new(move |id, outcome, reason, _, cx| {
            store.update(cx, |s, cx| s.decide(id, outcome, reason, cx));
        });
        let choose = |key: &str, label: String, variant: Variant, outcome: &'static str| {
            let (id, decide) = (a.id.clone(), decide.clone());
            Button::new(SharedString::from(format!("{key}-{}", a.id)), label)
                .variant(variant)
                .size(Size::Sm)
                .on_click(move |_, window, cx| decide(id.clone(), outcome, None, window, cx))
        };
        let seen = a.clone();
        let nav = |id: &'static str, glyph: IconName, name: String, by: isize| {
            let to = step(at, by, n);
            Button::icon_only(id, glyph, name)
                .size(Size::Sm)
                .disabled(to == at)
                .on_click(cx.listener(move |this, _, _, cx| {
                    this.tray_at = to;
                    cx.notify();
                }))
        };
        let asks = div()
            .flex()
            .items_center()
            .gap(px(space::X2))
            .child(icon(IconName::CircleAlert, icon::XS).text_color(p.warning))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .truncate()
                    .type_size(TypeScale::Small)
                    .font_weight(FontWeight::MEDIUM)
                    .text_color(p.warning)
                    .child(t!("chat.tray.asks", agent = name).into_owned()),
            )
            .when(n > 1, |r| {
                r.child(
                    div()
                        .type_size(TypeScale::Small)
                        .tabular_nums()
                        .text_color(p.text_muted)
                        .child(t!("chat.tray.count", at = at + 1, total = n).into_owned()),
                )
                .child(nav(
                    "tray-prev",
                    IconName::ChevronLeft,
                    t!("chat.tray.prev").into_owned(),
                    -1,
                ))
                .child(nav(
                    "tray-next",
                    IconName::ChevronRight,
                    t!("chat.tray.next").into_owned(),
                    1,
                ))
            });
        let actions = div()
            .flex()
            .items_center()
            .gap(px(space::X2))
            .child(
                Button::new(
                    SharedString::from(format!("tray-where-{}", a.id)),
                    t!("chat.tray.seeWhere").into_owned(),
                )
                .variant(Variant::Link)
                .size(Size::Xs)
                .on_click(cx.listener(move |this, _, _, cx| this.show_request(&seen, cx))),
            )
            .child(div().flex_1())
            .when(a.always_key.is_some(), |r| {
                r.child(
                    choose(
                        "always",
                        t!("approval.allowAlways").into_owned(),
                        Variant::Ghost,
                        "always",
                    )
                    .tooltip(t!("approval.allowAlwaysHint").into_owned()),
                )
            })
            .child(choose(
                "deny",
                t!("approval.deny").into_owned(),
                Variant::Secondary,
                "denied",
            ))
            .child(choose(
                "allow",
                t!("chat.tray.approve").into_owned(),
                Variant::Primary,
                "approved",
            ));
        Some(motion::enter(
            div()
                .flex()
                .flex_col()
                .gap(px(space::X2))
                .px(px(space::X4))
                .py(px(space::X3))
                .rounded(px(tokens::RADIUS_CARD))
                .bg(p.bg_surface)
                .shadow(vec![crate::ui::layout::lit_top(p)])
                .border_1()
                .border_color(p.border_strong)
                .child(asks)
                .child(
                    div()
                        .type_size(TypeScale::Body)
                        .font_weight(FontWeight::MEDIUM)
                        .text_color(p.text)
                        .child(title),
                )
                .when(matches!(a.kind, ApprovalKind::Command), |c| {
                    c.child(approval::command_line(
                        p,
                        &a.id,
                        if a.args.is_empty() { &a.summary } else { &a.args },
                    ))
                })
                .child(actions),
            SharedString::from(format!("tray-{}", a.id)),
            motion::ENTER_MS,
            8.,
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::step;

    #[test]
    fn the_tray_stops_at_its_ends() {
        assert_eq!(step(0, -1, 3), 0);
        assert_eq!(step(0, 1, 3), 1);
        assert_eq!(step(2, 1, 3), 2);
        assert_eq!(step(0, 1, 1), 0);
    }
}
