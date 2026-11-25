use super::super::*;
use super::perms::perm_row;

impl Onboarding {
    /// The suggestions step: what the person chose is kept and the first run finishes (the setting is sent with it).
    pub(in crate::screens::onboarding) fn answer_suggestions(&mut self, enabled: bool, cx: &mut Context<Self>) {
        if self.busy || self.leaving.is_some() {
            return;
        }
        self.suggest = Some(enabled);
        self.finish(cx);
    }

    /// Suggestions (spec 030): a small "Tasks > Today" over the card that says what it reads, when and who sees it.
    pub(in crate::screens::onboarding) fn suggest(&mut self, p: &Palette) -> AnyElement {
        let mock_row = |glyph: IconName, text: String, primary: bool, action: String| {
            div()
                .flex()
                .items_center()
                .gap(px(space::X2))
                .px(px(space::X3))
                .py(px(space::X1_5))
                .child(icon(glyph, crate::ui::icon::XS).text_color(p.text_muted))
                .child(div().flex_1().min_w_0().truncate().child(text))
                .child(
                    div()
                        .px(px(space::X2))
                        .rounded_full()
                        .type_size(TypeScale::Label)
                        .font_weight(FontWeight::SEMIBOLD)
                        .bg(if primary { p.accent } else { p.bg_control })
                        .text_color(if primary { p.on_accent } else { p.text })
                        .child(action),
                )
        };
        let mock = div()
            .w(px(tokens::ONB_MOCK_W))
            .rounded(px(tokens::RADIUS_MENU + 2.))
            .border_1()
            .border_color(p.border_strong)
            .bg(p.bg_surface)
            .type_size(TypeScale::Small)
            .child(
                div()
                    .flex()
                    .justify_between()
                    .px(px(space::X3))
                    .py(px(space::X1_5))
                    .type_size(TypeScale::Label)
                    .text_color(p.text_muted)
                    .border_b_1()
                    .border_color(p.border)
                    .child(
                        div()
                            .font_weight(FontWeight::SEMIBOLD)
                            .child(t!("suggest.mock.head").into_owned()),
                    )
                    .child(t!("suggest.mock.meta").into_owned()),
            )
            .child(mock_row(
                IconName::Mail,
                t!("suggest.mock.a").into_owned(),
                true,
                t!("suggest.mock.start").into_owned(),
            ))
            .child(mock_row(
                IconName::Calendar,
                t!("suggest.mock.b").into_owned(),
                false,
                t!("suggest.mock.hide").into_owned(),
            ))
            .child(mock_row(
                IconName::CircleCheck,
                t!("suggest.mock.c").into_owned(),
                false,
                t!("suggest.mock.hide").into_owned(),
            ));
        let rows = [
            (IconName::Plug, "reads"),
            (IconName::Clock, "when"),
            (IconName::Shield, "only"),
        ]
        .map(|(glyph, key)| {
            perm_row(
                p,
                p.bg_control,
                glyph,
                t!(format!("suggest.{key}.title")).into_owned(),
                false,
                t!(format!("suggest.{key}.hint")).into_owned(),
                div().into_any_element(),
            )
        });
        let card = card_rows(rows.into(), p);
        div()
            .size_full()
            .relative()
            .child(at(tokens::ONB_HERO_TOP, tokens::ONB_COLUMN_W, hero(mock)))
            .child(self.head(t!("suggest.title").into_owned(), t!("suggest.lede").into_owned(), p))
            .child(at(
                tokens::ONB_BODY_TOP,
                tokens::ONB_COLUMN_W,
                self.cascade(card, "suggest-card", 3),
            ))
            .into_any_element()
    }
}
