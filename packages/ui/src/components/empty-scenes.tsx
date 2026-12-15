/** The scenes of the empty states: thirteen clean drawings (a chat, a calendar, a plugged-out wifi…), each at most two surfaces and one
 * accent detail, in the app's own flat neutrals. No faces, no drawn text, no background pattern, no motion. Coordinates are drawn in a
 * 320×220 box inside a 400×280 view box (centre 160,110). Every colour is a CSS variable from tokens.css (the `--color-illus-*` scale plus
 * the app's own tokens). The markup is built from constants here, never from user data, so it is set as inner HTML; it has no ids, so any
 * number of copies can share a page. */
export const EMPTY_SCENES = ["chat", "agents", "memory", "agenda", "tasks", "inbox", "projects", "usage", "offline", "browser", "terminal", "settings", "artifacts"] as const
export type EmptyScene = (typeof EMPTY_SCENES)[number]

export const SCENE_BOX = { x: -40, y: -30, w: 400, h: 280 }

const K = {
  s1: "var(--color-illus-1)", s2: "var(--color-illus-2)", s3: "var(--color-illus-3)", t1: "var(--color-illus-line-1)", t2: "var(--color-illus-line-2)",
  ln: "var(--color-border)", term: "var(--color-bg-canvas)", ac: "var(--color-accent)", on: "var(--color-on-accent)"
}

