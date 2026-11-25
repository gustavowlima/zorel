// The colours an agent or a workspace wears (owner, 2026-11-17): twelve named hues, in a fixed order, or a colour of
// the person's own. The named hues are the theme's (`tokens::Palette::agent_1…12`); the first six are the palette from
// before the choice existed, so an agent nobody coloured keeps the hue of its place (`position % DERIVED`). A colour of
// one's own is fitted into the hues' family (`fit`) so the face's light eyes and a swatch's dark letter stay readable.
//
// The screens pass an agent's colour around as a `usize` "tone" (every face, chip, mention and chart series reads it
// through `face::hue`): a plain position is the derived hue, and a chosen one is encoded above it (`Hue::tone`), so the
// places that only hand a tone along never change.
use crate::prefs::{accent_rgb, contrast_with_white};

/// The named hues' keys, in the palette's order (the contract's `AGENT_HUES`). Stored as these words, never indexes.
pub const KEYS: [&str; 12] = [
    "lavender", "aqua", "rose", "lime", "orchid", "coral", "sky", "iris", "gold", "sage", "sand", "slate",
];

/// How many hues an agent's place picks from before anyone chooses: the six the palette had.
pub const DERIVED: usize = 6;

/// The eyes are near white on the face: white must read on a colour at least this well. Every named hue clears it
/// (the theme's tests check it); a colour of one's own is darkened until it does.
pub const MIN_EYE_CONTRAST: f32 = 2.0;

// The family a colour of one's own is fitted into: the named hues sit at OKLCH lightness 0.76 and chroma 0.11.
const L_MIN: f32 = 0.66;
const L_MAX: f32 = 0.80;
const C_MAX: f32 = 0.16;
/// The hue strip's colours: the family's lightness and chroma.
const L_FAMILY: f32 = 0.76;
const C_FAMILY: f32 = 0.11;

// A chosen hue's tone: above any position an agent list can reach.
const NAMED: usize = 1 << 30;
const CUSTOM: usize = 1 << 31;

/// A colour: a named hue (its index in `KEYS`) or a colour of one's own (already fitted).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Hue {
    Named(usize),
    Custom([u8; 3]),
}

impl Hue {
    /// A stored colour: a key, or `#rrggbb` (any case), fitted. None for anything else (and for a blank).
    pub fn parse(value: &str) -> Option<Self> {
        let value = value.trim();
        if let Some(i) = KEYS.iter().position(|k| *k == value) {
            return Some(Self::Named(i));
        }
        value
            .starts_with('#')
            .then(|| accent_rgb(value))
            .flatten()
            .map(|rgb| Self::Custom(fit(rgb)))
    }

    /// What is stored: the key, or the colour as lower-case `#rrggbb`.
    pub fn key(self) -> String {
        match self {
            Self::Named(i) => KEYS[i % KEYS.len()].to_string(),
            Self::Custom(rgb) => hex(rgb),
        }
    }

    /// The tone the screens hand to `face::hue`.
    pub fn tone(self) -> usize {
        match self {
            Self::Named(i) => NAMED + i % KEYS.len(),
            Self::Custom([r, g, b]) => CUSTOM | (usize::from(r) << 16) | (usize::from(g) << 8) | usize::from(b),
        }
    }

    /// The colour a tone draws: a chosen one as it was encoded, a plain position as the derived hue.
    pub fn of_tone(tone: usize) -> Self {
        if tone & CUSTOM != 0 {
            Self::Custom([(tone >> 16) as u8, (tone >> 8) as u8, tone as u8])
        } else if tone >= NAMED {
            Self::Named((tone - NAMED) % KEYS.len())
        } else {
            Self::Named(tone % DERIVED)
        }
    }
}

/// An agent's tone: the colour the person chose for it, else the hue of its place in the agents' order (what every
/// agent had before the choice existed). An unreadable stored colour falls back the same way.
pub fn agent_hue(color: Option<&str>, position: usize) -> usize {
    color
        .and_then(Hue::parse)
        .unwrap_or(Hue::Named(position % DERIVED))
        .tone()
}

