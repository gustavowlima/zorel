// The action colour (Settings › Appearance; the web app's src/features/settings.tsx AccentRow, parity 6.3): one tap on a
// colour (the default blue first), or a colour typed as #rrggbb. A colour white text can't be read on, or one that isn't
// a colour, is refused with the reason and nothing changes. A choice applies at once to every accent token
// (theme::set_accent) and is kept in this computer's preferences.
use gpui_kit::{
    component::input::{Input, InputEvent, InputState},
    *,
};
use rust_i18n::t;
use zorel_model::prefs::AccentRefusal;

use super::Settings;
use crate::{
    state::prefs::Prefs,
    theme::{
        self, accent,
        tokens::{DARK, Palette},
    },
    ui::{
        button::{Button, Size},
        field, layout, space,
    },
};

/// The row's state: the field (made when Appearance first shows, its changes watched) and why the last entry was refused.
#[derive(Default)]
pub(super) struct AccentRow {
    field: Option<Entity<InputState>>,
    refusal: Option<AccentRefusal>,
    _changes: Option<Subscription>,
}

/// The colour the field and the swatches show: the one in use, or the default blue's hex.
fn shown(cx: &App) -> String {
    let chosen = &Prefs::get(cx).accent;
    if chosen.is_empty() {
        accent::hex(DARK.accent)
    } else {
        chosen.clone()
    }
}

/// One swatch: a round colour, ringed in the text colour when it is the one in use (the ring reads on any colour).
/// `None` is the default blue (a blank colour).
fn swatch(hex: Option<&str>, chosen: bool, p: &Palette, cx: &mut Context<Settings>) -> AnyElement {
    let (fill, name, id) = match hex {
        None => (
            DARK.accent,
            t!("appearance.accentReset").into_owned(),
            "accent-swatch-default".to_string(),
        ),
        Some(hex) => (
            accent::colour(hex).unwrap_or(DARK.accent),
            format!("{} {hex}", t!("appearance.accent")),
            format!("accent-swatch-{hex}"),
        ),
    };
    let value = hex.unwrap_or_default().to_string();
    let view = cx.entity().downgrade();
    // The round swatch inside its button.
    let mark = div()
        .size(px(space::X4))
        .rounded_full()
        .bg(fill)
        .border(px(layout::HAIRLINE * 2.))
        .border_color(if chosen { p.text } else { fill });
    Button::mark(SharedString::from(id), mark, name)
        .size(Size::Sm)
        .on_click(move |_, window, cx| {
            let _ = view.update(cx, |this, cx| this.submit_accent(&value, window, cx));
        })
        .into_any_element()
}

impl Settings {
    /// Settings › Appearance's first row: the swatches, the typed colour, and the reason an entry was refused (if one was).
    pub(super) fn accent_row(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let field = self.accent_field(window, cx);
        let chosen = Prefs::get(cx).accent.clone();
        let refusal = self.accent.refusal;
        let hint = match refusal {
            Some(AccentRefusal::Contrast) => t!("appearance.accentContrast").into_owned(),
            Some(AccentRefusal::Format) => t!("appearance.accentFormat").into_owned(),
            None => t!("appearance.accentHint").into_owned(),
        };
        let mut swatches = vec![swatch(None, chosen.is_empty(), p, cx)];
        for hex in accent::PRESETS {
            swatches.push(swatch(Some(hex), chosen == hex, p, cx));
        }
        // The field: about two swatches and a half, one line.
        let control = div()
            .flex()
            .items_center()
            .gap(px(space::X1_5))
            .children(swatches)
            .child(field::frame_sm(Input::new(&field).appearance(false), p).w(px(space::X12 * 2.)));
        super::row_warn(
            t!("appearance.accent").into_owned(),
            hint,
            refusal.is_some(),
            control.into_any_element(),
            p,
        )
    }

