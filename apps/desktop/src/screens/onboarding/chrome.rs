//! What stays over every step: the travelling face, the step pill and the footer.

use super::*;

impl Onboarding {
    /// The travelling face: eases toward the step's slot (on Place, its point on the orbit, where it lands and the
    /// Orbit carries it on). Born with a pop on Ask; its hue eases when the agent changes.
    pub(super) fn traveller(&mut self, p: &Palette, window: &mut Window, cx: &mut Context<Self>) -> Option<AnyElement> {
        let t = self.template?;
        let still = cx.reduce_motion();
        let now = cx.background_executor().now();
        let root = self.traveller.root.get();
        let target = match self.step {
            _ if self.leaving.is_some() || self.settling.is_some() => None,
            Step::Ask | Step::Trust => {
                let side = if self.step == Step::Ask {
                    face_ask()
                } else {
                    face_trust()
                };
                self.traveller.anchors.borrow().get(&self.step).map(|b| {
                    let c = b.center();
                    (c.x, c.y, side)
                })
            }
            _ => {
                self.traveller.at = None;
                return None;
            }
        };
        let hue = crate::ui::face::hue(p, t.tone);
        let tr = &mut self.traveller;
        match (tr.at, target) {
            (None, None) => {
                window.request_animation_frame();
                return None;
            }
            (None, Some(to)) => {
                tr.at = Some(to);
                tr.born = (self.step == Step::Ask && !still).then_some(now);
            }
            (Some(at), Some(to)) => {
                let dt = tr
                    .last
                    .map_or(0., |l| now.saturating_duration_since(l).as_secs_f32().min(0.1));
                // A critically damped follow: about a third of the gap closes per `TRAVEL_MS / 3`.
                let k = if still {
                    1.
                } else {
                    1. - (-dt / (motion::ms(motion::TRAVEL_MS).as_secs_f32() / 3.)).exp()
                };
                tr.at = Some((
                    at.0 + (to.0 - at.0) * k,
                    at.1 + (to.1 - at.1) * k,
                    at.2 + (to.2 - at.2) * k,
                ));
            }
            (Some(_), None) => {}
        }
        tr.last = Some(now);
        let (x, y, side) = tr.at?;
        let gap = target.map_or(0., |to| {
            f32::from((to.0 - x).abs() + (to.1 - y).abs() + (to.2 - side).abs())
        });
        let pop = tr.born.map_or(1., |b| {
            let s = now.saturating_duration_since(b).as_secs_f32() / motion::ms(motion::RISE_MS).as_secs_f32();
            crate::ui::mark::pop(s.min(1.)).max(0.)
        });
        if gap > 0.5 || target.is_none() || pop < 1. {
            window.request_animation_frame();
        }
        let side = side * pop;
        let origin = root.map_or(Point::default(), |r| r.origin);
        let color = motion::color_over(&ElementId::from("onb-face"), "hue", hue, motion::TRAVEL_MS, window, cx);
        Some(
            div()
                .absolute()
                .left(x - origin.x - side / 2.)
                .top(y - origin.y - side / 2.)
                .child(
                    AgentFace::new("onb-face", t.tone)
                        .size(f32::from(side))
                        .solid(color, p.bg_canvas),
                )
                .into_any_element(),
        )
    }

    /// The anchor the travelling face aims for on `step`: an empty slot of `side` px, measured as laid out.
    pub(super) fn slot(&self, step: Step, side: Pixels) -> Div {
        let anchors = self.traveller.anchors.clone();
        div().flex_none().size(side).child(
            canvas(
                move |b, _, _| {
                    anchors.borrow_mut().insert(step, b);
                },
                |_, _, _, _| {},
            )
            .size_full(),
        )
    }

    /// The step pill at the top: where you are, by name and by a capsule per step (the current one long).
    pub(super) fn island(&self, p: &Palette, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let at = self.step.index();
        let key = match self.step {
            Step::Hello => "welcome",
            Step::Scan => "ais",
            Step::Ask => "agent",
            Step::Trust => "trust",
            Step::Perms => "permissions",
            Step::Suggest => "suggestions",
        };
        let pill = island(
            t!(format!("firstRun.stage.{key}")).into_owned(),
            at,
            false,
            p,
            window,
            cx,
        );
        // On the way into Home, the pill goes with the stage.
        match &self.settling {
            Some(_) => pill
                .with_animation(
                    "onb-band-out",
                    Animation::new(motion::ms(motion::STEP_OUT_MS)),
                    |el, k| el.opacity(1. - k),
                )
                .into_any_element(),
            None => pill.into_any_element(),
        }
    }

