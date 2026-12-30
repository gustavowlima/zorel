import { dark, agentHues, kindColor } from "@zorel/ui/native-tokens"
// biome-ignore lint/correctness/useReactNativePlatformComponents: DynamicColorIOS is only called behind a Platform.OS check
import { DynamicColorIOS, Platform, type ColorValue, type TextStyle } from "react-native"

export { agentHues, kindColor }
export { radius } from "./radius"

// The shared web palette is dark. In light mode these semantic roles adapt to light surfaces on iPhone.
export const palette = {
  dark: { ...dark, scrim: "rgba(0, 0, 0, 0.45)", scrimTip: "rgba(0, 0, 0, 0.60)" },
  light: {
    ...dark,
    canvas: "#f5f5f6",
    frame: "#ebebed",
    code: "#ebebed",
    field: "#ffffff",
    surface: "#ffffff",
    raised: "#ffffff",
    float: "#ffffff",
    control: "rgba(0, 0, 0, 0.08)",
    controlActive: "rgba(0, 0, 0, 0.16)",
    fill: "rgba(0, 0, 0, 0.09)",
    fillFaint: "rgba(0, 0, 0, 0.05)",
    text: "#19191a",
    secondary: "#363638",
    muted: "#5c5c61",
    dim: "#636367",
    accentText: "#005db8",
    primary: "#16161a",
    onPrimary: "#ffffff",
    now: "#e2502b",
    warning: "#855100",
    success: "#186a40",
    danger: "#b02322",
    border: "rgba(0, 0, 0, 0.09)",
    borderStrong: "rgba(0, 0, 0, 0.18)",
    scrim: "rgba(0, 0, 0, 0.35)",
    scrimTip: "rgba(0, 0, 0, 0.46)"
  }
} as const

// iOS resolves the same semantic styles inside screens and native modals when appearance changes.
export const color = Object.fromEntries(
  (Object.keys(palette.dark) as Array<keyof typeof palette.dark>).map((key) => [
    key,
    Platform.OS === "ios" && palette.light[key] !== palette.dark[key]
      ? DynamicColorIOS({ light: palette.light[key], dark: palette.dark[key] })
      : palette.dark[key]
  ])
) as { readonly [K in keyof typeof palette.dark]: NonNullable<ColorValue> }

// The text cursor is coral. iOS draws it with selectionColor; Android has cursorColor and keeps the selection blue.
export const caret = { selectionColor: Platform.OS === "ios" ? color.now : color.accent, cursorColor: color.now }

// The type scale: size/line height. allowFontScaling (React Native's default) multiplies it by the system's text size.
export const type = {
  label: { fontSize: 12, lineHeight: 16 }, // counters, badges, tags (600–700)
  small: { fontSize: 13, lineHeight: 18 }, // a row's sub, metadata, time, badges
  section: { fontSize: 13, lineHeight: 18 }, // a section head (600), hints
  body: { fontSize: 14, lineHeight: 21 }, // previews, fields, card bodies, the greeting
  row: { fontSize: 14, lineHeight: 21 }, // a row's title (500; 600 in cards with an action)
  lead: { fontSize: 15, lineHeight: 23 }, // section heads, a card's question
  item: { fontSize: 15, lineHeight: 23 }, // a menu item
  title: { fontSize: 17, lineHeight: 24, letterSpacing: -0.3 }, // sheet and empty-state titles, an open screen's title
  display: { fontSize: 28, lineHeight: 34, letterSpacing: -0.6 } // a place's large title (600)
} as const satisfies Record<string, TextStyle>

export const weight = { regular: "400", medium: "500", semibold: "600", bold: "700" } as const satisfies Record<string, TextStyle["fontWeight"]>

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 20, xxl: 24 } as const

// Margins: 16 for lists of cards and inside cards, 20 for a place's title, 24 on the connecting screens.
export const margin = { list: space.l, title: space.xl, card: space.l, connect: space.xxl } as const

export const size = {
  touch: 44, // the smallest target
  button: 44, // main buttons (the desktop's large one)
  cardButton: 40, // a card's buttons
  field: 44,
  top: 56, // a place's top
  backTop: 52, // an open screen's top
  pill: 38, // the menu button
  menuWidth: 262,
  menuItem: 46,
  stepPill: 34,
  send: 36, // the composer's send (its target is 44)
  toolbar: 52, // the browser's bar in control, a diff's pager
  row: 60, // a row in a card
  rowInset: 56, // where a row's divider starts (the text column)
  thumb: 96, // a tab's thumbnail
  picture: 200 // a picture in a message (a square thumbnail; the viewer shows it whole)
} as const

export const face = { xl: 44, l: 36, m: 28, s: 20, xs: 16 } as const
export const logoSize = { connect: 30, menu: 18 } as const
