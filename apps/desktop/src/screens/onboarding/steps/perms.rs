use super::super::*;
use super::scan::ok_badge;

impl Onboarding {
    /// Permissions: what the app asks of this computer, each with what it unlocks and its own move.
    pub(in crate::screens::onboarding) fn perms(
        &mut self,
        p: &Palette,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let view = cx.entity().downgrade();
        let name = self.agent_name();
        let mac = cfg!(target_os = "macos");
        let title = if mac {
            t!("firstRun.permTitleMac")
        } else {
            t!("firstRun.permTitleOther")
        }
        .into_owned();
        let notifications = if self.perms.notifications {
            ok_badge(t!("firstRun.permAllowed").into_owned(), p)
        } else {
            Button::new("perm-notify", t!("firstRun.permAllow").into_owned())
                .variant(Variant::Secondary)
                .size(Size::Xs)
                .on_click(cx.listener(|this, _, _, cx| this.allow_notices(cx)))
                .into_any_element()
        };
        let folder_text = match &self.perms.folder {
            Some(f) => t!("firstRun.perms.folder.hint", folder = tilde(f), name = name.clone()).into_owned(),
            None => t!("firstRun.perms.folder.none", name = name.clone()).into_owned(),
        };
        let folder = Button::new(
            "perm-folder",
            if self.perms.folder.is_some() {
                t!("firstRun.permChange")
            } else {
                t!("firstRun.permChoose")
            }
            .into_owned(),
        )
        .variant(Variant::Ghost)
        .size(Size::Xs)
        .on_click(cx.listener(|this, _, window, cx| this.pick_folder(window, cx)))
        .into_any_element();
        let accessibility = Button::new("perm-accessibility", t!("firstRun.permOpenSettings").into_owned())
            .variant(Variant::Secondary)
            .size(Size::Xs)
            .on_click(|_, _, cx| cx.open_url(ACCESSIBILITY_PAGE))
            .into_any_element();
        let login_key = if mac { "loginMac" } else { "loginOther" };
        let login = crate::ui::switch::bare(
            "perm-login",
            t!(format!("firstRun.perms.{login_key}.title")).into_owned(),
            self.perms.login,
            Rc::new(move |on, _, cx| {
                let _ = view.update(cx, |this, cx| {
                    this.perms.login = on;
                    cx.notify();
                });
            }),
            window,
            cx,
        );
        let mut rows = vec![
            perm_row(
                p,
                p.danger,
                IconName::Bell,
                t!("firstRun.perms.notifications.title").into_owned(),
                false,
                t!("firstRun.perms.notifications.hint").into_owned(),
                notifications,
            ),
            perm_row(
                p,
                p.accent,
                IconName::FolderOpen,
                t!("firstRun.perms.folder.title").into_owned(),
                false,
                folder_text,
                folder,
            ),
        ];
        if mac {
            rows.push(perm_row(
                p,
                p.agent_1,
                IconName::Eye,
                t!("firstRun.perms.accessibility.title").into_owned(),
                true,
                t!("firstRun.perms.accessibility.hint").into_owned(),
                accessibility,
            ));
        }
        rows.push(perm_row(
            p,
            p.success,
            IconName::Zap,
            t!(format!("firstRun.perms.{login_key}.title")).into_owned(),
            false,
            t!(format!("firstRun.perms.{login_key}.hint")).into_owned(),
            login,
        ));
        let card = card_rows(rows, p);
        div()
            .size_full()
            .relative()
            .child(at(
                tokens::ONB_HERO_TOP,
                tokens::ONB_COLUMN_W,
                hero(self.desktop_mock(p)),
            ))
            .child(self.head(title, t!("firstRun.permLede").into_owned(), p))
            .child(at(
                tokens::ONB_BODY_TOP,
                tokens::ONB_COLUMN_W,
                self.cascade(card, "perms-card", 3),
            ))
            .into_any_element()
    }

