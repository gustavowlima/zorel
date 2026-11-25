// The theme's source for the native client: the dark colours (dark only for now), sizes and durations the client reads.
// Edited by hand (spec 022 Phase 6): it was exported from the web app's styles.css until the cutover, and nothing
// generates it now. The theme's other file, themes/zorel.json, is the gpui-component theme and is kept in step here.

use gpui_kit::Rgba;

pub struct Palette {
    pub eye: Rgba,
    pub bg_frame: Rgba,
    pub bg_glass: Rgba,
    pub bg_canvas: Rgba,
    pub series_1: Rgba,
    pub series_2: Rgba,
    pub series_3: Rgba,
    pub series_4: Rgba,
    pub series_5: Rgba,
    pub series_6: Rgba,
    pub series_7: Rgba,
    pub bg_surface: Rgba,
    pub bg_raised: Rgba,
    pub bg_control: Rgba,
    pub bg_control_hover: Rgba,
    pub control_active: Rgba,
    pub bg_hover: Rgba,
    pub bg_field: Rgba,
    pub bg_code: Rgba,
    pub border: Rgba,
    pub border_strong: Rgba,
    pub select: Rgba,
    pub select_line: Rgba,
    pub text: Rgba,
    pub text_secondary: Rgba,
    pub text_muted: Rgba,
    pub text_dim: Rgba,
    pub accent: Rgba,
    pub accent_hover: Rgba,
    pub accent_text: Rgba,
    pub accent_soft: Rgba,
    pub accent_faint: Rgba,
    pub accent_line: Rgba,
    pub success: Rgba,
    pub success_faint: Rgba,
    pub warning: Rgba,
    pub wait_soft: Rgba,
    pub danger: Rgba,
    pub danger_soft: Rgba,
    pub success_soft: Rgba,
    pub diff_add: Rgba,
    pub diff_del: Rgba,
    pub on_accent: Rgba,
    pub bg_float: Rgba,
    pub highlight: Rgba,
    /// The light on a card's top edge (the 1px inset line of `layout::lit_top`); stronger than `highlight` so it reads.
    pub top_light: Rgba,
    pub overlay: Rgba,
    pub provider_anthropic: Rgba,
    pub focus: Rgba,
    pub agent_1: Rgba,
    pub agent_2: Rgba,
    pub agent_3: Rgba,
    pub agent_4: Rgba,
    pub agent_5: Rgba,
    pub agent_6: Rgba,
    pub agent_7: Rgba,
    pub agent_8: Rgba,
    pub agent_9: Rgba,
    pub agent_10: Rgba,
    pub agent_11: Rgba,
    pub agent_12: Rgba,
}

const fn rgba(r: f32, g: f32, b: f32, a: f32) -> Rgba {
    Rgba { r, g, b, a }
}

