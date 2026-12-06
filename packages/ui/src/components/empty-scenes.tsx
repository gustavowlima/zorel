/** The scenes of the empty states: thirteen drawn objects (a chat, a calendar, a plugged-out cable…) in the app's own flat neutrals with
 * the accent for the one live detail, no faces and no drawn text. Each sits on a glow of hexagon "pixels" (white, 2-6% opaque,
 * dense behind the art and scattered outwards). Coordinates are drawn in a 320×220 box inside a 400×280 view box.
 * Every colour is a CSS variable from tokens.css (the `--color-illus-*` scale plus the app's own tokens). The markup is built from
 * constants here, never from user data, so it is set as inner HTML; it has no ids, so any number of copies can share a page. */
export const EMPTY_SCENES = ["chat", "agents", "memory", "agenda", "tasks", "inbox", "projects", "usage", "offline", "browser", "terminal", "settings", "artifacts"] as const
export type EmptyScene = (typeof EMPTY_SCENES)[number]

export const SCENE_BOX = { x: -40, y: -30, w: 400, h: 280 }

/** The palette: the app's tokens where one exists, the illustration scale (`--color-illus-*`) for what only the art needs. */
const K = {
  s1: "var(--color-illus-1)", s2: "var(--color-illus-2)", s3: "var(--color-illus-3)", t1: "var(--color-illus-line-1)", t2: "var(--color-illus-line-2)",
  sheet: "var(--color-illus-sheet)", sheet1: "var(--color-illus-sheet-1)", sheet2: "var(--color-illus-sheet-2)", prong: "var(--color-illus-prong)",
  ln: "var(--color-border-strong)", rule: "var(--color-border)", t3: "var(--color-text-dim)", w: "var(--color-text)",
  shadow: "var(--color-bg-frame)", slot: "var(--color-bg-frame)", term: "var(--color-bg-canvas)",
  ac: "var(--color-accent)", al: "var(--color-accent-text)", at: "var(--color-accent-soft)", on: "var(--color-on-accent)"
}

const rc = (x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string | null, extra = "") =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"${stroke ? ` stroke="${stroke}"` : ""} ${extra}/>`
const cc = (x: number, y: number, r: number, fill: string, extra = "") => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${extra}/>`
const br = (x: number, y: number, w: number, c = K.t1, h = 6, extra = "") => rc(x, y, w, h, h / 2, c, "", extra)
/** A flat card on a flat, offset dark rect (a blurred shadow repainted every frame the glow twinkles; the flat one costs nothing). */
const shadow = (x: number, y: number, w: number, h: number, r: number) => rc(x, y, w, h, r, K.shadow, null, 'opacity=".4"')
const card = (x: number, y: number, w: number, h: number, r = 16, fill = K.s1) => shadow(x + 3, y + 10, w - 6, h - 2, r) + rc(x, y, w, h, r, fill, K.ln)
const pth = (d: string, stroke: string, w = 2, extra = "") => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`
/** The agent's mark in a scene: a ring inside an accent disc. */
const hex = (x: number, y: number, r: number, attrs: string) => `<polygon points="${hexagon(x, y, r)}" ${attrs} stroke-linejoin="round"/>`
const mark = (x: number, y: number, r: number) =>
  hex(x, y, r * 0.9, `fill="${K.ac}" stroke="${K.ac}" stroke-width="${(r * 0.2).toFixed(1)}"`) + hex(x, y, r * 0.5, `fill="none" stroke="${K.on}" stroke-width="${(r * 0.2).toFixed(1)}" stroke-opacity=".92"`)
/** The same hexagon in neutrals: an agent that is not the one acting. */
const ring = (x: number, y: number, r: number) => hex(x, y, r * 0.9, `fill="${K.s3}" stroke="${K.t1}" stroke-width="1.5"`) + hex(x, y, r * 0.42, `fill="none" stroke="${K.t2}" stroke-width="2"`)
const bars = (n: number) => [...Array(n).keys()]