    /// A small desktop with the notice an agent's request makes: the picture over the permissions.
    pub(in crate::screens::onboarding) fn desktop_mock(&self, p: &Palette) -> Div {
        let name = self.agent_name();
        let who = if name.is_empty() {
            t!("firstRun.defaultName").into_owned()
        } else {
            name
        };
        let chip = |label: String, primary: bool| {
            div()
                .px(px(space::X2))
                .py(px(space::X0_5))
                .rounded_full()
                .type_size(TypeScale::Label)
                .font_weight(FontWeight::SEMIBOLD)
                .bg(if primary { p.accent } else { p.bg_control })
                .text_color(if primary { p.on_accent } else { p.text })
                .child(label)
        };
        div()
            .relative()
            .w(px(tokens::ONB_MOCK_W))
            .h(px(tokens::ONB_MOCK_H))
            .rounded(px(tokens::RADIUS_MENU + 2.))
            .border_1()
            .border_color(p.border_strong)
            .overflow_hidden()
            .bg(p.bg_canvas)
            .child(
                div()
                    .absolute()
                    .top_0()
                    .left_0()
                    .right_0()
                    .h(px(18.))
                    .px(px(space::X2_5))
                    .flex()
                    .items_center()
                    .justify_between()
                    .bg(motion::fade(p.bg_frame, 0.35))
                    .type_size(TypeScale::Label)
                    .text_color(p.text_secondary)
                    .child(
                        div()
                            .font_weight(FontWeight::BOLD)
                            .child(t!("firstRun.brand").into_owned()),
                    )
                    .child("14:32"),
            )
            .child(
                div()
                    .absolute()
                    .right(px(space::X2_5))
                    .top(px(26.))
                    .w(px(236.))
                    .rounded(px(tokens::RADIUS_MENU - 2.))
                    .bg(p.bg_raised)
                    .shadow_lg()
                    .flex()
                    .gap(px(space::X2))
                    .p(px(space::X2_5))
                    .child(
                        div()
                            .flex_none()
                            .size(px(26.))
                            .rounded(px(7.))
                            .bg(p.text)
                            .flex()
                            .items_center()
                            .justify_center()
                            .child(svg().path(assets::LOGO).size(px(14.)).text_color(p.bg_frame)),
                    )
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .child(
                                div()
                                    .type_size(TypeScale::Label)
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .child(t!("firstRun.permMockTitle", name = who).into_owned()),
                            )
                            .child(
                                div()
                                    .type_size(TypeScale::Label)
                                    .text_color(p.text_muted)
                                    .child(t!("firstRun.permMockBody").into_owned()),
                            )
                            .child(
                                div()
                                    .flex()
                                    .gap(px(space::X1))
                                    .mt(px(space::X1_5))
                                    .child(chip(t!("firstRun.permMockDeny").into_owned(), false))
                                    .child(chip(t!("firstRun.permMockApprove").into_owned(), true)),
                            ),
                    ),
            )
    }

    /// "Allow" on notifications: the first notice goes out (the system asks the person now, where it asks at all).
    pub(in crate::screens::onboarding) fn allow_notices(&mut self, cx: &mut Context<Self>) {
        self.perms.notifications = true;
        #[cfg(not(test))]
        {
            let (tx, _) = tokio::sync::mpsc::unbounded_channel();
            crate::shell::notify::show(
                t!("firstRun.permNotifyTitle").into_owned(),
                t!("firstRun.permNotifyBody").into_owned(),
                String::new(),
                tx,
            );
        }
        cx.notify();
    }

    /// "Change": the system's folder picker; the folder chosen is where the first agent's project is made.
    pub(in crate::screens::onboarding) fn pick_folder(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let picked = cx.prompt_for_paths(PathPromptOptions {
            files: false,
            directories: true,
            multiple: false,
            prompt: None,
        });
        cx.spawn_in(window, async move |this, cx| {
            let Ok(Ok(Some(paths))) = picked.await else { return };
            let Some(dir) = paths.first() else { return };
            let dir = dir.to_string_lossy().to_string();
            let _ = this.update(cx, |this, cx| {
                this.perms.folder = Some(dir);
                cx.notify();
            });
        })
        .detach();
    }
}

/// Where macOS keeps Accessibility's switch for apps.
pub(in crate::screens::onboarding) const ACCESSIBILITY_PAGE: &str =
    "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility";

/// "/Users/me/Projetos" → "~/Projetos".
pub(in crate::screens::onboarding) fn tilde(path: &str) -> String {
    match dirs::home_dir().and_then(|h| h.to_str().map(str::to_string)) {
        Some(home) => match path.strip_prefix(&home) {
            Some("") => "~".into(),
            Some(rest) if rest.starts_with('/') => format!("~{rest}"),
            _ => path.to_string(),
        },
        None => path.to_string(),
    }
}

/// A coloured tile with a white glyph (a permission).
pub(in crate::screens::onboarding) fn perm_tile(p: &Palette, color: Rgba, glyph: IconName) -> AnyElement {
    div()
        .flex_none()
        .size(px(tokens::ONB_TILE))
        .rounded(px(tokens::ONB_TILE_RADIUS))
        .bg(color)
        .flex()
        .items_center()
        .justify_center()
        .child(icon(glyph, 17.).text_color(p.on_accent))
        .into_any_element()
}

pub(in crate::screens::onboarding) fn perm_row(
    p: &Palette,
    color: Rgba,
    glyph: IconName,
    title: String,
    optional: bool,
    hint: String,
    control: AnyElement,
) -> AnyElement {
    row(
        p,
        perm_tile(p, color, glyph),
        title,
        optional,
        hint,
        control,
        tokens::ONB_ROW_H,
    )
}