pub const DARK: Palette = Palette {
    eye: rgba(0.0431, 0.0471, 0.0627, 1.0),
    bg_frame: rgba(0.0000, 0.0000, 0.0000, 1.0),
    // The prototype's window ground is solid black (no blur showing through).
    bg_glass: rgba(0.0, 0.0, 0.0, 1.0),
    bg_canvas: rgba(0.0471, 0.0471, 0.0549, 1.0),
    series_1: rgba(0.2235, 0.5294, 0.898, 1.0),
    series_2: rgba(0.851, 0.349, 0.149, 1.0),
    series_3: rgba(0.098, 0.6196, 0.4392, 1.0),
    series_4: rgba(0.7882, 0.5216, 0.0, 1.0),
    series_5: rgba(0.8353, 0.3176, 0.5059, 1.0),
    series_6: rgba(0.0, 0.5137, 0.0, 1.0),
    series_7: rgba(0.5647, 0.5216, 0.9137, 1.0),
    bg_surface: rgba(0.0667, 0.0667, 0.0706, 1.0),
    bg_raised: rgba(0.0667, 0.0667, 0.0706, 1.0),
    bg_control: rgba(1.0, 1.0, 1.0, 0.1),
    bg_control_hover: rgba(1.0, 1.0, 1.0, 0.15),
    control_active: rgba(1.0, 1.0, 1.0, 0.2),
    bg_hover: rgba(1.0, 1.0, 1.0, 0.05),
    bg_field: rgba(0.8235, 0.8392, 0.9412, 0.035),
    // Neutral, the prototype's faint fill (white 5%): code and output read as a wash of the panel, not a tinted box.
    bg_code: rgba(1.0, 1.0, 1.0, 0.05),
    border: rgba(1.0, 1.0, 1.0, 0.09),
    border_strong: rgba(1.0, 1.0, 1.0, 0.14),
    select: rgba(1.0, 1.0, 1.0, 0.08),
    select_line: rgba(1.0, 1.0, 1.0, 0.09),
    text: rgba(1.0000, 1.0000, 1.0000, 1.0),
    text_secondary: rgba(0.9216, 0.9216, 0.9608, 0.82),
    text_muted: rgba(0.9216, 0.9216, 0.9608, 0.6),
    text_dim: rgba(0.5412, 0.5451, 0.5922, 1.0),
    accent: rgba(0.0392, 0.5176, 1.0000, 1.0),
    accent_hover: rgba(0.0000, 0.4392, 0.8784, 1.0),
    accent_text: rgba(0.4784, 0.6627, 1.0, 1.0),
    accent_soft: rgba(0.1647, 0.4157, 0.9412, 0.16),
    accent_faint: rgba(0.1647, 0.4157, 0.9412, 0.08),
    accent_line: rgba(0.0392, 0.5176, 1.0, 0.35),
    success: rgba(0.1882, 0.8196, 0.3451, 1.0),
    success_faint: rgba(0.1882, 0.8196, 0.3451, 0.07),
    warning: rgba(1.0000, 0.6235, 0.0392, 1.0),
    wait_soft: rgba(1.0, 0.6235, 0.0392, 0.18),
    danger: rgba(1.0000, 0.2706, 0.2275, 1.0),
    danger_soft: rgba(1.0, 0.2706, 0.2275, 0.22),
    success_soft: rgba(0.1882, 0.8196, 0.3451, 0.22),
    diff_add: rgba(0.1882, 0.8196, 0.3451, 0.1),
    diff_del: rgba(1.0, 0.2706, 0.2275, 0.1),
    on_accent: rgba(1.0, 1.0, 1.0, 1.0),
    // What floats (menus, selects, popovers, chart tooltips): the surface tone, deeper than the old raised grey, so a
    // menu reads as its own layer by its strong line and shadow instead of a washed-out grey (owner, 2026-11-17).
    bg_float: rgba(0.0667, 0.0667, 0.0706, 1.0),
    highlight: rgba(1.0, 1.0, 1.0, 0.0),
    top_light: rgba(1.0, 1.0, 1.0, 0.0),
    overlay: rgba(0.0, 0.0, 0.0, 0.6),
    // The model glyph's colour (the prototype's provider Anthropic) and the keyboard focus ring.
    provider_anthropic: rgba(0.851, 0.4667, 0.3412, 1.0),
    focus: rgba(0.4784, 0.6627, 1.0, 0.72),
    agent_1: rgba(0.6157, 0.4196, 0.9608, 1.0),
    agent_2: rgba(0.0784, 0.7216, 0.6510, 1.0),
    agent_3: rgba(0.9412, 0.2784, 0.6039, 1.0),
    agent_4: rgba(0.6667, 0.7216, 0.1725, 1.0),
    agent_5: rgba(0.8667, 0.5882, 0.8039, 1.0),
    agent_6: rgba(0.9216, 0.6039, 0.4588, 1.0),
    // Added 2026-11-17 (owner: more colours to choose from): sky, iris, gold at the six's OKLCH lightness 0.76 and
    // chroma 0.11; sage, sand and slate muted (chroma 0.05, 0.05, 0.025) because the hues between them belong to the
    // states (success green, the waiting amber, danger red) and the action blue. zorel-model `hue::KEYS` names them.
    agent_7: rgba(0.3765, 0.7412, 0.9216, 1.0),
    agent_8: rgba(0.5608, 0.6902, 0.9725, 1.0),
    agent_9: rgba(0.7686, 0.698, 0.3569, 1.0),
    agent_10: rgba(0.6, 0.7333, 0.6235, 1.0),
    agent_11: rgba(0.7765, 0.6745, 0.5608, 1.0),
    agent_12: rgba(0.6549, 0.698, 0.7569, 1.0),
};

