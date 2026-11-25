// The person's interface preferences on this computer (the web keeps them in localStorage): the sidebar folded or
// not, which projects are open, which sidebar sections are closed. A small JSON file in the system's config folder;
// missing or unreadable means the defaults, and a failed write only logs (it never stops the app). The data is here;
// the app keeps the one copy as a GPUI global (state/prefs.rs).
use std::{
    collections::{BTreeMap, BTreeSet},
    path::{Path, PathBuf},
};

use serde::{Deserialize, Serialize, de::DeserializeOwned};

/// How Tarefas lays its tasks out.
#[derive(Default, Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum TasksView {
    #[default]
    List,
    Board,
}

/// Whether something optional is drawn.
#[derive(Default, Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum Shown {
    #[default]
    Shown,
    Hidden,
}

#[derive(Default, Serialize, Deserialize, Clone, PartialEq, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct Prefs {
    pub sidebar_folded: bool,
    pub expanded_projects: BTreeSet<String>,
    /// "chats" and/or "projects".
    pub collapsed_sections: BTreeSet<String>,
    /// The sidebar's places in the person's order (ids like "nav-home"); empty: the default order.
    pub places: Vec<String>,
    /// Full access was explained and confirmed once (it isn't asked again).
    pub full_access_confirmed: bool,
    /// The chat's side panel width (px); 0: the default.
    pub side_width: f32,
    /// "system" (or empty), "en" or "pt-BR".
    pub language: String,
    /// A reply's live steps start folded (Settings › Live steps off).
    pub live_steps_folded: bool,
    /// Routines shows the agenda list instead of the week.
    pub routines_list: bool,
    /// Agenda shows one day (Hoje) or the week.
    pub agenda_span: crate::agenda::Span,
    /// Whether Agenda draws the routines' blocks (Rotinas menu); they show by default.
    pub agenda_routines: Shown,
    /// A routine's steps show as a flow (a canvas) instead of a list.
    pub steps_flow: bool,
    /// Memory shows its facts as the map.
    pub memory_map: bool,
    /// Tarefas shows the list (Lista) or the board (Quadro).
    pub tasks_view: TasksView,
    /// The first run's opening was seen (it starts at Connect an AI after).
    pub opening_seen: bool,
    /// The first agent is being made from the first run: once it exists, its ready screen shows.
    pub first_agent_pending: bool,
    /// The first run was skipped ("Skip" on any of its steps): it is not shown again, even with no agent of the
    /// person's own (app.rs `first_run`).
    pub first_run_skipped: bool,
    /// What the person asked to be called on the first run (Home's greeting uses it); empty: no name.
    pub person_name: String,
    /// Keep the computer awake while plugged in (shell/system.rs).
    pub keep_awake: bool,
    /// Quit does not ask "Quit Zorel?" any more: the person ticked Don't ask again (shell/quit.rs, row 1.11).
    pub dont_ask_quit: bool,
    /// The action colour as `#rrggbb` (Settings › Appearance, parity 6.3); empty: the theme's blue. Checked by `check_accent`.
    pub accent: String,
    /// The messages written while a reply runs, per chat, waiting to be sent (parity 3.15: kept across chat switches,
    /// restarts and Stop; the web keeps them on the device too).
    pub queues: BTreeMap<String, Vec<QueuedMessage>>,
}

/// A message waiting in a chat's queue: its text and the files it carries (paths on this computer).
#[derive(Default, Serialize, Deserialize, Clone, PartialEq, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct QueuedMessage {
    pub text: String,
    pub files: Vec<String>,
}

/// Why an action colour can't be used (Settings › Appearance says so).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AccentRefusal {
    /// Not a colour: type it as #rrggbb.
    Format,
    /// White text (the primary buttons' text) would read under the minimum contrast on it.
    Contrast,
}

/// The least contrast white text may have on the action colour: WCAG AA for normal text.
pub const MIN_ACCENT_CONTRAST: f32 = 4.5;

/// The action colour the person typed or picked, as `#rrggbb` in lower case (the `#` is optional). Blank is the theme's
/// blue (""). Refused unless white text reads on it at `MIN_ACCENT_CONTRAST`: the primary buttons carry white text.
pub fn check_accent(value: &str) -> Result<String, AccentRefusal> {
    if value.trim().is_empty() {
        return Ok(String::new());
    }
    let rgb = accent_rgb(value).ok_or(AccentRefusal::Format)?;
    if contrast_with_white(rgb) < MIN_ACCENT_CONTRAST {
        return Err(AccentRefusal::Contrast);
    }
    Ok(crate::hue::hex(rgb))
}

/// A `#rrggbb` colour (or six hex digits) as its channels; None when it isn't one.
pub fn accent_rgb(value: &str) -> Option<[u8; 3]> {
    let value = value.trim();
    let digits = value.strip_prefix('#').unwrap_or(value);
    if digits.len() != 6 || !digits.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let n = u32::from_str_radix(digits, 16).ok()?;
    Some([(n >> 16) as u8, (n >> 8) as u8, n as u8])
}

/// The WCAG contrast ratio of white text on `rgb` (1 to 21).
pub fn contrast_with_white(rgb: [u8; 3]) -> f32 {
    1.05 / (relative_luminance(rgb) + 0.05)
}

