use super::super::*;

impl Onboarding {
    /// First agent: the agent the words make assembles in the hero (its face, name, role), with what it will do under the
    /// field, as the words are typed.
    pub(in crate::screens::onboarding) fn ask(&mut self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let wish = self.wish.clone().expect("made on the first draw");
        let typed = wish.read(cx).value().to_string();
        let pills = SUGGESTIONS.into_iter().take(3).map(|key| {
            let label = t!(format!("firstRun.suggestions.{key}")).into_owned();
            let on = typed == label;
            let text = label.clone();
            chip(SharedString::from(format!("ask-pill-{key}")), label, on, p).on_click(cx.listener(
                move |this, _, window, cx| {
                    if let Some(input) = this.wish.clone() {
                        input.update(cx, |i, cx| i.set_value(text.clone(), window, cx));
                    }
                    this.wish_changed(cx);
                },
            ))
        });
        let who = div()
            .flex()
            .flex_col()
            .items_center()
            .gap(px(space::X2_5))
            .child(self.slot(Step::Ask, face_ask()))
            .when_some(self.template, |d, t| {
                d.child(
                    div()
                        .text_center()
                        .child(div().type_step(TypeScale::Title).child(t.name))
                        .child(
                            div()
                                .type_size(TypeScale::Small)
                                .text_color(p.text_muted)
                                .child(t.role()),
                        ),
                )
            });
        let body = div()
            .child(self.cascade(big_field(Input::new(&wish).appearance(false), false, p), "ask-field", 2))
            .child(
                self.cascade(
                    div()
                        .mt(px(space::X3))
                        .flex()
                        .flex_wrap()
                        .gap(px(space::X2))
                        .children(pills),
                    "ask-pills",
                    3,
                ),
            )
            .child(self.cascade(self.does(p), "ask-does", 4));
        div()
            .size_full()
            .relative()
            .child(at(tokens::ONB_HERO_TOP, tokens::ONB_COLUMN_W, hero(who)))
            .child(self.head(
                t!("firstRun.askTitleAnon").into_owned(),
                t!("firstRun.askLede").into_owned(),
                p,
            ))
            .child(at(tokens::ONB_BODY_TOP, tokens::ONB_COLUMN_W, body))
            .into_any_element()
    }

    /// What the agent the words make will do: three lines in a card; a new agent's lines swap in (the old fade out).
    pub(in crate::screens::onboarding) fn does(&self, p: &Palette) -> Div {
        let frame = div()
            .mt(px(space::X4 + space::X0_5))
            .w_full()
            .rounded(px(tokens::RADIUS_CARD))
            .border_1()
            .border_color(p.border)
            .bg(p.bg_surface)
            .px(px(space::X4 + space::X0_5))
            .py(px(space::X3_5));
        let Some(t) = self.template else {
            return frame
                .type_size(TypeScale::Body)
                .text_color(p.text_muted)
                .child(t!("firstRun.askEmpty").into_owned());
        };
        let swap = self.swaps;
        let body = |t: Template| {
            let lines = t.does().into_iter().enumerate().map(move |(i, line)| {
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2_5))
                    .type_size(TypeScale::Body)
                    .text_color(p.text_secondary)
                    .child(icon(IconName::Check, 14.).text_color(p.success))
                    .child(line)
                    .with_animation(
                        SharedString::from(format!("onb-card-line-{swap}-{i}")),
                        Animation::new(motion::ms(motion::RISE_MS + 150 + CASCADE_MS * i as u64)),
                        move |el, k| fade_after(el, k, 150 + CASCADE_MS * i as u64),
                    )
            });
            div()
                .flex()
                .flex_col()
                .gap(px(space::X1_5))
                .child(
                    div()
                        .type_size(TypeScale::Small)
                        .font_weight(FontWeight::MEDIUM)
                        .text_color(p.text_muted)
                        .mb(px(space::X1))
                        .child(t!("firstRun.askDoes", name = t.name).into_owned()),
                )
                .children(lines)
        };
        let content = match self.was {
            Some(old) => motion::slide_out(
                body(old),
                SharedString::from(format!("onb-card-out-{swap}")),
                motion::SWAP_OUT_MS,
                px(-space::X2_5),
            ),
            None => body(t).into_any_element(),
        };
        frame.child(content)
    }
}