/// A workspace's colour as `workspaces.json` held it before keys: an index into the six hues.
pub fn from_index(index: usize) -> String {
    Hue::Named(index % DERIVED).key()
}

pub fn hex([r, g, b]: [u8; 3]) -> String {
    format!("#{r:02x}{g:02x}{b:02x}")
}

/// A colour of one's own, brought into the hues' family: its hue kept, its lightness clamped to the family's band, its
/// chroma capped (and lowered until it fits sRGB), then darkened until white eyes read on it at `MIN_EYE_CONTRAST`.
pub fn fit(rgb: [u8; 3]) -> [u8; 3] {
    let (l, c, h) = oklch(rgb);
    let mut l = l.clamp(L_MIN, L_MAX);
    let c = c.min(C_MAX);
    loop {
        let out = in_gamut(l, c, h);
        if contrast_with_white(out) >= MIN_EYE_CONTRAST || l <= L_MIN {
            return out;
        }
        l -= 0.01;
    }
}

/// `n` colours round the hue circle at the family's lightness and chroma (the custom colour's hue strip), red first.
pub fn strip(n: usize) -> Vec<[u8; 3]> {
    (0..n)
        .map(|i| fit(in_gamut(L_FAMILY, C_FAMILY, 360. * i as f32 / n as f32)))
        .collect()
}

/// The OKLCH colour as sRGB, its chroma lowered until it fits.
fn in_gamut(l: f32, mut c: f32, h: f32) -> [u8; 3] {
    loop {
        let rgb = from_oklch(l, c, h);
        if rgb.iter().all(|v| (-0.0005..=1.0005).contains(v)) || c <= 0. {
            return rgb.map(|v| (v.clamp(0., 1.) * 255.).round() as u8);
        }
        c = (c - 0.005).max(0.);
    }
}

