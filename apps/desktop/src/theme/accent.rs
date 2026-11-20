// The action colour a person may choose (Settings › Appearance, parity 6.3; the web app's src/theme.ts accentTokens): one
// colour, and the tones the web derives from it, so every accent token follows it. Whether a colour may be used (white
// text must read on it) is zorel_model::prefs::check_accent's rule; here the colour only becomes a palette.
use std::{cell::RefCell, collections::HashMap};

use gpui_kit::Rgba;
use zorel_model::{
    hue::{from_oklab, to_oklab},
    prefs::{accent_rgb, check_accent},
};

use super::tokens::{DARK, Palette};

/// The colours one tap offers in Settings (the default blue is the first swatch and is not listed here). Each reads
/// white text at the minimum contrast: the test below checks it.
pub const PRESETS: [&str; 5] = ["#4f46e5", "#7c3aed", "#0f766e", "#be123c", "#475569"];

thread_local! {
    /// The palettes this run has derived, by colour. Each is leaked once (see `palette_for`).
    static DERIVED: RefCell<HashMap<[u8; 3], &'static Palette>> = RefCell::new(HashMap::new());
}

/// The palette for an action colour, or None when the palette is Zorel's own (`theme::DARK`): a blank colour (the
/// default blue), and one that isn't allowed (a hand-edited prefs file). Otherwise the same palette with the accent
/// tones derived from the colour. Ceiling: each colour the person tries leaks one palette (about a kilobyte), because
/// `theme::palette` hands out a `'static` reference to every screen. An `Arc` per palette would free the old ones.
pub fn palette_for(accent: &str) -> Option<&'static Palette> {
    let hex = check_accent(accent).ok()?;
    let rgb = accent_rgb(&hex)?;
    Some(DERIVED.with(|derived| {
        *derived
            .borrow_mut()
            .entry(rgb)
            .or_insert_with(|| &*Box::leak(Box::new(derive(rgb))))
    }))
}

/// The colour a `#rrggbb` text names (a swatch's fill), or None when it names none.
pub fn colour(hex: &str) -> Option<Rgba> {
    accent_rgb(hex).map(|rgb| rgba(rgb, 1.))
}

/// Zorel's dark palette with `rgb` as the action colour. The hover and the text tone are mixed in OKLab, as the web's
/// accentTokens does (hover: 86% colour; text: 55% colour in dark). The soft, faint and line tones are the colour at
/// the dark theme's alphas (styles.css).
fn derive(rgb: [u8; 3]) -> Palette {
    Palette {
        accent: rgba(rgb, 1.),
        accent_hover: mix(rgb, [0, 0, 0], 0.86),
        accent_text: mix(rgb, [255, 255, 255], 0.55),
        accent_soft: rgba(rgb, 0.16),
        accent_faint: rgba(rgb, 0.08),
        accent_line: rgba(rgb, 0.35),
        ..DARK
    }
}

fn rgba([r, g, b]: [u8; 3], alpha: f32) -> Rgba {
    Rgba {
        r: f32::from(r) / 255.,
        g: f32::from(g) / 255.,
        b: f32::from(b) / 255.,
        a: alpha,
    }
}

/// `#rrggbb` of a colour (the alpha is left out), as the settings field shows it.
pub fn hex(c: Rgba) -> String {
    zorel_model::hue::hex([c.r, c.g, c.b].map(|v| (v * 255.).round() as u8))
}

/// `#rrggbbaa` of a colour, as the kit's theme file reads it.
pub fn hex8(c: Rgba) -> String {
    format!("{}{:02x}", hex(c), (c.a * 255.).round() as u8)
}

/// `color-mix(in oklab, a p%, b)` for opaque sRGB colours (CSS Color 4): `a` has weight `p`; the mix is made in OKLab
/// and converted back to sRGB.
fn mix(a: [u8; 3], b: [u8; 3], p: f32) -> Rgba {
    let (lab_a, lab_b) = (to_oklab(a), to_oklab(b));
    let lab = std::array::from_fn(|i| lab_a[i] * p + lab_b[i] * (1. - p));
    let [r, g, b] = from_oklab(lab).map(|c| c.clamp(0., 1.));
    Rgba { r, g, b, a: 1. }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: f32, b: f32) -> bool {
        (a - b).abs() < 0.01
    }

    /// A rough brightness of a colour, enough to order a colour and its tones.
    fn brightness(c: Rgba) -> f32 {
        0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
    }

    #[test]
    fn mixing_white_and_black_in_oklab_gives_the_middle_grey_of_the_web() {
        // Half of white and of black is L 0.5 in OKLab: sRGB 0.388 (99/255) on every channel.
        let grey = mix([255, 255, 255], [0, 0, 0], 0.5);
        assert!(
            close(grey.r, 0.388) && close(grey.g, 0.388) && close(grey.b, 0.388),
            "got {grey:?}"
        );
        let same = mix([42, 106, 240], [42, 106, 240], 0.3);
        assert!(
            close(same.r, 42. / 255.) && close(same.b, 240. / 255.),
            "a colour mixed with itself stays"
        );
    }

    #[test]
    fn the_tones_keep_their_order_and_the_alphas_of_the_dark_theme() {
        for colour in PRESETS.iter().copied().chain(["#2a6af0", "#c2410c"]) {
            let p = palette_for(colour).expect("a colour gets a palette");
            assert!(
                brightness(p.accent_hover) < brightness(p.accent),
                "{colour}: hover is deeper"
            );
            assert!(
                brightness(p.accent_text) > brightness(p.accent),
                "{colour}: the text tone is lighter"
            );
            assert!(close(p.accent_soft.a, 0.16) && close(p.accent_faint.a, 0.08) && close(p.accent_line.a, 0.35));
            assert!(
                close(p.accent_soft.g, p.accent.g),
                "{colour}: the soft tone is the colour at an alpha"
            );
        }
    }

    #[test]
    fn every_preset_is_allowed_and_reads_white_text_at_the_minimum_contrast() {
        for colour in PRESETS {
            assert!(
                check_accent(colour).is_ok(),
                "{colour} is offered, so it must be allowed"
            );
            let rgb = accent_rgb(&hex(palette_for(colour).expect("a colour").accent)).expect("a colour");
            assert!(zorel_model::prefs::contrast_with_white(rgb) >= zorel_model::prefs::MIN_ACCENT_CONTRAST);
        }
    }

    #[test]
    fn a_chosen_colour_is_the_accent_and_a_blank_or_refused_one_is_the_default() {
        let violet = palette_for("#7c3aed").expect("a colour gets a palette");
        assert!(close(violet.accent.r, 124. / 255.) && close(violet.accent.b, 237. / 255.));
        assert!(palette_for("").is_none(), "blank: the theme's own palette");
        assert!(
            palette_for("#ffffff").is_none(),
            "white can't carry white text: the default"
        );
        assert!(
            std::ptr::eq(palette_for("#7c3aed").unwrap(), palette_for("#7C3AED").unwrap()),
            "one colour, one palette"
        );
    }

    #[test]
    fn the_default_blue_has_its_hex_and_its_soft_alpha() {
        assert_eq!(hex(DARK.accent), "#2a6af0", "the default blue is the theme's accent");
        assert_eq!(hex8(DARK.accent_soft), "#2a6af029");
    }
}
