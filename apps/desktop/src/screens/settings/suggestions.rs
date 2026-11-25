// Settings › Suggestions (spec 030, T061): one switch that makes the engine look at the person's own connector accounts
// each weekday morning and leave ideas in Tasks › Today. Turning it on creates or resumes the person's routine, off
// pauses it (the engine does both: GET/PUT /api/suggestions/setting). The privacy group says whose accounts are read
// and sends the person to Connectors.
use super::*;

impl Settings {
    pub(super) fn load_suggestions(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Value>("/api/suggestions/setting").await }).await;
            if let Ok(Ok(v)) = got {
                let _ = this.update(cx, |this, cx| {
                    // null: never answered, which reads as off.
                    this.suggestions = Some(v["enabled"].as_bool().unwrap_or(false));
                    cx.notify();
                });
            }
        })
        .detach();
    }

    /// The switch shows the choice at once; the engine's answer puts it right if the write failed.
    fn set_suggestions(&mut self, enabled: bool, cx: &mut Context<Self>) {
        self.suggestions = Some(enabled);
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let sent = runtime::spawn(async move {
                http.put::<_, Value>("/api/suggestions/setting", &json!({ "enabled": enabled }))
                    .await
            })
            .await;
            let _ = this.update(cx, |this, cx| {
                match sent {
                    Ok(Ok(v)) => this.suggestions = Some(v["enabled"].as_bool().unwrap_or(false)),
                    _ => this.load_suggestions(cx),
                }
                cx.notify();
            });
        })
        .detach();
        cx.notify();
    }

    pub(super) fn suggestions_view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        // Off until the engine answers (it says null for "never answered", which is off too).
        let on = self.suggestions.unwrap_or(false);
        let view = cx.entity().downgrade();
        let switch = bare(
            "settings-suggestions",
            t!("suggest.settings.toggle").into_owned(),
            on,
            Rc::new(move |next, _, cx| {
                let _ = view.update(cx, |this, cx| this.set_suggestions(next, cx));
            }),
            window,
            cx,
        );
        let connectors = Button::new(
            "settings-suggestions-connectors",
            t!("suggest.settings.connectors").into_owned(),
        )
        .variant(Variant::Secondary)
        .size(Size::Sm)
        .on_click(cx.listener(|this, _, _, cx| this.open(Section::Connectors, None, None, cx)))
        .into_any_element();
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .child(group(
                t!("suggest.title").into_owned(),
                vec![
                    row(
                        t!("suggest.settings.toggle").into_owned(),
                        t!("suggest.settings.toggleHint").into_owned(),
                        switch,
                        p,
                    ),
                    row(
                        t!("suggest.settings.when").into_owned(),
                        t!("suggest.settings.whenHint").into_owned(),
                        div().into_any_element(),
                        p,
                    ),
                ],
                p,
            ))
            .child(group(
                t!("suggest.settings.privacy").into_owned(),
                vec![row(
                    t!("suggest.settings.privacyTitle").into_owned(),
                    t!("suggest.settings.privacyHint").into_owned(),
                    connectors,
                    p,
                )],
                p,
            ))
            .into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use gpui_kit::TestAppContext;

    use super::super::harness;

    /// With the setting loaded, the page draws the switch.
    #[gpui_kit::test]
    async fn the_page_draws_the_switch_once_the_setting_is_known(cx: &mut TestAppContext) {
        let open = harness::open_part(cx, |s, window, cx| s.suggestions_view(window, cx));
        open.edit(cx, |s, _| s.suggestions = Some(true));
        open.draw(cx);
        assert_ne!(open.disabled(cx, "settings-suggestions"), Some(true));
    }
}
