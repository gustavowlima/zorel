use super::super::*;

impl Onboarding {
    /// Hello: the mark draws itself; who are you; or an invite to a team.
    pub(in crate::screens::onboarding) fn hello(&mut self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let person = self.person.clone().expect("made on the first draw");
        let invite = self.invite.clone().expect("made on the first draw");
        let mark = div().flex_none().size(px(tokens::ONB_MARK)).child(self.mark.clone());
        let body = div()
            .flex()
            .flex_col()
            .items_center()
            .gap(px(space::X3))
            .child(self.cascade(
                big_field(Input::new(&person).appearance(false), true, p),
                "hello-field",
                3,
            ))
            .child(
                self.cascade(
                    div().child(
                        Button::new("hello-invite", t!("firstRun.haveInvite").into_owned())
                            .variant(Variant::Ghost)
                            .size(Size::Xs)
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.invite_open = !this.invite_open;
                                cx.notify();
                            })),
                    ),
                    "hello-invite",
                    4,
                ),
            )
            .when(self.invite_open, |d| {
                d.child(motion::enter(
                    div()
                        .w_full()
                        .child(crate::ui::field::frame(Input::new(&invite).appearance(false), p)),
                    "hello-invite-field",
                    motion::ENTER_MS,
                    RISE,
                ))
            });
        div()
            .size_full()
            .relative()
            .child(at(tokens::ONB_HERO_TOP, tokens::ONB_COLUMN_W, hero(mark)))
            .child(self.head(
                t!("firstRun.helloTitle").into_owned(),
                t!("firstRun.helloLede").into_owned(),
                p,
            ))
            .child(at(tokens::ONB_BODY_TOP, tokens::ONB_COLUMN_W, body))
            .into_any_element()
    }
}