/// px
pub const FONT_SIZE: f32 = 14.0;
/// px
pub const TEXT_LABEL: f32 = 11.5;
/// px
pub const TEXT_SMALL: f32 = 12.5;
/// px
pub const TEXT_BODY: f32 = 14.0;
/// px
pub const TEXT_LEAD: f32 = 15.0;
/// px
pub const TEXT_TITLE: f32 = 17.0;
/// px
pub const TEXT_HEADLINE: f32 = 30.0;
/// px
pub const TEXT_DISPLAY: f32 = 36.0;
/// px
pub const LEADING_LABEL: f32 = 16.0;
/// px
pub const LEADING_SMALL: f32 = 18.0;
/// px
pub const LEADING_BODY: f32 = 21.0;
/// px
pub const LEADING_LEAD: f32 = 23.0;
/// px
pub const LEADING_TITLE: f32 = 24.0;
/// px
pub const LEADING_HEADLINE: f32 = 35.0;
/// px
pub const LEADING_DISPLAY: f32 = 40.0;
/// px
pub const CONTROL_H: f32 = 36.0;
/// px
pub const CONTROL_H_SM: f32 = 30.0;
/// px
pub const CONTROL_H_XS: f32 = 26.0;
/// px
pub const CONTROL_H_LG: f32 = 44.0;
/// px: how far a small button's 44px hit box reaches past its drawn box, each side (the layout keeps the drawn size).
pub const HIT_REACH_XS: f32 = (CONTROL_H_LG - CONTROL_H_XS) / 2.0;
/// px
pub const HIT_REACH_SM: f32 = (CONTROL_H_LG - CONTROL_H_SM) / 2.0;
/// px
pub const HIT_REACH_MD: f32 = (CONTROL_H_LG - CONTROL_H) / 2.0;
/// px
pub const FIELD_H: f32 = 40.0;
/// px
pub const NAV_H: f32 = 36.0;
/// px
pub const NAV_H_TALL: f32 = 56.0;
/// px
pub const ROW_H: f32 = 60.0;
/// px
pub const RADIUS_CONTROL: f32 = 999.0;
/// px
pub const RADIUS_CONTROL_SM: f32 = 999.0;
/// An item inside a floating panel or a card (menu, select, picker, a row), and a multi-line field: the container's
/// corner minus its inset, so the item's corner follows it exactly (concentric). px
pub const RADIUS_ITEM: f32 = RADIUS_CARD - INSET_CARD;
/// A block that holds code or a note: one line makes a capsule (36px / 2), more lines a rounded box. px
pub const RADIUS_BLOCK: f32 = 18.0;
/// px
pub const RADIUS_ROW: f32 = 24.0;
/// px
pub const RADIUS_SEG: f32 = 999.0;
/// px
pub const RADIUS_CARD: f32 = 20.0;
/// px
pub const INSET_CARD: f32 = 8.0;
/// px
pub const RADIUS_SHEET: f32 = 22.0;
/// The dialog sheet's corner (the prototype's dialog); bottom sheets keep RADIUS_SHEET.
/// px
pub const RADIUS_DIALOG: f32 = 24.0;
/// The menu, toast and floating panel corner.
/// px
pub const RADIUS_MENU: f32 = 14.0;
/// px: the content panel beside the sidebar (canvas token radius-zd-panel).
pub const RADIUS_PANEL: f32 = 24.0;
/// px: a floating list's most visible height before it scrolls (a long @ list).
pub const MENU_MAX_H: f32 = 280.0;
/// A suggestion's leading tile (Tarefas › Hoje): as wide as the service tiles beside it, with their corner.
pub const SUGGEST_MARK: f32 = 28.0;
pub const SUGGEST_MARK_RADIUS: f32 = 8.0;
/// px: the 1px rule of borders, hairlines and a card's top light.
/// px: the first run's grid, from the prototype's six steps (a 1200 x 800 window): the step pill, the hero, the headline,
/// the column and the footer's distance from the bottom.
pub const ONB_ISLAND_TOP: f32 = 18.0;
/// px
pub const ONB_ISLAND_W: f32 = 240.0;
/// px
pub const ONB_ISLAND_H: f32 = 36.0;
/// px
pub const ONB_HERO_TOP: f32 = 96.0;
/// px
pub const ONB_HERO_H: f32 = 160.0;
/// px
pub const ONB_HEAD_TOP: f32 = 276.0;
/// px
pub const ONB_HEAD_W: f32 = 640.0;
/// px
pub const ONB_BODY_TOP: f32 = 376.0;
/// px
pub const ONB_COLUMN_W: f32 = 520.0;
/// px
pub const ONB_FOOT_BOTTOM: f32 = 42.0;
/// px
pub const ONB_MARK: f32 = 84.0;
/// px
pub const ONB_FIELD_H: f32 = 52.0;
/// px: a permission row's least height, its tile, and where its divider starts.
pub const ONB_ROW_H: f32 = 62.0;
/// px: the hero of the trust step (the face and its badge), a radio mark, and an answer's corner.
pub const ONB_TRUST_HERO: f32 = 96.0;
/// px
pub const ONB_RADIO: f32 = 18.0;
/// px
pub const ONB_OPTION_RADIUS: f32 = 18.0;
/// px: a row of the ready screen.
pub const ONB_READY_ROW_H: f32 = 56.0;
/// px: the shield on the trust face, and how far its centre sits from the face's (down and right).
pub const ONB_BADGE: f32 = 26.0;
/// px
pub const ONB_BADGE_REACH: f32 = 21.0;
/// px
pub const ONB_TILE: f32 = 34.0;
/// px
pub const ONB_TILE_RADIUS: f32 = 10.0;
/// px: a connected-AI row's least height.
pub const ONB_AI_ROW_H: f32 = 58.0;
/// px: the radar over the AI list and its pins.
pub const ONB_RADAR: f32 = 160.0;
/// px
pub const ONB_PIN: f32 = 30.0;
/// px
pub const ONB_ROW_INSET: f32 = 62.0;
/// px: the little desktop over the permissions.
pub const ONB_MOCK_W: f32 = 340.0;
/// px
pub const ONB_MOCK_H: f32 = 150.0;
/// px: a connector's tile, a connected row's least height and a catalog card's (Settings › Connectors).
pub const CONN_TILE: f32 = 36.0;
/// px
pub const CONN_ROW_H: f32 = 66.0;
/// px
pub const CONN_CARD_H: f32 = 140.0;
/// px: the search capsule of a screen's top bar.
pub const TOP_SEARCH_W: f32 = 280.0;
/// px
pub const TOP_SEARCH_H: f32 = 34.0;
/// px
pub const HAIRLINE: f32 = 1.0;
/// px
pub const RADIUS_TAG: f32 = 6.0;
/// fraction of the box
pub const EYE_W: f32 = 0.12;
/// fraction of the box
pub const EYE_H: f32 = 0.3;
/// fraction of the box
pub const EYE_GAP: f32 = 0.14;
/// fraction of the box
pub const EYE_LIFT: f32 = 0.06;
/// px
pub const RING_W: f32 = 1.5;
/// ms
pub const RING_TURN: f32 = 1600.0;
/// px: the chat's user bubble max width
pub const CHAT_BUBBLE_MAX_W: f32 = 520.0;
/// px: Home's reading column (the prototype's: left 374, width 712)
pub const HOME_COLUMN_W: f32 = 700.0;
/// px: a routine's row in the list card (the prototype's 62px rows)
pub const ROUTINE_ROW_H: f32 = 62.0;
/// px: the routines toast's gap to the panel's bottom
pub const TOAST_BOTTOM: f32 = 22.0;
/// px: the band over the onboarding steps (the mark and name, where you are, Back)
pub const BAND_H: f32 = 56.0;
/// px: the settings page's sub-nav column
pub const SETTINGS_NAV_W: f32 = 200.0;
/// px: the settings page's content column, centred in the space right of the sub-nav (wider than the prototype's 620 by owner request).
pub const SETTINGS_CONTENT_W: f32 = 634.0;
/// px: Settings > Phone's QR white tile (the prototype's 176; the code keeps its quiet zone inside it)
pub const PHONE_QR_SIZE: f32 = 176.0;
/// px: the numbered chip of a Phone step
pub const PHONE_CHIP: f32 = 22.0;
/// px: the device's icon tile on Phone
pub const PHONE_TILE: f32 = 36.0;
/// px: the dialog's float shadow (0 24px 48px -12px): vertical offset
pub const DIALOG_SHADOW_Y: f32 = 24.0;
/// px: the dialog's float shadow: blur radius
pub const DIALOG_SHADOW_BLUR: f32 = 48.0;
/// px: the dialog's float shadow: spread, applied negated (-12)
pub const DIALOG_SHADOW_SPREAD: f32 = 12.0;
/// px: the face halo's ring spread
pub const HALO_RING: f32 = 4.0;
/// px: the face halo's glow vertical offset
pub const HALO_GLOW_Y: f32 = 8.0;
/// px: the face halo's glow blur radius
pub const HALO_GLOW_BLUR: f32 = 28.0;
/// px: the face halo's glow spread, applied negated (-4)
pub const HALO_GLOW_SPREAD: f32 = 4.0;
