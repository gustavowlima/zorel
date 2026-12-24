/** Static, token-coloured SVG for empty states. The artwork lives in 320×220 units.
 * Layered edges, translucent light and solid silhouettes stay legible at compact size.
 * No document IDs or external resources: every scene can be repeated on a page. */
export const EMPTY_SCENES = ["chat", "agents", "memory", "agenda", "tasks", "inbox", "projects", "usage", "offline", "browser", "terminal", "settings", "artifacts"] as const
export type EmptyScene = (typeof EMPTY_SCENES)[number]

export const SCENE_BOX = { x: -40, y: -30, w: 400, h: 280 }

const ink = "var(--color-eye)"
const base = "var(--color-illus-1)"
const face = "var(--color-illus-2)"
const raised = "var(--color-illus-3)"
const edge = "var(--color-illus-line-1)"
const muted = "var(--color-illus-line-2)"
const silver = "var(--color-illus-sheet)"
const blue = "var(--color-brand-blue)"
const violet = "var(--color-brand-violet)"
const soft = "var(--color-brand-soft)"
const white = "var(--color-on-accent)"

const rect = (x: number, y: number, w: number, h: number, r: number, fill: string, stroke = "none") =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`
const dot = (x: number, y: number, r: number, fill: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`
const path = (d: string, fill: string, stroke = "none", width = 2) =>
  `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`
const line = (d: string, stroke: string, width = 4) => path(d, "none", stroke, width)
const fade = (opacity: number, art: string) => `<g opacity="${opacity}">${art}</g>`
const move = (transform: string, art: string) => `<g transform="${transform}">${art}</g>`
const bar = (x: number, y: number, w: number, fill = muted, h = 7) => rect(x, y, w, h, h / 2, fill)
const hex = (x: number, y: number, r: number, fill: string) =>
  move(`translate(${x} ${y}) scale(${r / 10})`, `<polygon points="0,-10 8.66,-5 8.66,5 0,10 -8.66,5 -8.66,-5" fill="${fill}"/>`)

const panel = (x: number, y: number, w: number, h: number, fill = face, r = 18) =>
  fade(0.55, rect(x, y + 7, w, h, r, ink)) +
  rect(x, y, w, h, r, fill, edge) +
  fade(0.28, line(`M${x + 2} ${y + r}q0 ${2 - r} ${r - 2} ${2 - r}h${w - 2 * r}`, silver, 2))

const light = (x: number, y: number, r: number, color: string) =>
  fade(0.05, dot(x, y, r, color)) + fade(0.09, dot(x, y, r * 0.72, color))

const windowFrame =
  panel(48, 32, 224, 152, base, 20) +
  path("M49 67V52Q49 33 68 33H252Q271 33 271 52V67Z", raised) +
  line("M49 67H271", edge, 2) +
  [76, 91, 106].map((x) => dot(x, 50, 4, muted)).join("")

const agent = (x: number, y: number, color: string) =>
  move(`translate(${x} ${y})`,
    hex(0, 5, 43, ink) + hex(0, 0, 43, edge) + hex(0, 0, 40, base) +
    fade(0.16, hex(0, 0, 37, color)) +
    line("M-23 13V-13L0-26 23-13V13L0 26", color, 5) +
    line("M-11 7V-6L0-13 11-6V6", soft, 4) +
    hex(0, 1, 5, color))

const slider = (y: number, x: number, color: string) =>
  bar(79, y - 4, 162, ink, 8) + bar(79, y - 4, x - 79, color, 8) +
  dot(x, y + 3, 14, ink) + dot(x, y, 13, color) + dot(x, y, 7, face) +
  fade(0.6, line(`M${x - 6} ${y - 7}q6-5 12 0`, white, 2))

