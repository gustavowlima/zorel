// The phone's tokens: the dark palette of the mobile canvas (Doop QCZDK_vZug, the "di"/"zd" tokens) and the one type
// scale. Screens take colours and sizes from here, never their own numbers. Dark only (no light theme yet).
import type { TextStyle } from "react-native"

export const color = {
  canvas: "#000000", // the screen
  surface: "#111112", // cards (opaque), the menu, sheets' rows
  raised: "#1c1c1e", // sheets, fields, the person's bubble
  float: "#111112", // the menu, notices, tips (the card tone over a dimmed screen)
  frame: "#0e1014", // code blocks, the terminal, a diff's well
  code: "#0e1014",
  control: "rgba(255, 255, 255, 0.10)", // a secondary button's fill
  controlActive: "rgba(255, 255, 255, 0.16)", // a switch's track when off
  fill: "rgba(255, 255, 255, 0.08)", // selection (with a hairline); the only selected style
  fillFaint: "rgba(255, 255, 255, 0.05)", // badges, quotes, the menu button, a segmented track
  text: "#ffffff",
  secondary: "rgba(235, 235, 245, 0.82)",
  muted: "rgba(235, 235, 245, 0.60)",
  dim: "#8a8b97",
  accent: "#0a84ff", // the main action and focus only
  onAccent: "#ffffff",
  accentText: "#7aa9ff", // working, links
  accentSoft: "rgba(10, 132, 255, 0.16)", // a blue tint (a tap marker); not for selection
  addSoft: "rgba(48, 209, 88, 0.12)", // a diff's added line
  delSoft: "rgba(255, 69, 58, 0.12)", // a diff's removed line
  warning: "#ff9f0a", // waiting on you
  warningSoft: "rgba(255, 159, 10, 0.22)",
  success: "#30d158",
  successSoft: "rgba(48, 209, 88, 0.22)",
  danger: "#ff453a",
  dangerSoft: "rgba(255, 69, 58, 0.22)",
  border: "rgba(255, 255, 255, 0.09)", // the hairline
  borderStrong: "rgba(255, 255, 255, 0.14)",
  scrim: "rgba(0, 0, 0, 0.45)", // behind the menu and sheets
  scrimTip: "rgba(0, 0, 0, 0.6)", // behind a first-time tip
  onAgent: "#0b0c10", // ink on an agent's hue (eyes, a badge's number)
  eye: "#0b0c10"
} as const

// The identity colour of each artifact kind: the same values as the web's --kind-* tokens (packages/ui tokens.css). Identity only,
// never an action; the kind's word always sits beside it.
export const kindColor = { document: "#3987e5", sheet: "#30d158", board: "#9085e9", table: "#199e70", image: "#d95926", pdf: "#ff453a", file: "#8a8b97", html: "#3987e5", diagram: "#9085e9" } as const

// The agents' hues, on faces only and always raw (never mixed with grey).
export const hue = { teal: "#14b8a6", lavender: "#9d6bf5", rose: "#f0479a", olive: "#aab82c" } as const
export const agentHues = [hue.teal, hue.lavender, hue.rose, hue.olive] as const

// The type scale: size/line height. allowFontScaling (React Native's default) multiplies it by the system's text size.
export const type = {
  label: { fontSize: 11.5, lineHeight: 16 }, // counters, badges, tags (600–700)
  small: { fontSize: 12.5, lineHeight: 18 }, // a row's sub, metadata, time, badges
  section: { fontSize: 13, lineHeight: 18 }, // a section head (600), hints
  body: { fontSize: 14, lineHeight: 21 }, // previews, fields, card bodies, the greeting
  row: { fontSize: 14.5, lineHeight: 20 }, // a row's title (500; 600 in cards with an action)
  lead: { fontSize: 15, lineHeight: 22 }, // messages, buttons
  item: { fontSize: 15.5, lineHeight: 21 }, // a menu item
  title: { fontSize: 17, lineHeight: 24 }, // sheet and empty-state titles, an open screen's title
  display: { fontSize: 28, lineHeight: 34, letterSpacing: -0.84 } // a place's large title (700)
} as const satisfies Record<string, TextStyle>

export const weight = { regular: "400", medium: "500", semibold: "600", bold: "700" } as const satisfies Record<string, TextStyle["fontWeight"]>

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 20, xxl: 24 } as const

// Margins: 16 for lists of cards and inside cards, 20 for a place's title, 24 on the connecting screens.
export const margin = { list: space.l, title: space.xl, card: space.l, connect: space.xxl } as const

export const radius = {
  card: 20,
  sheet: 28, // top corners
  composer: 20,
  menu: 24,
  menuItem: 16,
  empty: 20,
  bubble: 16,
  bubbleTail: 4, // the person's bubble, bottom right
  button: 999, // buttons are pills
  control: 12, // fields, code blocks, wells
  segment: 999,
  round: 999
} as const

export const size = {
  touch: 44, // the smallest target
  button: 50, // main buttons
  cardButton: 40, // a card's buttons
  field: 50,
  top: 56, // a place's top
  backTop: 52, // an open screen's top
  pill: 38, // the menu button
  menuWidth: 262,
  menuItem: 46,
  stepPill: 34,
  send: 36, // the composer's send (its target is 44)
  toolbar: 52, // the browser's bar in control, a diff's pager
  row: 60, // a row in a card
  rowInset: 58, // where a row's divider starts (the text column)
  thumb: 96, // a tab's thumbnail
  picture: 200 // a picture in a message (a square thumbnail; the viewer shows it whole)
} as const

export const face = { xl: 44, l: 34, m: 26, s: 20, xs: 16 } as const
export const logoSize = { connect: 30, menu: 18 } as const