/** A seeded generator (mulberry32): the same scene always gets the same glow. */
const random = (seed: number) => {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const hexagon = (cx: number, cy: number, r: number) =>
  Array.from({ length: 6 }, (_, j) => {
    const t = ((-90 + 60 * j) * Math.PI) / 180
    return `${(cx + Math.cos(t) * r).toFixed(1)},${(cy + Math.sin(t) * r).toFixed(1)}`
  }).join(" ")

const GLOW = { r: 8, cx: 160, cy: 110, rx: 190, ry: 136, opacity: [0.018, 0.03, 0.042, 0.058] }

/** The glow of hexagon pixels on one pointy-top lattice: dense behind the art, dissolving outwards into scattered cells; 12% of the cells twinkle. */
function glow(seed: number) {
  const rn = random(seed)
  const { r: R, cx, cy, rx, ry, opacity } = GLOW
  const w = R * Math.sqrt(3)
  const row = R * 1.5
  let out = ""
  for (let r = -12; r <= 26; r++) {
    for (let c = -14; c <= 32; c++) {
      const x = w * (c + (r % 2 ? 0.5 : 0)) - 6
      const y = row * r - 14
      const d = Math.hypot((x - cx) / rx, (y - cy) / ry)
      if (d >= 1) continue
      const k = Math.min(1, (1 - d) / 0.5)
      if (rn() > Math.pow(k, 1.4) * 0.6) continue
      const level = Math.min(3, Math.floor(k * 4))
      const points = hexagon(x, y, R * 0.93)
      out +=
        rn() < 0.12
          ? `<polygon class="zs-tw" points="${points}" style="--d:${(rn() * 12).toFixed(1)}s;--t:${(5 + rn() * 7).toFixed(1)}s;--m:${((opacity[level] ?? 0) * 2).toFixed(3)}"/>`
          : `<polygon points="${points}" opacity="${opacity[level]}"/>`
    }
  }
  return out
}

/** The wifi arcs, each broken where the slash crosses (a gap of 4.5 from its centre line), so the cut shows whatever the scene sits on. */
const WIFI_ARCS = ["M147.4 52.6A28 28 0 0 1 180 58", "M147 67A18 18 0 0 1 148.2 65.9", "M156.8 61.7A18 18 0 0 1 173 67", "M153 76A9 9 0 0 1 156.1 73.5"]

const calendarDial = (cx: number, cy: number) =>
  bars(12)
    .map((i) => {
      const a = (i * Math.PI) / 6
      const long = i % 3 === 0
      const x = (n: number) => (cx + Math.sin(a) * n).toFixed(1)
      const y = (n: number) => (cy - Math.cos(a) * n).toFixed(1)
      return `<line x1="${x(27)}" y1="${y(27)}" x2="${x(long ? 31 : 29.5)}" y2="${y(long ? 31 : 29.5)}" stroke="${K.t1}" stroke-width="${long ? 2 : 1.2}" stroke-linecap="round"/>`
    })
    .join("")

const SCENE_ART: Record<EmptyScene, string> = {
  chat:
    mark(40, 50, 15) + card(64, 26, 176, 62) + br(80, 42, 124, K.t2, 7) + br(80, 57, 142, K.t1, 7) + br(80, 72, 66, K.ac, 7)
    + rc(118, 100, 180, 46, 16, K.ac) + br(134, 114, 122, K.on, 7, 'opacity=".92"') + br(134, 128, 86, K.on, 7, 'opacity=".6"')
    + card(64, 156, 64, 28, 14) + bars(3).map((i) => cc(82 + i * 14, 170, 3.5, K.t3, `class="zs-dot" style="--d:${i * 0.25}s"`)).join("")
    + card(24, 188, 272, 26, 13, K.s1) + br(40, 198, 92, K.t1, 6) + cc(278, 201, 10, K.ac) + pth("M273 201h10m-4-4 4 4-4 4", K.on, 2),
  agents:
    `<g transform="rotate(-7 82 124)">${card(34, 62, 100, 124, 16, K.s2) + ring(84, 96, 14) + br(60, 126, 48, K.t2, 7) + br(64, 141, 40, K.t1, 6) + rc(58, 158, 52, 16, 8, K.s2)}</g>`
    + `<g transform="rotate(7 238 124)">${card(186, 62, 100, 124, 16, K.s2) + ring(236, 96, 14) + br(212, 126, 48, K.t2, 7) + br(216, 141, 40, K.t1, 6) + rc(210, 158, 52, 16, 8, K.s2)}</g>`
    + card(110, 30, 100, 156, 18) + mark(160, 82, 22) + br(128, 120, 64, K.w, 8, 'opacity=".92"') + br(135, 136, 50, K.t2, 6)
    + rc(128, 154, 64, 20, 10, K.at) + cc(142, 164, 4, K.ac, 'class="zs-pulse"') + br(153, 161, 30, K.al, 6),
  memory:
    card(40, 18, 240, 30, 15, K.s1) + cc(58, 33, 6, "none", `stroke="${K.t3}" stroke-width="2"`) + pth("M63 38l5 5", K.t3, 2) + br(78, 30, 86, K.t1, 6)
    + `<g transform="rotate(-5 94 116)">${card(36, 64, 116, 96, 12, K.s2)
      + br(52, 80, 62, K.w, 7, 'opacity=".9"')
      + br(52, 97, 86, K.t1, 6)
      + br(52, 109, 70, K.t1, 6)
      + br(52, 121, 78, K.t1, 6)}<path d="M128 64v28l7-5 7 5V64z" fill="${K.ac}" transform="rotate(-5 94 116)"/></g>`
    + `<g transform="rotate(4 226 128)">${card(168, 76, 116, 96, 12, K.s2)
      + br(184, 92, 54, K.w, 7, 'opacity=".9"')
      + br(184, 109, 88, K.t1, 6)
      + br(184, 121, 66, K.t1, 6)
      + rc(184, 140, 40, 16, 8, K.at)
      + cc(194, 148, 3.5, K.ac)
      + br(201, 146, 16, K.al, 5)}</g>`
    + pth("M148 128C158 112 162 146 172 130", K.ac, 2.2) + cc(148, 128, 3.8, K.ac) + cc(172, 130, 3.8, K.ac)
    + rc(48, 188, 48, 18, 9, K.s2, K.ln) + rc(102, 188, 62, 18, 9, K.s2, K.ln) + rc(170, 188, 44, 18, 9, K.at) + br(58, 195, 28, K.t2, 5) + br(112, 195, 42, K.t2, 5) + br(180, 195, 24, K.al, 5),
  agenda:
    card(34, 22, 238, 166, 18) + br(54, 40, 70, K.w, 8, 'opacity=".92"') + pth("M232 36l-5 5 5 5", K.t2, 2) + pth("M250 36l5 5-5 5", K.t2, 2)
    + bars(7).map((i) => br(57 + i * 30, 62, 16, K.t1, 4)).join("")
    + bars(4).map((r) => bars(7).map((c) => rc(54 + c * 30, 76 + r * 24, 22, 17, 6, K.s3)).join("")).join("")
    + rc(84, 100, 82, 17, 8.5, K.ac) + br(94, 106, 34, K.on, 5, 'opacity=".85"') + rc(174, 124, 52, 17, 8.5, K.at, K.ac)
    + rc(204, 76, 22, 17, 6, "none", K.ac, 'stroke-width="1.8"') + cc(215, 85, 2.6, K.ac)
    + cc(262, 180, 34, K.shadow, 'opacity=".4"') + cc(262, 170, 34, K.s1, `stroke="${K.ln}"`) + calendarDial(262, 170)
    + pth("M262 170v-17", K.w, 2.6) + pth("M262 170l12 7", K.ac, 2.6) + cc(262, 170, 3.4, K.w),
  tasks:
    card(38, 20, 244, 174, 18) + br(58, 38, 84, K.w, 8, 'opacity=".92"') + rc(222, 32, 40, 18, 9, K.at) + br(232, 38, 20, K.al, 5)
    + bars(2).map((i) => rc(58, 70 + i * 32, 18, 18, 6, K.ac) + pth(`M62.5 ${79 + i * 32}l4 4 7-8`, K.on, 2.2) + br(90, 74 + i * 32, 108 - i * 22, K.t1, 7) + rc(214, 71 + i * 32, 44, 16, 8, K.s2)).join("")
    + rc(58, 134, 18, 18, 6, "none", K.t2, 'stroke-width="1.8"') + br(90, 138, 112, K.t3, 7) + rc(214, 135, 44, 16, 8, K.at) + br(224, 141, 24, K.al, 5)
    + br(58, 170, 204, K.s3, 8) + br(58, 170, 136, K.ac, 8),
  inbox:
    card(34, 36, 238, 150, 18) + br(54, 52, 70, K.w, 8, 'opacity=".92"') + rc(212, 46, 44, 18, 9, K.s2)
    + rc(44, 72, 218, 34, 10, K.at)
    + bars(3).map((i) => { const y = 72 + i * 38; return ring(66, y + 17, 10) + br(86, y + 9, 96, i ? K.t2 : K.w, 6, i ? "" : 'opacity=".9"') + br(86, y + 21, 138, K.t1, 5) + br(220, y + 9, 28, K.t1, 5) }).join("")
    + cc(250, 100, 4, K.ac, 'class="zs-pulse"')
    + cc(264, 50, 23, K.shadow, 'opacity=".4"') + cc(264, 42, 23, K.ac)
    + `<path transform="translate(264 42)" d="M0-10c-5.5 0-8.5 4-8.5 9.5V5l-3 3.5h23L8.5 5V-.5C8.5-6 5.5-10 0-10zM-3 11a3 3 0 006 0z" fill="${K.on}"/>` + cc(275, 29, 4.5, K.w),
  projects:
    `<path d="M44 80a10 10 0 0110-10h46l12 14h104a10 10 0 0110 10v84a10 10 0 01-10 10H54a10 10 0 01-10-10z" fill="${K.s2}" stroke="${K.ln}"/>`
    + `<g transform="rotate(-4 100 100)">${rc(66, 52, 104, 70, 8, K.s3, K.ln) + br(80, 66, 56, K.t3, 6) + br(80, 80, 76, K.t1, 6) + br(80, 94, 50, K.t1, 6)}</g>`
    + `<g transform="rotate(4 190 96)">${rc(130, 44, 108, 76, 8, K.sheet) + br(146, 58, 50, K.sheet1, 6) + br(146, 72, 80, K.sheet2, 6) + br(146, 86, 62, K.sheet2, 6) + br(146, 100, 32, K.ac, 6)}</g>`
    + rc(44, 100, 232, 98, 12, K.s2, K.ln) + pth("M56 101h208", K.rule, 1.2)
    + rc(62, 118, 64, 20, 10, K.at) + cc(75, 128, 4, K.ac) + br(85, 125, 32, K.al, 6) + br(62, 150, 118, K.t2, 7) + br(62, 165, 82, K.t1, 6)
    + bars(3).map((i) => cc(222 + i * 18, 172, 9, [K.t1, K.t2, K.ac][i] as string, `stroke="${K.s3}" stroke-width="2"`)).join(""),
  usage:
    card(28, 22, 172, 152, 16) + br(46, 38, 64, K.w, 7, 'opacity=".9"') + br(46, 52, 40, K.t1, 5)
    + [30, 46, 38, 62, 52, 74, 92].map((h, i) => rc(46 + i * 20, 152 - h, 13, h, 4, i === 6 ? K.ac : K.s3)).join("")
    + pth("M52 112L72 100 92 106 112 88 132 94 152 76 172 58", K.al, 2, 'opacity=".75"') + [[52, 112], [92, 106], [132, 94], [172, 58]].map(([x, y]) => cc(x as number, y as number, 3, K.al)).join("")
    + rc(150, 32, 56, 20, 10, K.w) + br(160, 39, 36, K.sheet1, 6)
    + card(190, 98, 102, 96, 16) + cc(241, 145, 26, "none", `stroke="${K.s3}" stroke-width="10"`)
    + cc(241, 145, 26, "none", `stroke="${K.ac}" stroke-width="10" stroke-linecap="round" stroke-dasharray="104 164" transform="rotate(-90 241 145)"`)
    + br(229, 138, 24, K.w, 6, 'opacity=".9"') + br(233, 150, 16, K.t2, 5),
  offline:
    WIFI_ARCS.map((d) => pth(d, K.t2, 4)).join("") + cc(160, 86, 3.4, K.t2) + pth("M134 46l52 50", K.t3, 2.4)
    + pth("M-10 160C40 160 48 130 84 130", K.ln, 13) + pth("M-10 160C40 160 48 130 84 130", K.s2, 9)
    + shadow(84, 120, 44, 36, 10) + rc(80, 110, 52, 40, 10, K.s2, K.ln) + rc(132, 118, 20, 7, 3, K.prong) + rc(132, 135, 20, 7, 3, K.prong) + cc(94, 130, 3.6, K.ac, 'class="zs-pulse"')
    + pth("M330 108C282 108 284 128 252 128", K.ln, 13) + pth("M330 108C282 108 284 128 252 128", K.s2, 9)
    + shadow(210, 110, 40, 52, 12) + rc(206, 100, 48, 56, 12, K.s2, K.ln) + rc(212, 118, 20, 7, 3, K.slot) + rc(212, 135, 20, 7, 3, K.slot)
    + `<g class="zs-spark">${pth("M160 128l6-9 5 13 6-11 5 8", K.ac, 2.4) + cc(172, 108, 2, K.al) + cc(182, 146, 2, K.al)}</g>`,
  browser:
    card(22, 16, 276, 182, 14, K.s1) + `<path d="M22 30a14 14 0 0114-14h248a14 14 0 0114 14v22H22z" fill="${K.s2}"/>`
    + cc(40, 34, 4, K.t1) + cc(54, 34, 4, K.t1) + cc(68, 34, 4, K.ac) + rc(86, 24, 76, 24, 8, K.s1) + br(98, 33, 40, K.t2, 6) + br(178, 35, 34, K.t1, 5)
    + rc(34, 58, 252, 22, 11, K.s1, K.ln) + cc(48, 69, 3, K.t3) + br(60, 66, 124, K.t1, 6)
    + rc(34, 90, 252, 56, 12, K.s2, K.ln) + br(50, 104, 112, K.w, 9, 'opacity=".92"') + br(50, 121, 82, K.t2, 6) + rc(216, 108, 54, 20, 10, K.ac) + br(226, 115, 34, K.on, 6, 'opacity=".9"')
    + bars(3).map((i) => rc(34 + i * 86, 154, 80, 36, 10, K.s2) + br(44 + i * 86, 163, 44, K.t2, 6) + br(44 + i * 86, 175, 30, K.t1, 5)).join("")
    + `<path transform="translate(236 140)" d="M0 0L0 17L4.5 12.5L7.5 19.5L10.5 18L7.5 11.5L13.5 11.5Z" fill="${K.w}" stroke="${K.shadow}" stroke-width="1.4" stroke-linejoin="round"/>`,
  terminal:
    card(22, 22, 276, 176, 14, K.term) + `<path d="M22 36a14 14 0 0114-14h248a14 14 0 0114 14v14H22z" fill="${K.s1}"/>` + cc(40, 36, 4, K.t1) + cc(54, 36, 4, K.t1)
    + cc(68, 36, 4, K.t1) + br(130, 33, 60, K.t1, 6)
    + pth("M38 70l6 5-6 5", K.ac, 2.4) + br(54, 72, 116, K.t3, 7)
    + [[96, 164, 0], [110, 124, 0.5], [124, 190, 1]].map(([y, w, d]) => br(38, y as number, w as number, K.t1, 6, `class="zs-line" style="--d:${d}s"`)).join("")
    + `<g class="zs-line" style="--d:1.6s">${pth("M38 148l4 4 7-8", K.ac, 2.2) + br(58, 146, 94, K.al, 6)}</g>`
    + pth("M38 172l6 5-6 5", K.ac, 2.4) + rc(54, 170, 8, 14, 2, K.ac, "", 'class="zs-blink"'),
  settings:
    card(34, 18, 252, 178, 18) + br(54, 36, 82, K.w, 8, 'opacity=".92"')
    + [[64, 1], [100, 0], [136, 1]].map(([y, on]) => br(54, y as number, 96, K.t3, 7) + br(54, (y as number) + 14, 128, K.t1, 5) + rc(228, (y as number) - 2, 40, 22, 11, on ? K.ac : K.s3) + cc(on ? 257 : 239, (y as number) + 9, 8, on ? K.w : K.t3)).join("")
    + br(54, 176, 170, K.s3, 6) + br(54, 176, 108, K.ac, 6) + cc(162, 179, 8, K.w, `stroke="${K.ac}" stroke-width="2"`),
  artifacts:
    card(24, 28, 128, 150, 16) + rc(36, 40, 104, 66, 10, K.s2, K.ln) + br(46, 54, 60, K.w, 7, 'opacity=".9"') + br(46, 70, 84, K.t1, 5) + br(46, 82, 70, K.t1, 5) + br(36, 120, 80, K.t3, 7) + br(36, 136, 52, K.t1, 5)
    + card(168, 20, 128, 84, 16) + bars(3).map((r) => bars(4).map((c) => rc(180 + c * 26, 34 + r * 20, 22, 14, 4, r === 0 ? K.at : K.s3, r === 0 ? K.ac : null)).join("")).join("")
    + card(168, 116, 128, 80, 16) + br(182, 130, 50, K.w, 7, 'opacity=".9"') + rc(182, 146, 44, 34, 8, K.at, K.ac) + rc(236, 150, 46, 30, 8, K.s3, K.ln) + pth("M226 160h10", K.al, 2)
    + `<path transform="translate(262 168)" d="M0 0L0 17L4.5 12.5L7.5 19.5L10.5 18L7.5 11.5L13.5 11.5Z" fill="${K.w}" stroke="${K.shadow}" stroke-width="1.4" stroke-linejoin="round"/>`
}

const markups = new Map<EmptyScene, string>()

/** The scene's inner SVG, built once per scene (the glow alone is ~150 polygons) and shared by every EmptyState that shows it. */
export function sceneMarkup(scene: EmptyScene): string {
  let markup = markups.get(scene)
  if (markup === undefined) {
    const seed = (EMPTY_SCENES.indexOf(scene) + 1) * 97 + 13
    markup = `<g fill="${K.on}">${glow(seed)}</g>${SCENE_ART[scene]}`
    markups.set(scene, markup)
  }
  return markup
}