const SCENE_ART: Record<EmptyScene, string> = {
  chat:
    panel(42, 32, 174, 88, raised, 25) +
    path("M65 112L58 137 94 118", raised) +
    bar(67, 59, 110, silver, 9) + bar(67, 80, 73) +
    light(212, 139, 62, blue) +
    path("M143 95H248Q274 95 274 121V145Q274 164 257 169L264 190 229 172H143Q117 172 117 146V121Q117 95 143 95Z", blue) +
    fade(0.35, line("M127 106Q134 98 145 98H246", white, 3)) +
    [169, 195, 221].map((x, i) => fade(0.6 + i * 0.2, hex(x, 134, 8, white))).join(""),

  agents:
    fade(0.7, line("M84 126L160 79 236 126", muted, 3)) +
    [0, 1, 2, 3, 4].map((i) => hex(116 + 22 * i, 153 - 12 * Math.sin(i * Math.PI / 4), 3.5, i < 2 ? violet : blue)).join("") +
    agent(82, 124, violet) + agent(238, 124, blue) +
    light(160, 79, 64, blue) +
    move("translate(160 79) scale(1.16) translate(-160 -79)", agent(160, 79, soft)),

  memory:
    move("rotate(10 166 112)", panel(108, 27, 128, 155, raised, 14)) +
    move("rotate(-7 151 110)",
      panel(81, 35, 145, 155, face, 15) +
      rect(94, 37, 6, 151, 3, edge) +
      path("M171 36H205V98L188 85 171 98Z", violet) +
      fade(0.45, line("M175 39H201", white, 2)) +
      bar(115, 67, 36, soft, 10) +
      bar(115, 113, 87, silver) + bar(115, 132, 72) + bar(115, 151, 49)),

  agenda:
    panel(57, 39, 206, 149, face, 20) +
    path("M58 84V59Q58 40 77 40H243Q262 40 262 59V84Z", raised) +
    fade(0.16, path("M58 84V59Q58 40 77 40H243Q262 40 262 59V84Z", blue)) +
    line("M59 84H261", edge, 2) +
    [100, 220].map((x) => dot(x, 57, 10, ink) + rect(x - 5, 24, 10, 36, 5, soft)).join("") +
    Array.from({ length: 10 }, (_, i) => {
      const x = 89 + (i % 5) * 35.5
      const y = 110 + Math.floor(i / 5) * 42
      return i === 6
        ? light(x, y, 26, blue) + rect(x - 15, y - 15, 30, 30, 9, blue) + hex(x, y, 7, white)
        : rect(x - 10, y - 8, 20, 16, 5, i < 5 ? muted : edge)
    }).join(""),

  tasks:
    move("rotate(-5 160 110)", panel(76, 32, 168, 155, base, 16)) +
    panel(72, 39, 178, 150, face, 16) +
    rect(125, 25, 72, 27, 9, raised, muted) + bar(145, 35, 32, silver, 6) +
    rect(94, 70, 25, 25, 7, blue) + line("M100 82L105 87 114 77", white, 4) +
    bar(133, 79, 87, silver, 8) +
    [110, 150].map((y, i) =>
      rect(94, y, 25, 25, 7, base, muted) + bar(133, y + 9, i ? 64 : 77, muted, 8)
    ).join(""),

  inbox:
    path("M49 101L144 36Q160 25 176 36L271 101V167Q271 186 252 186H68Q49 186 49 167Z", base, edge) +
    panel(85, 43, 150, 114, raised, 12) +
    hex(111, 70, 10, blue) + bar(132, 66, 75, soft) +
    bar(105, 91, 110, silver) + bar(105, 109, 72) +
    path("M49 100L160 157 271 100V166Q271 186 251 186H69Q49 186 49 166Z", face, edge) +
    path("M54 179L139 130Q160 118 181 130L266 179Q261 186 251 186H69Q59 186 54 179Z", raised) +
    line("M54 179L139 130Q160 118 181 130L266 179", muted, 2) +
    light(242, 57, 31, blue) + hex(242, 57, 17, blue) + hex(242, 57, 7, white),

  projects:
    path("M49 67Q49 49 67 49H119Q128 49 134 56L148 71H251Q269 71 269 89V166Q269 184 251 184H67Q49 184 49 166Z", raised, muted) +
    bar(70, 65, 48, violet, 6) +
    move("rotate(8 190 100)", panel(139, 35, 104, 119, base, 10) + bar(155, 54, 50, soft)) +
    move("rotate(-5 161 108)", panel(88, 59, 143, 111, face, 10) + bar(105, 76, 85, silver)) +
    path("M46 111Q44 95 61 95H259Q276 95 274 111L265 170Q263 189 244 189H76Q57 189 55 170Z", raised, edge) +
    fade(0.4, line("M52 101Q55 98 63 98H257", silver, 2)) +
    hex(160, 142, 25, blue) + path("M160 117L182 130 160 142 138 130Z", soft) +
    fade(0.4, path("M160 142L182 130V155L160 167Z", violet)),

  usage:
    panel(50, 34, 220, 151, base, 18) +
    fade(0.65, line("M75 72H245M75 108H245M75 144H245", edge, 2)) +
    [34, 58, 46, 87, 108].map((h, i) => {
      const x = 79 + i * 35
      const color = i === 4 ? blue : i === 3 ? violet : muted
      return rect(x, 161 - h, 22, h, 6, color) + fade(0.45, bar(x + 3, 164 - h, 16, soft, 3))
    }).join("") +
    line("M73 162H247", edge, 3) +
    light(230, 53, 27, blue) + hex(230, 53, 9, soft),

  offline:
    fade(0.7, line("M58 85Q160-9 262 85", edge, 15)) +
    line("M84 112Q160 42 236 112", muted, 15) +
    line("M111 139Q160 93 209 139", silver, 15) +
    hex(160, 168, 13, soft) +
    line("M87 35L235 183", ink, 23) +
    line("M87 35L235 183", violet, 10) +
    fade(0.6, line("M86 32L234 180", soft, 3)),

  browser:
    windowFrame +
    rect(128, 41, 118, 18, 9, base) + bar(140, 48, 63, muted, 4) +
    light(157, 125, 53, blue) +
    dot(157, 125, 39, face) +
    line("M196 125A39 39 0 1 1 118 125A39 39 0 1 1 196 125M118 125H196M157 86C135 105 135 145 157 164C179 145 179 105 157 86Z", soft, 3.5) +
    line("M124 105Q157 118 190 105M124 145Q157 132 190 145", soft, 3) +
    path("M179 129L224 153 204 159 196 179Z", blue, base, 5) +
    line("M183 134L216 152", soft, 2),

  terminal:
    windowFrame +
    rect(60, 77, 200, 96, 12, ink) +
    line("M83 100L104 119 83 138", blue, 8) +
    bar(119, 133, 42, soft, 8) +
    fade(0.18, rect(173, 98, 20, 44, 5, violet)) +
    rect(177, 101, 12, 38, 3, violet),

  settings:
    panel(53, 32, 214, 154, face, 22) +
    slider(68, 186, muted) +
    light(122, 109, 31, blue) +
    slider(109, 122, blue) +
    slider(150, 209, muted),

  artifacts:
    move("rotate(-12 105 120)",
      panel(43, 56, 106, 123, raised, 13) +
      bar(59, 76, 46, violet, 9) + bar(59, 98, 68, silver) +
      bar(59, 115, 57) + bar(59, 132, 67)) +
    move("rotate(12 215 120)",
      panel(171, 56, 106, 123, raised, 13) +
      rect(187, 111, 17, 47, 5, muted) + rect(211, 89, 17, 69, 5, soft) +
      rect(235, 72, 17, 86, 5, blue)) +
    panel(98, 31, 124, 149, face, 15) +
    bar(115, 50, 58, soft, 9) +
    rect(114, 75, 92, 83, 8, base, edge) +
    path("M115 83Q115 76 122 76H198Q205 76 205 83V97H115Z", blue) +
    line("M115 117H205M115 137H205M145 98V157M175 98V157", muted, 2.5) +
    fade(0.32, rect(146, 118, 28, 18, 2, violet))
}

export function sceneMarkup(scene: EmptyScene): string {
  return SCENE_ART[scene]
}