/// The WCAG relative luminance of an sRGB colour (0 black to 1 white).
fn relative_luminance([r, g, b]: [u8; 3]) -> f32 {
    let lin = |c: u8| crate::hue::linear(f32::from(c) / 255.);
    0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

fn file() -> Option<PathBuf> {
    config_dir().map(|d| d.join("native-prefs.json"))
}

/// A folder that takes the place of the config folder for this process (see `redirect_config_dir`).
static REDIRECT: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();

/// Points the app's files at `dir` for the rest of this process, whatever `ZOREL_CONFIG_DIR` says. Set once: the app's
/// tests use it so that no test writes the person's files, and no environment variable is changed.
pub fn redirect_config_dir(dir: PathBuf) {
    let _ = REDIRECT.set(dir);
}

fn override_dir() -> Option<PathBuf> {
    REDIRECT
        .get()
        .cloned()
        .or_else(|| std::env::var_os("ZOREL_CONFIG_DIR").map(PathBuf::from))
}

/// Where the app keeps its own files (prefs, servers): the folder `redirect_config_dir` chose, else the system's config
/// folder, or `ZOREL_CONFIG_DIR` (a clean profile for checks, e.g. the first run, without touching the real one).
pub fn config_dir() -> Option<PathBuf> {
    override_dir().or_else(|| dirs::config_dir().map(|d| d.join("Zorel")))
}

/// Where the app keeps its data (new workspaces' folders): the redirected or `ZOREL_CONFIG_DIR` folder when one is set
/// (tests and clean profiles keep everything in one place), else the system's data folder.
pub fn data_dir() -> Option<PathBuf> {
    override_dir().or_else(|| dirs::data_dir().map(|d| d.join("Zorel")))
}

pub(crate) fn read_json<T: DeserializeOwned + Default>(path: &Path) -> T {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub(crate) fn load_json<T: DeserializeOwned + Default>(path: Option<PathBuf>) -> T {
    path.as_deref().map(read_json).unwrap_or_default()
}

pub(crate) fn write_json<T: Serialize>(path: &Path, value: &T) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    std::fs::write(path, serde_json::to_string_pretty(value).unwrap_or_default())
}

pub(crate) fn save_json<T: Serialize>(path: Option<PathBuf>, value: &T, label: &str) {
    if let Some(path) = path
        && let Err(e) = write_json(&path, value)
    {
        eprintln!("{label}: {e}");
    }
}

impl Prefs {
    /// From disk: once at start.
    pub fn load() -> Self {
        load_json(file())
    }

    /// Writes them to disk; a failure only logs.
    pub fn save(&self) {
        save_json(file(), self, "prefs");
    }
}

#[cfg(test)]
mod tests {
    use super::{AccentRefusal, Prefs, accent_rgb, check_accent, contrast_with_white};

    #[test]
    fn unknown_or_missing_fields_fall_back() {
        let p: Prefs = serde_json::from_str(r#"{"sidebarFolded":true,"other":1}"#).expect("tolerant");
        assert!(p.sidebar_folded && p.expanded_projects.is_empty());
        assert_eq!(p.accent, "", "no accent saved: the theme's blue");
    }

    #[test]
    fn a_colour_is_kept_as_lower_case_hex_and_white_text_must_read_on_it() {
        assert_eq!(check_accent(""), Ok(String::new()), "blank is the default blue");
        assert_eq!(check_accent("  "), Ok(String::new()));
        assert_eq!(check_accent("#2A6AF0"), Ok("#2a6af0".to_string()));
        assert_eq!(check_accent("7c3aed"), Ok("#7c3aed".to_string()), "the # is optional");
        assert_eq!(
            check_accent("#ffffff"),
            Err(AccentRefusal::Contrast),
            "white on white can't be read"
        );
        assert_eq!(
            check_accent("#80aeff"),
            Err(AccentRefusal::Contrast),
            "a light blue is refused too"
        );
        assert_eq!(check_accent("#nothex"), Err(AccentRefusal::Format));
        assert_eq!(
            check_accent("#fff"),
            Err(AccentRefusal::Format),
            "three digits aren't a colour here"
        );
    }

    #[test]
    fn the_default_blue_reads_white_text_at_the_web_contrast() {
        // The theme's blue (#2a6af0): 4.75:1 with white, the figure DESIGN.md gives.
        let ratio = contrast_with_white(accent_rgb("#2a6af0").expect("a colour"));
        assert!((ratio - 4.75).abs() < 0.05, "got {ratio}");
    }

    #[test]
    fn quit_asks_until_the_person_ticks_dont_ask_again() {
        assert!(!Prefs::default().dont_ask_quit, "the question is asked by default");
        let p: Prefs = serde_json::from_str(r#"{"dontAskQuit":true}"#).expect("the saved choice");
        assert!(p.dont_ask_quit);
    }

    #[test]
    fn a_saved_accent_round_trips_in_the_prefs_file() {
        let p = Prefs {
            accent: "#7c3aed".into(),
            ..Prefs::default()
        };
        let back: Prefs = serde_json::from_str(&serde_json::to_string(&p).expect("json")).expect("back");
        assert_eq!(back.accent, "#7c3aed");
        assert!(serde_json::to_string(&p).expect("json").contains("\"accent\""));
    }
}
