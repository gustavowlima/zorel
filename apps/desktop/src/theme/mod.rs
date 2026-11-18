// Zorel's theme for the native client (spec 019): the source is tokens.rs (Zorel's own components read the Palette), with
// themes/zorel.json (gpui-component's theme, so the kit's ready-made components wear the same identity) kept in step with
// it by hand. Nothing generates either file since the web app's removal (spec 022 Phase 6). Dark only for now (no light/system choice). The one choice on top of
// it is the action colour (Settings › Appearance, parity 6.3): `set_accent` puts it on every accent token, Zorel's
// palette and the kit's, and redraws the windows. Reduced motion needs nothing here: gpui_kit::init reads the system.
pub mod accent;
pub mod tokens;

use std::{cell::Cell, rc::Rc};

use gpui_kit::{
    App, SharedString, Window,
    component::{Theme, ThemeConfig, ThemeMode, ThemeSet},
};
use tokens::{DARK, Palette};

use crate::state::prefs::Prefs;

const KIT_THEME: &str = include_str!("../../themes/zorel.json");

thread_local! {
    /// The palette the screens draw with, on this (the UI) thread: the dark palette with the person's action colour.
    static ACTIVE: Cell<&'static Palette> = const { Cell::new(&DARK) };
}

/// The palette every screen reads: Zorel's dark palette, with the action colour the person chose.
pub fn palette(_: &Window) -> &'static Palette {
    current()
}

/// The same palette as `palette`, for the views that are handed no window (a page's strip actions, built from the app's
/// `cx`): the action colour applies there too.
pub fn current() -> &'static Palette {
    ACTIVE.with(Cell::get)
}

/// Whether `p` is Zorel's own palette, the default blue (compared by value: a const has no address to compare).
pub fn is_default(p: &Palette) -> bool {
    p.accent == DARK.accent
}

/// Whether the system blurs what is behind the window (macOS, Windows): then the frame (sidebar, title strip) is
/// see-through glass over that blur, and only the content card is opaque.
const GLASS: bool = cfg!(any(target_os = "macos", target_os = "windows"));

/// The window's frame tone: glass over the system's blur, or the opaque frame where there is none.
pub fn frame(p: &Palette) -> gpui_kit::Rgba {
    if GLASS { p.bg_glass } else { p.bg_frame }
}

/// How the window asks the system for its background (the blur behind the glass).
pub fn window_background() -> gpui_kit::WindowBackgroundAppearance {
    if GLASS {
        gpui_kit::WindowBackgroundAppearance::Blurred
    } else {
        gpui_kit::WindowBackgroundAppearance::Opaque
    }
}

/// Installs Zorel's dark theme for gpui-component, so the kit's components wear it too, with the action colour the
/// person chose (in Prefs, when they are loaded: the app loads them before this).
pub fn install(cx: &mut App) {
    let accent = cx.try_global::<Prefs>().map(|p| p.accent.clone()).unwrap_or_default();
    apply(&accent, cx);
}

/// Puts the action colour (`#rrggbb`; blank is the default blue) on every accent token: Zorel's palette and the kit's
/// theme. A colour that isn't allowed is the default. Every window draws again at once.
pub fn set_accent(accent: &str, cx: &mut App) {
    apply(accent, cx);
    cx.refresh_windows();
}

fn apply(accent: &str, cx: &mut App) {
    let derived = accent::palette_for(accent);
    ACTIVE.with(|active| active.set(derived.unwrap_or(&DARK)));
    let Some(mut dark) = kit_dark() else { return };
    if let Some(palette) = derived {
        kit_accent(&mut dark, palette);
    }
    Theme::update(cx, |theme| theme.dark_theme = Rc::new(dark));
    Theme::change(ThemeMode::Dark, None, cx);
}

/// The dark theme of themes/zorel.json, as the kit reads it.
fn kit_dark() -> Option<ThemeConfig> {
    let set: ThemeSet = serde_json::from_str(KIT_THEME).expect("themes/zorel.json is a gpui-component theme set");
    set.themes.into_iter().find(|t| t.mode.is_dark())
}

/// The kit's colours that carry the accent, from the palette's tones, in the roles export-tokens.ts gives them (the kit
/// derives its buttons' fallbacks from these when it applies the config). The text on them stays white.
fn kit_accent(config: &mut ThemeConfig, p: &Palette) {
    let accent: SharedString = accent::hex8(p.accent).into();
    let hover: SharedString = accent::hex8(p.accent_hover).into();
    let soft: SharedString = accent::hex8(p.accent_soft).into();
    let line: SharedString = accent::hex8(p.accent_line).into();
    let c = &mut config.colors;
    c.primary = Some(accent.clone());
    c.primary_hover = Some(hover.clone());
    c.primary_active = Some(hover);
    c.caret = Some(accent.clone());
    c.ring = Some(accent.clone());
    c.drag_border = Some(accent.clone());
    c.info = Some(accent.clone());
    c.progress_bar = Some(accent.clone());
    c.sidebar_primary = Some(accent.clone());
    c.slider_bar = Some(accent);
    c.drop_target = Some(soft.clone());
    c.selection = Some(soft);
    c.list_active_border = Some(line.clone());
    c.table_active_border = Some(line);
}

#[cfg(test)]
mod tests {
    use gpui_kit::{Hsla, TestAppContext, component::Theme};

    use super::*;

    fn kit_primary(cx: &App) -> Hsla {
        Theme::global(cx).primary
    }

    #[gpui_kit::test]
    async fn the_action_colour_reaches_zorel_and_the_kit_at_once_and_goes_back(cx: &mut TestAppContext) {
        cx.update(|cx| {
            gpui_kit::init(cx);
            install(cx);
        });
        let (default_palette, default_primary) = cx.update(|cx| (current(), kit_primary(cx)));
        assert!(is_default(default_palette), "no accent saved: Zorel's palette");

        cx.update(|cx| set_accent("#7c3aed", cx));
        let (chosen, primary) = cx.update(|cx| (current(), kit_primary(cx)));
        assert!(
            (chosen.accent.r - 124. / 255.).abs() < 0.01,
            "Zorel's accent follows the colour"
        );
        assert_ne!(primary, default_primary, "the kit's primary follows it too");

        cx.update(|cx| set_accent("#ffffff", cx));
        assert!(
            is_default(current()),
            "a refused colour is the default, never white on white"
        );

        cx.update(|cx| set_accent("", cx));
        assert!(is_default(current()), "blank goes back to the default blue");
        assert_eq!(
            cx.update(|cx| kit_primary(cx)),
            default_primary,
            "and so does the kit's"
        );
    }
}
