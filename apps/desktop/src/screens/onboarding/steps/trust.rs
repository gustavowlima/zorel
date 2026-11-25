use super::super::*;

impl Onboarding {
    /// Trust: how much the agent may do without asking, as three answers to choose from.
    pub(in crate::screens::onboarding) fn trust(&mut self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let options = Trust::ALL.map(|level| {
            let key = level.key();
            let mut label = t!(format!("firstRun.trustPick.{key}.title")).into_owned();
            if level == Trust::default() {
                label = format!("{label} \u{b7} {}", t!("firstRun.trustRecommended"));
            }
            trust_option(
                SharedString::from(format!("trust-option-{key}")),
                label,
                t!(format!("firstRun.trustPick.{key}.hint")).into_owned(),
                level == self.level,
                p,
            )
            .on_click(cx.listener(move |this, _, _, cx| {
                this.level = level;
                cx.notify();
            }))
        });
        let [a, b, c] = options;
        let who = div()
            .relative()
            .flex_none()
            .size(px(tokens::ONB_TRUST_HERO))
            .flex()
            .items_center()
            .justify_center()
            .child(self.slot(Step::Trust, face_trust()));
        let body = div()
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X2))
                    .child(self.cascade(a, "trust-a", 3))
                    .child(self.cascade(b, "trust-b", 4))
                    .child(self.cascade(c, "trust-c", 5)),
            )
            .child(
                self.cascade(
                    div()
                        .mt(px(space::X3_5))
                        .flex()
                        .justify_center()
                        .items_center()
                        .gap(px(space::X2))
                        .type_size(TypeScale::Small)
                        .text_color(p.text_muted)
                        .child(icon(IconName::Shield, 14.).text_color(p.text_muted))
                        .child(t!("firstRun.trustNote").into_owned()),
                    "trust-note",
                    6,
                ),
            );
        div()
            .size_full()
            .relative()
            .child(at(tokens::ONB_HERO_TOP, tokens::ONB_COLUMN_W, hero(who)))
            .child(self.head(
                t!("firstRun.trustTitle", name = self.agent_name()).into_owned(),
                t!("firstRun.trustLede").into_owned(),
                p,
            ))
            .child(at(tokens::ONB_BODY_TOP, tokens::ONB_COLUMN_W, body))
            .into_any_element()
    }

    /// The shield on the trust step's face, over the travelling face (which is drawn above the steps).
    pub(in crate::screens::onboarding) fn trust_badge(&self, p: &Palette) -> Option<AnyElement> {
        if self.step != Step::Trust || self.leaving.is_some() || self.settling.is_some() {
            return None;
        }
        let at = self.traveller.at?;
        let origin = self.traveller.root.get()?.origin;
        let half = px(tokens::ONB_BADGE / 2.);
        let reach = px(tokens::ONB_BADGE_REACH);
        Some(
            div()
                .absolute()
                .left(at.0 - origin.x + reach - half)
                .top(at.1 - origin.y + reach - half)
                .size(px(tokens::ONB_BADGE))
                .rounded_full()
                .bg(p.accent)
                .border_2()
                .border_color(p.bg_frame)
                .flex()
                .items_center()
                .justify_center()
                .child(icon(IconName::Shield, 13.).text_color(p.on_accent))
                .into_any_element(),
        )
    }
}

/// One answer of the trust question: a radio mark, the answer and what it means; the chosen one has the soft blue wash
/// and the blue edge.
pub(in crate::screens::onboarding) fn trust_option(
    id: SharedString,
    label: String,
    hint: String,
    chosen: bool,
    p: &Palette,
) -> Stateful<Div> {
    let mark = div()
        .flex_none()
        .mt(px(space::X0_5))
        .size(px(tokens::ONB_RADIO))
        .rounded_full()
        .border_2()
        .border_color(if chosen { p.accent } else { p.text_muted })
        .when(chosen, |d| d.bg(p.accent))
        .flex()
        .items_center()
        .justify_center()
        .when(chosen, |d| {
            d.child(
                div()
                    .size(px(space::X1 + space::X0_5 + space::X0_5 / 2.))
                    .rounded_full()
                    .bg(p.on_accent),
            )
        });
    div()
        .id(id)
        .flex()
        .items_start()
        .gap(px(space::X3))
        .px(px(space::X3_5))
        .py(px(space::X2))
        .rounded(px(tokens::ONB_OPTION_RADIUS))
        .border_1()
        .border_color(if chosen {
            p.accent
        } else {
            gpui_kit::transparent_black().into()
        })
        .bg(if chosen { p.accent_soft } else { p.bg_hover })
        .cursor_pointer()
        .hover(|d| d.bg(if chosen { p.accent_soft } else { p.select }))
        .child(mark)
        .child(
            div()
                .flex_1()
                .min_w_0()
                .child(
                    div()
                        .type_size(TypeScale::Body)
                        .font_weight(FontWeight::MEDIUM)
                        .child(label),
                )
                .child(div().type_size(TypeScale::Small).text_color(p.text_muted).child(hint)),
        )
}