    /// The field, made the first time it is drawn: Enter in it submits the colour typed.
    fn accent_field(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Entity<InputState> {
        if let Some(field) = self.accent.field.clone() {
            return field;
        }
        let current = shown(cx);
        let field = cx.new(|cx| {
            InputState::new(window, cx)
                .placeholder("#rrggbb")
                .default_value(current)
        });
        let view = cx.entity().downgrade();
        self.accent._changes = Some(
            window.subscribe(&field, cx, move |field, event: &InputEvent, window, cx| {
                if matches!(event, InputEvent::PressEnter { .. }) {
                    let typed = field.read(cx).value().to_string();
                    let _ = view.update(cx, |this, cx| this.submit_accent(&typed, window, cx));
                }
            }),
        );
        self.accent.field = Some(field.clone());
        field
    }

    /// A colour picked or typed: saved and put on every accent token when white text can read on it; otherwise refused
    /// with the reason, and the colour in use stays.
    pub(super) fn submit_accent(&mut self, typed: &str, window: &mut Window, cx: &mut Context<Self>) {
        match zorel_model::prefs::check_accent(typed) {
            Ok(colour) => {
                self.accent.refusal = None;
                Prefs::update(cx, |p| p.accent = colour.clone());
                theme::set_accent(&colour, cx);
                if let Some(field) = self.accent.field.clone() {
                    let current = shown(cx);
                    field.update(cx, |f, cx| f.set_value(current, window, cx));
                }
            }
            Err(why) => self.accent.refusal = Some(why),
        }
        cx.notify();
    }
}

#[cfg(test)]
mod ui_tests {
    use gpui_kit::{AppContext as _, TestAppContext, component::input::InputEvent};
    use zorel_model::prefs::AccentRefusal;

    use crate::{
        screens::settings::{Section, harness},
        state::prefs::Prefs,
        theme,
    };

    /// Types `text` into the field and presses Enter, as the person does.
    fn enter(open: &harness::Open, cx: &mut TestAppContext, text: &str) {
        let field = open
            .settings
            .update(cx, |s, _| s.accent.field.clone())
            .expect("Appearance has drawn its colour field");
        let typed = text.to_string();
        cx.update_window(open.window.into(), |_, window, cx| {
            field.update(cx, |f, cx| f.set_value(typed, window, cx));
        })
        .expect("the window is open");
        field.update(cx, |_, cx| {
            cx.emit(InputEvent::PressEnter {
                secondary: false,
                shift: false,
            })
        });
        cx.run_until_parked();
    }

    #[gpui_kit::test]
    async fn the_field_shows_the_default_blue_before_any_choice(cx: &mut TestAppContext) {
        let open = harness::open(cx, Section::Appearance);
        open.draw(cx);
        let field = open
            .settings
            .update(cx, |s, _| s.accent.field.clone())
            .expect("the field is made when Appearance draws");
        assert_eq!(
            cx.update(|cx| field.read(cx).value().to_string()),
            "#2a6af0",
            "the default blue's hex"
        );
        assert_eq!(
            open.settings.update(cx, |s, _| s.accent.refusal),
            None,
            "nothing refused yet"
        );
    }

    #[gpui_kit::test]
    async fn a_colour_white_text_cannot_read_on_is_refused_and_nothing_changes(cx: &mut TestAppContext) {
        let open = harness::open(cx, Section::Appearance);
        open.draw(cx);
        enter(&open, cx, "#ffffff");
        assert_eq!(
            open.settings.update(cx, |s, _| s.accent.refusal),
            Some(AccentRefusal::Contrast),
            "white on white is refused"
        );
        assert!(
            cx.update(|cx| Prefs::get(cx).accent.is_empty()),
            "the colour in use is kept"
        );
        let default = cx
            .update_window(open.window.into(), |_, window, _| {
                theme::is_default(theme::palette(window))
            })
            .expect("the window is open");
        assert!(default, "the palette does not change");
    }

    #[gpui_kit::test]
    async fn text_that_is_not_a_colour_is_refused_as_a_format(cx: &mut TestAppContext) {
        let open = harness::open(cx, Section::Appearance);
        open.draw(cx);
        enter(&open, cx, "blue please");
        assert_eq!(
            open.settings.update(cx, |s, _| s.accent.refusal),
            Some(AccentRefusal::Format)
        );
    }
}
