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

const SCENE_ART: Record<EmptyScene, string> = {
  chat: card(60, 40, 180, 70) + bar(80, 62, 120, K.t1) + bar(80, 80, 76, K.t1) + rc(150, 126, 110, 44, 22, K.ac),
  agents: card(70, 38, 120, 128, K.s2) + card(130, 62, 120, 128) + cc(190, 106, 18, K.ac) + bar(158, 140, 64, K.t1) + bar(158, 158, 40, K.t1),
  memory: card(86, 44, 120, 140, K.s2) + card(114, 30, 120, 140) + `<path d="M196 30v36l10-7 10 7V30z" fill="${K.ac}"/>` + bar(132, 92, 84, K.t1) + bar(132, 112, 60, K.t1) + bar(132, 132, 72, K.t1),
  agenda: card(80, 34, 160, 150) + `<path d="M80 52a18 18 0 0 1 18-18h124a18 18 0 0 1 18 18v22H80z" fill="${K.s3}"/>` + cc(160, 126, 24, K.ac),
  tasks: card(70, 36, 180, 148) + rc(94, 66, 24, 24, 8, K.ac) + line("M100 78l5 5 8-9", K.on, 2.6) + bar(134, 72, 90, K.t1) + cc(106, 130, 11, K.s3) + bar(134, 126, 70, K.t1),
  inbox: card(72, 56, 176, 120) + line("M72 80l88 46 88-46", K.t1, 3) + cc(240, 52, 14, K.ac),
  projects: `<path d="M64 76a12 12 0 0 1 12-12h50l14 16h104a12 12 0 0 1 12 12v78a12 12 0 0 1-12 12H76a12 12 0 0 1-12-12z" fill="${K.s2}" stroke="${K.ln}"/>` + rc(64, 96, 192, 94, 14, K.s1, K.ln) + bar(88, 122, 80, K.t1) + rc(88, 146, 44, 20, 10, K.ac),
  usage: card(70, 36, 180, 148) + rc(100, 118, 28, 40, 8, K.s3) + rc(146, 94, 28, 64, 8, K.s3) + rc(192, 66, 28, 92, 8, K.ac),
  offline: cc(160, 110, 74, K.s2) + cc(160, 132, 5, K.t2) + WIFI.map((d) => line(d, K.t2, 6)).join("") + line("M122 72L198 148", K.s2, 14) + line("M122 72L198 148", K.ac, 5),
  browser: card(60, 36, 200, 148) + `<path d="M60 54a18 18 0 0 1 18-18h164a18 18 0 0 1 18 18v20H60z" fill="${K.s3}"/>` + rc(84, 46, 100, 18, 9, K.s1) + rc(84, 98, 152, 62, 12, K.s2) + rc(100, 114, 56, 30, 8, K.ac),
  terminal: card(60, 36, 200, 148, K.term) + line("M92 86l16 14-16 14", K.ac, 4) + bar(124, 96, 80, K.t1) + bar(92, 134, 56, K.t1),
  settings: card(60, 36, 200, 148) + bar(90, 80, 140, K.s3, 10) + bar(90, 80, 84, K.ac, 10) + cc(174, 85, 11, K.t2) + bar(90, 130, 140, K.s3, 10) + cc(112, 135, 11, K.t2),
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