pub fn linear(c: f32) -> f32 {
    if c <= 0.04045 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

fn gamma(c: f32) -> f32 {
    if c <= 0.003_130_8 {
        12.92 * c
    } else {
        1.055 * c.powf(1. / 2.4) - 0.055
    }
}

/// sRGB bytes → OKLab (Björn Ottosson's matrices, as CSS Color 4 uses them).
pub fn to_oklab(rgb: [u8; 3]) -> [f32; 3] {
    let [r, g, b] = rgb.map(|v| linear(f32::from(v) / 255.));
    let l = (0.412_221_47 * r + 0.536_332_55 * g + 0.051_445_99 * b).cbrt();
    let m = (0.211_903_5 * r + 0.680_699_5 * g + 0.107_396_96 * b).cbrt();
    let s = (0.088_302_46 * r + 0.281_718_85 * g + 0.629_978_7 * b).cbrt();
    [
        0.210_454_26 * l + 0.793_617_8 * m - 0.004_072_047 * s,
        1.977_998_5 * l - 2.428_592_2 * m + 0.450_593_7 * s,
        0.025_904_037 * l + 0.782_771_77 * m - 0.808_675_77 * s,
    ]
}

/// OKLab → sRGB channels (0–1, unclamped, with gamma applied).
pub fn from_oklab([l, a, b]: [f32; 3]) -> [f32; 3] {
    let l_ = (l + 0.396_337_78 * a + 0.215_803_76 * b).powi(3);
    let m_ = (l - 0.105_561_346 * a - 0.063_854_17 * b).powi(3);
    let s_ = (l - 0.089_484_18 * a - 1.291_485_5 * b).powi(3);
    [
        4.076_741_7 * l_ - 3.307_711_6 * m_ + 0.230_969_94 * s_,
        -1.268_438 * l_ + 2.609_757_4 * m_ - 0.341_319_4 * s_,
        -0.004_196_086_3 * l_ - 0.703_418_6 * m_ + 1.707_614_7 * s_,
    ]
    .map(gamma)
}

/// sRGB → OKLCH (lightness 0–1, chroma, hue in degrees).
pub fn oklch(rgb: [u8; 3]) -> (f32, f32, f32) {
    let [l, a, b] = to_oklab(rgb);
    (l, a.hypot(b), b.atan2(a).to_degrees().rem_euclid(360.))
}

/// OKLCH → sRGB channels (0–1, unclamped).
fn from_oklch(l: f32, c: f32, h: f32) -> [f32; 3] {
    from_oklab([l, c * h.to_radians().cos(), c * h.to_radians().sin()])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_uncoloured_agent_keeps_the_hue_of_its_place_and_a_chosen_one_wins() {
        assert_eq!(Hue::of_tone(agent_hue(None, 0)), Hue::Named(0));
        assert_eq!(
            Hue::of_tone(agent_hue(None, 7)),
            Hue::Named(1),
            "places cycle over the six old hues"
        );
        assert_eq!(Hue::of_tone(agent_hue(Some("slate"), 0)), Hue::Named(11));
        assert_eq!(
            Hue::of_tone(agent_hue(Some("nonsense"), 2)),
            Hue::Named(2),
            "unreadable: its place's hue"
        );
        // A plain position handed along (a draft agent, an illustration) is still the derived hue.
        assert_eq!(Hue::of_tone(4), Hue::Named(4));
        assert_eq!(Hue::of_tone(9), Hue::Named(3));
    }

    #[test]
    fn a_colour_round_trips_through_its_key_and_its_tone() {
        for value in ["lavender", "coral", "sky", "slate", "#8a6fd1"] {
            let hue = Hue::parse(value).expect("a colour");
            assert_eq!(Hue::of_tone(hue.tone()), hue, "{value}");
            assert_eq!(Hue::parse(&hue.key()), Some(hue), "{value}");
        }
        assert_eq!(Hue::parse("#8A6FD1"), Hue::parse("#8a6fd1"), "case doesn't matter");
        for bad in ["", "blue", "#abc", "8a6fd1", "#8a6fd1ff"] {
            assert_eq!(Hue::parse(bad), None, "{bad:?}");
        }
    }

    #[test]
    fn a_workspace_index_becomes_its_key() {
        assert_eq!(from_index(0), "lavender");
        assert_eq!(from_index(5), "coral");
        assert_eq!(from_index(8), "rose", "an index past the six wraps, as it was drawn");
    }

    #[test]
    fn a_colour_of_ones_own_is_fitted_so_the_eyes_read_on_it() {
        for rgb in [
            [255, 255, 255],
            [255, 255, 0],
            [0, 0, 0],
            [0, 0, 255],
            [255, 0, 0],
            [0, 255, 0],
            [18, 18, 20],
        ] {
            let fitted = fit(rgb);
            let (l, c, _) = oklch(fitted);
            assert!(
                contrast_with_white(fitted) >= MIN_EYE_CONTRAST,
                "{rgb:?} → {fitted:?}: the eyes read on it"
            );
            assert!((L_MIN - 0.01..=L_MAX + 0.01).contains(&l), "{rgb:?} → lightness {l}");
            assert!(c <= C_MAX + 0.01, "{rgb:?} → chroma {c}");
        }
        // A colour already in the family stays itself (to a channel's rounding), and fitting twice changes nothing more.
        let lavender = [0xb6, 0xa3, 0xf0];
        let close = |a: [u8; 3], b: [u8; 3]| a.iter().zip(b).all(|(x, y)| x.abs_diff(y) <= 2);
        assert!(close(fit(lavender), lavender));
        let once = fit([40, 90, 250]);
        assert!(close(fit(once), once));
        // Its hue is kept: a blue stays blue.
        let (_, _, h) = oklch(fit([0, 0, 255]));
        assert!((250.0..280.).contains(&h), "hue {h}");
    }

    #[test]
    fn the_hue_strip_goes_round_the_circle_in_the_family() {
        let strip = strip(24);
        assert_eq!(strip.len(), 24);
        for rgb in &strip {
            assert!(contrast_with_white(*rgb) >= MIN_EYE_CONTRAST);
        }
        assert_ne!(strip[0], strip[12]);
    }
}