const rc = (x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"${stroke ? ` stroke="${stroke}"` : ""}/>`
const cc = (x: number, y: number, r: number, fill: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`
const bar = (x: number, y: number, w: number, c = K.t1, h = 8) => rc(x, y, w, h, h / 2, c)
const card = (x: number, y: number, w: number, h: number, fill = K.s1) => rc(x, y, w, h, 18, fill, K.ln)
const line = (d: string, stroke: string, w = 3) => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`

/** The wifi arcs, centred on (160,132). */
const WIFI = ["M149.7 119.7A16 16 0 0 1 170.3 119.7", "M140.7 109A30 30 0 0 1 179.3 109", "M131.7 98.3A44 44 0 0 1 188.3 98.3"]

/** The grid of an agenda: `cols` x `rows` day cells, the one at `hot` in the accent. */
const DAYS = (x: number, y: number, cols: number, rows: number, hot: number): string =>
  Array.from({ length: cols * rows }, (_, i) => rc(x + (i % cols) * 38, y + Math.floor(i / cols) * 33, 28, 23, 7, i === hot ? K.ac : K.s2)).join("")
/** A checklist row: a box (ticked in the accent when `done`) and a line of text. */
const CHECK = (x: number, y: number, done: boolean, w: number): string =>
  (done ? rc(x, y, 24, 24, 8, K.ac) + line(`M${x + 6} ${y + 12}l5 5 8-9`, K.on, 2.6) : rc(x, y, 24, 24, 8, K.s1, K.t2)) + bar(x + 40, y + 8, w, done ? K.t2 : K.t1)
/** A slider: a track, its filled part and a knob. */
const SLIDER = (y: number, fill: number, accent: boolean): string => bar(88, y, 144, K.s3, 10) + bar(88, y, fill, accent ? K.ac : K.t2, 10) + cc(88 + fill, y + 5, 12, accent ? K.ac : K.t1)

const SCENE_ART: Record<EmptyScene, string> = {
  chat: rc(52, 38, 160, 66, 24, K.s1, K.ln) + bar(74, 60, 112, K.t1) + bar(74, 78, 70, K.t1) + rc(108, 118, 160, 60, 24, K.ac) + bar(130, 138, 108, K.on, 8) + bar(130, 156, 64, K.on, 8),
  agents:
    [0, 1, 2].map((n) => {
      const x = 90 + n * 70
      const mid = n === 1
      return cc(x, 92, 34, mid ? K.s1 : K.s2) + `<circle cx="${x}" cy="92" r="34" fill="none" stroke="${K.ln}" stroke-width="1.5"/>` + `<circle cx="${x}" cy="92" r="13" fill="none" stroke="${mid ? K.ac : K.t2}" stroke-width="6"/>` + bar(x - 22, 148, 44, mid ? K.t2 : K.t1, 8) + bar(x - 14, 166, 28, K.t1, 8)
    }).join(""),
  memory: card(100, 28, 128, 144, K.s2) + card(78, 46, 128, 144, K.s1) + `<path d="M178 46v38l10-7 10 7V46z" fill="${K.ac}"/>` + bar(98, 100, 84, K.t1) + bar(98, 120, 62, K.t1) + bar(98, 140, 74, K.t1) + bar(98, 160, 50, K.t1),
  agenda: card(66, 40, 188, 148) + `<path d="M66 58a18 18 0 0 1 18-18h152a18 18 0 0 1 18 18v24H66z" fill="${K.s3}"/>` + rc(104, 26, 12, 26, 6, K.t2) + rc(204, 26, 12, 26, 6, K.t2) + DAYS(86, 96, 4, 3, 5),
  tasks: card(62, 34, 196, 152) + CHECK(86, 58, true, 90) + CHECK(86, 100, false, 76) + CHECK(86, 142, false, 100),
  inbox: rc(96, 44, 128, 78, 10, K.s2) + bar(114, 62, 70, K.t2, 8) + bar(114, 80, 92, K.t1, 8) + card(58, 84, 204, 100) + line("M58 100l102 52 102-52", K.t1, 3) + cc(252, 84, 16, K.ac),
  projects: `<path d="M60 70a12 12 0 0 1 12-12h52l14 16h110a12 12 0 0 1 12 12v84a12 12 0 0 1-12 12H72a12 12 0 0 1-12-12z" fill="${K.s2}" stroke="${K.ln}"/>` + rc(150, 62, 64, 70, 8, K.s1, K.ln) + rc(176, 50, 64, 70, 8, K.s3) + rc(60, 98, 200, 92, 16, K.s1, K.ln) + bar(84, 126, 84, K.t1) + rc(84, 150, 46, 20, 10, K.ac),
  usage: card(60, 32, 200, 156) + line("M84 76h152M84 108h152M84 140h152", K.ln, 1.5) + rc(94, 118, 28, 40, 8, K.s3) + rc(138, 92, 28, 66, 8, K.s3) + rc(182, 58, 28, 100, 8, K.ac) + bar(84, 166, 152, K.s2, 4),
  offline: cc(160, 110, 74, K.s2) + cc(160, 132, 5, K.t2) + WIFI.map((d) => line(d, K.t2, 6)).join("") + line("M122 72L198 148", K.s2, 14) + line("M122 72L198 148", K.ac, 5),
  browser: card(60, 36, 200, 148) + `<path d="M60 54a18 18 0 0 1 18-18h164a18 18 0 0 1 18 18v20H60z" fill="${K.s3}"/>` + rc(84, 46, 100, 18, 9, K.s1) + rc(84, 98, 152, 62, 12, K.s2) + rc(100, 114, 56, 30, 8, K.ac),
  terminal: card(60, 36, 200, 148, K.term) + line("M92 86l16 14-16 14", K.ac, 4) + bar(124, 96, 80, K.t1) + bar(92, 134, 56, K.t1),
  settings: card(60, 34, 200, 152) + SLIDER(70, 96, false) + SLIDER(106, 48, true) + SLIDER(142, 120, false),
  artifacts:
    card(46, 66, 96, 112, K.s2) + bar(62, 88, 44, K.t2, 10) + bar(62, 106, 64) + bar(62, 122, 50) + bar(62, 138, 58) +
    card(178, 66, 96, 112, K.s2) + rc(192, 88, 20, 62, 7, K.s3) + rc(218, 88, 20, 40, 7, K.s3) + rc(244, 88, 18, 76, 7, K.s3) +
    card(100, 38, 120, 144) + bar(120, 60, 50, K.t2, 10) +
    rc(120, 82, 80, 58, 10, K.s2, K.ln) + line("M147 82v58M174 82v58M120 111h80", K.ln, 1.5) + bar(120, 154, 62) +
    cc(216, 40, 20, K.ac) + `<circle cx="216" cy="40" r="7" fill="none" stroke="${K.on}" stroke-width="3"/>`
}

const markups = new Map<EmptyScene, string>()

/** The scene's inner SVG, built once per scene and shared by every EmptyState that shows it. */
export function sceneMarkup(scene: EmptyScene): string {
  let markup = markups.get(scene)
  if (markup === undefined) {
    markup = SCENE_ART[scene]
    markups.set(scene, markup)
  }
  return markup
}
