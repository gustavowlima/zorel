// The phone's tokens: the desktop's palette and the one type scale (11.5 · 12.5 · 14 · 15 · 17 · 26), as the design
// spec for M1–M3 lists them (Shared/zorel/design/celular-m1-m3-spec.md §3). Screens take sizes from here, never
// their own numbers. Dark only until the light theme (out of M1–M3).
import type { TextStyle } from "react-native"

export const color = {
  frame: "#0d0d10", // n0: the composer's bar
  canvas: "#131418", // n2: the screen
  surface: "#1a1b20", // n4: cards, the menu button, back
  raised: "#212228", // n5: sheets, the composer, the person's bubble
  float: "#28292f", // n6: the menu, notices, tips
  text: "#f5f5f7",
  secondary: "#cfd0d8",
  muted: "#95969f", // placeholders on raised surfaces too (dim is 3.94:1 there)
  dim: "#7d7e89",
  accent: "#2a6af0", // the main action, selection and focus only
  onAccent: "#ffffff",
  accentText: "#80aeff", // working
  accentSoft: "rgba(42, 106, 240, 0.16)", // the selected place in the menu
  addSoft: "rgba(98, 207, 155, 0.12)", // a diff's added line (success at 12%)
  delSoft: "rgba(242, 125, 125, 0.12)", // a diff's removed line (danger at 12%)
  warning: "#f0b85a", // waiting on you
  success: "#62cf9b",
  danger: "#f27d7d",
  border: "rgba(215, 218, 240, 0.075)",
  borderStrong: "rgba(215, 218, 240, 0.11)",
  scrim: "rgba(0, 0, 0, 0.45)", // behind the menu and sheets
  scrimTip: "rgba(0, 0, 0, 0.6)", // behind a first-time tip
  eye: "#f6f7fb"
} as const

// The agents' hues: on faces only.
export const agentHues = ["#b6a3f0", "#47c7c7", "#ec93a8", "#9fbe70", "#dd96cd", "#eb9a75"] as const

// The type scale: size/line height. allowFontScaling (React Native's default) multiplies it by the system's text size.
export const type = {
  label: { fontSize: 11.5, lineHeight: 16 }, // counters, badges, section labels (500–700)
  small: { fontSize: 12.5, lineHeight: 18 }, // metadata, time, state, a top bar's subtitle
  body: { fontSize: 14, lineHeight: 21 }, // previews, fields, card bodies, tips
  lead: { fontSize: 15, lineHeight: 23 }, // messages, row and card titles, buttons
  title: { fontSize: 17, lineHeight: 24 }, // sheet and empty-state titles
  display: { fontSize: 26, lineHeight: 32 } // a place's large title, connecting and "All set"
} as const satisfies Record<string, TextStyle>

export const weight = { regular: "400", medium: "500", semibold: "600", bold: "700" } as const satisfies Record<string, TextStyle["fontWeight"]>

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 20, xxl: 24 } as const

// Margins: 20 for titles and lists, 16 inside cards, 24 on the connecting screens.
export const margin = { list: space.xl, card: space.l, connect: space.xxl } as const

export const radius = {
  card: 18,
  sheet: 28, // top corners
  composer: 22,
  menu: 22,
  empty: 20,
  bubble: 20,
  bubbleTail: 6, // the person's bubble, bottom right
  button: 14, // main buttons and menu items
  control: 12, // card buttons and fields
  segment: 10, // a segmented control (its segments 2 less)
  round: 999
} as const

export const size = {
  touch: 44, // the smallest target
  button: 50, // main buttons
  cardButton: 44,
  field: 50,
  top: 56, // a top bar
  pill: 40, // the menu button and back
  menuWidth: 300,
  menuItem: 50,
  stepPill: 34,
  send: 44,
  toolbar: 52, // the browser's bar in control, a diff's pager
  row: 56, // a file's row in Work, a Git action
  thumb: 96, // a tab's thumbnail
  picture: 360 // a picture in the Work reader, before the zoom
} as const

export const face = { xl: 44, l: 34, m: 26, s: 20 } as const
export const logoSize = { connect: 30, menu: 24 } as const

// A hue mixed into the raised tone, so a face stays opaque where faces overlap (the web mixes 26% the same way).
export function mix(hex: string, into: string, amount: number): string {
  const channel = (h: string, i: number) => Number.parseInt(h.slice(1 + i * 2, 3 + i * 2), 16)
  const out = [0, 1, 2].map((i) => Math.round(channel(hex, i) * amount + channel(into, i) * (1 - amount)))
  return `#${out.map((v) => v.toString(16).padStart(2, "0")).join("")}`
}