    /// The footer under the column: Back on the left (from the second step), then what the step offers, then Continue.
    pub(super) fn footer(&self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let at = self.step.index();
        let back = (at > 0).then(|| {
            Button::new("onboarding-back", t!("firstRun.back").into_owned())
                .variant(Variant::Ghost)
                .size(Size::Sm)
                .disabled(self.busy)
                .on_click(cx.listener(|this, _, _, cx| this.back(cx)))
                .into_any_element()
        });
        let hint = self.step.enter_hint().then(|| enter_hint(p));
        let secondary = self.step.secondary().map(|(id, label, to)| {
            Button::new(id, t!(label).into_owned())
                .variant(Variant::Ghost)
                .size(Size::Sm)
                .disabled(self.busy)
                .on_click(cx.listener(move |this, _, _, cx| this.run(to, cx)))
                .into_any_element()
        });
        let (label, to) = self.step.primary();
        let go = Button::new("onboarding-continue", t!(label).into_owned())
            .variant(Variant::Primary)
            .size(Size::Sm)
            .disabled(self.busy || !self.can_advance(cx))
            .on_click(cx.listener(move |this, _, _, cx| this.run(to, cx)))
            .into_any_element();
        footer(back, [hint, secondary, Some(go)], p, self.settling.is_some())
    }
}

/// The agent's face over Ask's field and over Trust's question (the largest face).
pub(super) fn face_ask() -> Pixels {
    px(crate::ui::face::FACE_XL)
}

pub(super) fn face_trust() -> Pixels {
    px(crate::ui::face::FACE_XL)
}

/// "ou aperte ↵", beside Continue where Enter is the step's move.
pub(super) fn enter_hint(p: &Palette) -> AnyElement {
    div()
        .flex()
        .items_center()
        .gap(px(space::X1))
        .mr(px(space::X1_5))
        .type_size(TypeScale::Label)
        .text_color(p.text_dim)
        .child(t!("firstRun.orPress").into_owned())
        .child(
            div()
                .px(px(space::X1_5))
                .rounded(px(tokens::RADIUS_TAG))
                .bg(p.bg_hover)
                .text_color(p.text_secondary)
                .child("\u{21b5}"),
        )
        .into_any_element()
}

/// The footer bar: a hairline over Back (left) and the step's moves (right), `ONB_FOOT_BOTTOM` px above the bottom.
pub(super) fn footer(
    back: Option<AnyElement>,
    right: impl IntoIterator<Item = Option<AnyElement>>,
    p: &Palette,
    fading: bool,
) -> AnyElement {
    let bar = div()
        .absolute()
        .bottom(px(tokens::ONB_FOOT_BOTTOM))
        .left_0()
        .right_0()
        .flex()
        .justify_center()
        .child(
            div()
                .w(px(tokens::ONB_COLUMN_W))
                .flex()
                .items_center()
                .gap(px(space::X2))
                .pt(px(space::X4))
                .border_t_1()
                .border_color(p.border)
                .children(back)
                .child(div().flex_1())
                .children(right.into_iter().flatten()),
        );
    if fading {
        bar.with_animation(
            "onb-foot-out",
            Animation::new(motion::ms(motion::STEP_OUT_MS)),
            |el, k| el.opacity(1. - k),
        )
        .into_any_element()
    } else {
        bar.into_any_element()
    }
}

/// The step pill: `title` and one capsule per step, the current one long and white, the done ones bright, the next dim.
pub(super) fn island(title: String, at: usize, ready: bool, p: &Palette, window: &mut Window, cx: &mut App) -> Div {
    let dots = (0..STEPS.len() + 1).map(|i| {
        let id = ElementId::from(SharedString::from(format!("onb-pill-{i}")));
        let width = gpui_kit::base::spring(
            SharedString::from(format!("onb-pill-w-{i}")),
            if i == at {
                px(space::X5 + space::X0_5)
            } else {
                px(space::X1_5)
            },
            motion::settle(motion::SLIDE_MS),
            window,
            cx,
        );
        let tone = match i.cmp(&at) {
            std::cmp::Ordering::Less => p.text_muted,
            std::cmp::Ordering::Equal => p.text,
            std::cmp::Ordering::Greater => p.border_strong,
        };
        let color = motion::color(&id, "bg", tone, window, cx);
        div().id(id).h(px(space::X1_5)).w(width).rounded_full().bg(color)
    });
    div()
        .absolute()
        .top(px(tokens::ONB_ISLAND_TOP))
        .left_0()
        .right_0()
        .flex()
        .justify_center()
        .child(
            div()
                .id("onb-progress")
                .role(Role::ProgressIndicator)
                .aria_label(SharedString::from(
                    t!("firstRun.progress", n = at + 1, total = STEPS.len() + 1).into_owned(),
                ))
                .w(px(tokens::ONB_ISLAND_W))
                .h(px(tokens::ONB_ISLAND_H))
                .flex()
                .items_center()
                .justify_between()
                .pl(px(space::X4))
                .pr(px(space::X3_5))
                .rounded_full()
                .bg(p.bg_frame)
                .border_1()
                .border_color(p.border)
                .shadow(vec![BoxShadow {
                    color: gpui_kit::black().opacity(0.6),
                    offset: point(px(0.), px(10.)),
                    blur_radius: px(30.),
                    spread_radius: px(0.),
                    inset: false,
                }])
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X1_5))
                        .type_size(TypeScale::Small)
                        .font_weight(FontWeight::SEMIBOLD)
                        .text_color(if ready { p.success } else { p.text })
                        .when(ready, |d| d.child(icon(IconName::Check, 13.).text_color(p.success)))
                        .child(title),
                )
                .child(div().flex().items_center().gap(px(space::X1_5)).children(dots)),
        )
}
