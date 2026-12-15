import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import * as Y from "yjs"
import {
  alignBoard, applyOps, applyStyle, type Board, type BoardElement, colorsUsed, emptyBoard, flattenPath, headShape, HEADS, inkFor, isCustomColor, luminance,
  normalizeCustomColor, outline, parseBoard, parseColor, pathToSvg, restackOrder, routeBoard, serialize, SHAPES, SHAPE_KINDS, STYLE_ENUMS, swatchOf, toSvg
} from "./index.ts"
import { readBoard, restack, writeBoard } from "./yjs.ts"
import { demo, ids, run } from "./test-helpers.ts"

const FIX = new URL("../fixtures/v1/", import.meta.url).pathname
const el = (o: Partial<BoardElement> & { id: string; type: BoardElement["type"] }): BoardElement =>
  ({ x: 0, y: 0, w: 100, h: 60, rotation: 0, frameId: null, style: { color: "default" }, text: "", ...o })

describe("v1 fixtures", () => {
  for (const f of readdirSync(FIX).filter((n) => n.endsWith(".json"))) {
    test(`${f} round-trips byte-identical and exports deterministically`, () => {
      const raw = readFileSync(FIX + f, "utf8")
      const parsed = parseBoard(raw)
      expect(parsed.readOnly).toBe(false)
      expect(serialize(parsed.board)).toBe(raw)
      expect(toSvg(parsed.board)).toBe(toSvg(parseBoard(raw).board))
      // through Yjs too
      const doc = new Y.Doc()
      writeBoard(doc, emptyBoard(), parsed.board)
      expect(serialize(readBoard(doc))).toBe(raw)
    })
  }
})

describe("style model v1.1 in json", () => {
  const rich: Board = { background: "default", elements: [
    el({ id: "a", type: "rect", shape: "hexagon", style: { color: "#abc", stroke: "red", strokeWidth: "bold", strokeStyle: "dashed", fill: "subtle", corner: "sharp", fontSize: "l", textAlign: "left", font: "serif", weight: "bold", textColor: "#F00", fontPx: 24 }, locked: "all", groupId: "g", noteSize: "wide" }),
    el({ id: "b", type: "arrow", from: { shape: "a", side: "right" }, to: { x: 1, y: 2 }, route: "curved", startHead: "dot", endHead: "none", bend: 0.25, labelAt: 0.75 })
  ] }
  test("fixed key order, round trip", () => {
    const s = serialize(rich)
    expect(s).toContain('"style":{"color":"#aabbcc","stroke":"red","strokeWidth":"bold","strokeStyle":"dashed","fill":"subtle","corner":"sharp","fontSize":"l","textAlign":"left","font":"serif","weight":"bold","textColor":"#ff0000","fontPx":24}')
    expect(s).toContain('"shape":"hexagon","locked":"all","groupId":"g","noteSize":"wide"')
    expect(s).toContain('"route":"curved","startHead":"dot","endHead":"none","bend":0.25,"labelAt":0.75')
    expect(serialize(parseBoard(s).board)).toBe(s)
  })
  test("defaults are omitted, unknown values dropped, unknown keys ignored, bad colour falls back", () => {
    const raw = { format: "zorel-board", version: 1, background: "default", elements: [{
      id: "n", type: "note", x: 0, y: 0, w: 1, h: 1, rotation: 0, frameId: null, text: "",
      style: { color: "#zzz", strokeStyle: "none", fill: "solid", fontSize: "huge", bold: "yes", textAlign: "center", extra: 1 }, route: "elbow", future: true, noteSize: "card"
    }] }
    const e = parseBoard(raw).board.elements[0]!
    expect(e.style).toEqual({ color: "default" })
    expect(e.route).toBe("elbow") // accepted anywhere, ignored by non-arrows
    expect("future" in e).toBe(false)
    expect(e.noteSize).toBeUndefined()
  })
})

describe("text style fields", () => {
  const board = (style: Record<string, unknown>, type = "note"): unknown => ({ format: "zorel-board", version: 1, background: "default", elements: [{ id: "n", type, x: 0, y: 0, w: 1, h: 1, rotation: 0, frameId: null, text: "t", style: { color: "default", ...style } }] })
  test("a v1 bold:true reads as weight bold and re-saves as weight; bold:false and unstyled boards are unchanged", () => {
    const old = parseBoard(board({ bold: true, fontSize: "l" })).board
    expect(old.elements[0]!.style).toEqual({ color: "default", fontSize: "l", weight: "bold" })
    expect(serialize(old)).toContain('"style":{"color":"default","fontSize":"l","weight":"bold"}')
    expect(parseBoard(board({ bold: false })).board.elements[0]!.style).toEqual({ color: "default" })
    const plain = serialize(parseBoard(board({ fontSize: "m" })).board)
    expect(serialize(parseBoard(plain).board)).toBe(plain)
  })
  test("an explicit weight wins over a stale bold", () => {
    expect(parseBoard(board({ bold: true, weight: "regular" })).board.elements[0]!.style.weight).toBe("regular")
  })
  test("defaults are per type: note and shape are medium, text regular, frame bold", () => {
    expect(parseBoard(board({ weight: "medium" })).board.elements[0]!.style).toEqual({ color: "default" })
    expect(parseBoard(board({ weight: "regular" })).board.elements[0]!.style).toEqual({ color: "default", weight: "regular" })
    expect(parseBoard(board({ weight: "regular" }, "text")).board.elements[0]!.style).toEqual({ color: "default" })
    expect(parseBoard(board({ weight: "bold" }, "frame")).board.elements[0]!.style).toEqual({ color: "default" })
  })
  test("validators: font enum, textColor id or hex or auto, fontPx integer 8..200", () => {
    const s = (style: Record<string, unknown>) => parseBoard(board(style)).board.elements[0]!.style
    expect(s({ font: "mono", textColor: "red", fontPx: 8 })).toEqual({ color: "default", font: "mono", textColor: "red", fontPx: 8 })
    expect(s({ textColor: "#ABC", fontPx: 200 })).toEqual({ color: "default", textColor: "#aabbcc", fontPx: 200 })
    expect(s({ font: "comic", textColor: "auto", fontPx: 7 })).toEqual({ color: "default" })
    expect(s({ fontPx: 201 })).toEqual({ color: "default" })
    expect(s({ fontPx: 12.5 })).toEqual({ color: "default" })
    expect(s({ textColor: 5 })).toEqual({ color: "default" })
  })
  test("ops set the new fields, bold is the short form of weight, bad values answer with codes", () => {
    const b = run(emptyBoard(), [{ op: "add", type: "note", text: "Hi", font: "hand", weight: "regular", textColor: "#00f", fontPx: 32 }], ids("x"))
    expect(b.elements[0]!.style).toMatchObject({ font: "hand", weight: "regular", textColor: "#0000ff", fontPx: 32 })
    expect(outline(b)).toContain("{hand,regular,text:#0000ff,32px}")
    const c = run(b, [{ op: "update", id: "n1", bold: true }])
    expect(c.elements[0]!.style.weight).toBe("bold")
    expect(run(c, [{ op: "update", id: "n1", bold: false }]).elements[0]!.style.weight).toBeUndefined()
    expect(applyOps(b, [{ op: "update", id: "n1", font: "comic" }])).toMatchObject({ ok: false, error: { code: "bad_op", message: expect.stringContaining("sans|serif|mono|hand") } })
    expect(applyOps(b, [{ op: "update", id: "n1", fontPx: 4 }])).toMatchObject({ ok: false, error: { code: "bad_op" } })
    expect(applyOps(b, [{ op: "update", id: "n1", textColor: "chartreuse" }])).toMatchObject({ ok: false, error: { code: "unknown_color" } })
  })
  test("svg export uses family, weight, size and colour", () => {
    const b = run(emptyBoard(), [{ op: "add", type: "text", text: "Hi", font: "mono", weight: "bold", textColor: "#ff0000", fontPx: 30 }], ids("x"))
    const svg = toSvg(b)
    expect(svg).toContain('font-size="30"')
    expect(svg).toContain('font-weight="700"')
    expect(svg).toContain("monospace")
    expect(svg).toContain('fill="#ff0000"')
  })
})

describe("custom colours", () => {
  test("normalise and parse", () => {
    expect(normalizeCustomColor("#ABC")).toBe("#aabbcc")
    expect(normalizeCustomColor("#A1B2C3")).toBe("#a1b2c3")
    for (const bad of ["#ABCD", "#12345678", "abc", "red", "#gg0000", 5, null]) expect(normalizeCustomColor(bad)).toBeNull()
    expect(isCustomColor("#aabbcc")).toBe(true)
    expect(isCustomColor("#AABBCC")).toBe(false)
    expect(parseColor("blue")).toEqual({ kind: "id", id: "blue" })
    expect(parseColor("#F00")).toEqual({ kind: "custom", hex: "#ff0000" })
    expect(parseColor("#zz")).toBeNull()
  })
  test("ink picks the readable side by WCAG luminance", () => {
    expect(luminance("#ffffff")).toBeCloseTo(1)
    expect(luminance("#000000")).toBeCloseTo(0)
    expect(inkFor("#000000")).toBe("#ffffff")
    expect(inkFor("#ffe680")).toBe("#1b1c22")
    expect(inkFor("#1a237e")).toBe("#ffffff")
    expect(inkFor("blue")).toBe(swatchOf("blue").ink)
  })
  test("custom colours survive json and yjs, invalid ones read as default, svg uses the hex", () => {
    const b: Board = { background: "default", elements: [el({ id: "a", type: "rect", style: { color: "#12AB34", stroke: "#FFF" } })] }
    const read = parseBoard(serialize(b)).board
    expect(read.elements[0]!.style).toEqual({ color: "#12ab34", stroke: "#ffffff" })
    const doc = new Y.Doc()
    writeBoard(doc, emptyBoard(), read)
    expect(readBoard(doc)).toEqual(read)
    expect(toSvg(read)).toContain('fill="#12ab34"')
    expect(toSvg(read)).toContain('stroke="#ffffff"')
  })
  test("colorsUsed: distinct, by use then recency, without default/auto", () => {
    const b: Board = { background: "default", elements: [
      el({ id: "1", type: "rect", style: { color: "#ff0000" } }), el({ id: "2", type: "note", style: { color: "yellow" } }),
      el({ id: "3", type: "rect", style: { color: "#ff0000", stroke: "auto" } }), el({ id: "4", type: "rect", style: { color: "default" } }), el({ id: "5", type: "rect", style: { color: "blue" } })
    ] }
    expect(colorsUsed(b)).toEqual(["#ff0000", "blue", "yellow"])
  })
})

describe("enums and shapes", () => {
  test("every enum is non-empty and shapes cover SHAPE_KINDS", () => {
    for (const v of Object.values(STYLE_ENUMS)) expect(v.length).toBeGreaterThan(1)
    expect(Object.keys(SHAPES).sort()).toEqual([...SHAPE_KINDS].sort())
    expect(SHAPE_KINDS).toHaveLength(13)
  })
  test("paths stay in their box, contain their centre, and render to svg", () => {
    for (const k of SHAPE_KINDS) {
      const def = SHAPES[k]
      const pts = flattenPath(def.path(200, 100, 8)).flat()
      for (const p of pts) { expect(p.x).toBeGreaterThanOrEqual(-0.01); expect(p.x).toBeLessThanOrEqual(200.01); expect(p.y).toBeGreaterThanOrEqual(-0.01); expect(p.y).toBeLessThanOrEqual(100.01) }
      expect(def.contains(100, k === "triangle-down" ? 25 : 60, 200, 100)).toBe(true)
      expect(def.contains(-5, -5, 200, 100)).toBe(false)
      expect(pathToSvg(def.path(200, 100, 8), 10, 20)).toStartWith("M")
    }
  })
  test("heads are shapes, none is nothing", () => {
    expect(headShape("none", { x: 0, y: 0 }, { x: 1, y: 0 }, 12)).toBeNull()
    for (const h of HEADS.filter((x) => x !== "none")) expect(headShape(h, { x: 10, y: 10 }, { x: 1, y: 0 }, 12)!.path.length).toBeGreaterThan(1)
    expect(headShape("arrow", { x: 0, y: 0 }, { x: 1, y: 0 }, 10)!.path[1]).toEqual(["L", -10, -5])
  })
})

describe("ops: style, shapes, connectors, group, lock, align", () => {
  test("a styled shape and its outline", () => {
    const b = run(emptyBoard(), [{ op: "add", type: "shape", text: "Go", shape: "hexagon", color: "#00f", strokeStyle: "dashed", bold: true }], ids("x"))
    expect(b.elements[0]).toMatchObject({ type: "rect", shape: "hexagon", style: { color: "#0000ff", strokeStyle: "dashed", weight: "bold" } })
    expect(outline(b)).toContain('s1 shape:hexagon(#0000ff,dashed){bold} "Go"')
  })
  test("bad enum value lists the valid ones; unsupported fields are refused", () => {
    expect(applyOps(demo(), [{ op: "update", id: "n1", fontSize: "xxl" }])).toMatchObject({ ok: false, error: { code: "bad_op", message: expect.stringContaining("auto|s|m|l|xl") } })
    expect(applyOps(demo(), [{ op: "update", id: "n1", strokeWidth: "bold" }])).toMatchObject({ ok: false, error: { code: "bad_op" } })
    expect(applyOps(demo(), [{ op: "add", type: "note", text: "x", shape: "hexagon" }])).toMatchObject({ ok: false, error: { code: "bad_op" } })
  })
  test("connect makes an elbow with an arrow head and takes style fields", () => {
    const b = run(demo(), [{ op: "connect", from: "n2", to: "n3", route: "curved", endHead: "dot", color: "red", strokeWidth: "bold", toSide: "top" }])
    const a = b.elements.at(-1)!
    expect(a).toMatchObject({ route: "curved", endHead: "dot", style: { color: "red", strokeWidth: "bold" }, to: { side: "top" } })
    expect(outline(b)).toContain("a2: n2 -> n3 curved (end:dot, red, bold)")
    const plain = run(demo(), [{ op: "connect", from: "n2", to: "n3", route: "straight", endHead: "open" }]).elements.at(-1)!
    expect(plain.route).toBeUndefined()
    expect(plain.endHead).toBeUndefined()
  })
  test("a note's author: set on add, kept by json, in the outline, removed with an empty update, never on other types", () => {
    const b = run(demo(), [{ op: "add", type: "note", text: "hi", author: "Ana" }])
    const note = b.elements.find((e) => e.type === "note" && e.author)!
    expect(note.author).toBe("Ana")
    expect(outline(b)).toContain('"hi" by "Ana"')
    expect(parseBoard(serialize(b)).board.elements.find((e) => e.id === note.id)?.author).toBe("Ana")
    expect(run(b, [{ op: "update", id: "n3", author: "" }]).elements.find((e) => e.id === note.id)?.author).toBe("Ana")
    expect(applyOps(demo(), [{ op: "add", type: "text", text: "x", author: "Ana" }])).toMatchObject({ ok: false, error: { code: "bad_op" } })
  })
  test("update converts shapes and notes, restyles connectors", () => {
    const b = run(demo(), [{ op: "add", type: "shape", text: "s" }, { op: "update", id: "s1", shape: "diamond" }, { op: "update", id: "n1", noteSize: "wide" }, { op: "update", id: "a1", route: "straight", label: "x" }])
    expect(b.elements.find((e) => e.type === "rect")?.shape).toBe("diamond")
    expect(b.elements.find((e) => e.id !== undefined && e.type === "note")).toMatchObject({ w: 240, h: 160, noteSize: "wide" })
    expect(b.elements.find((e) => e.type === "arrow")).toMatchObject({ text: "x" })
    expect(b.elements.find((e) => e.type === "arrow")!.route).toBeUndefined()
  })
  test("group, ungroup, lock", () => {
    const g = run(demo(), [{ op: "group", ids: ["n1", "n2"] }])
    expect(g.elements.filter((e) => e.groupId)).toHaveLength(2)
    expect(outline(g)).toContain("group g1")
    expect(applyOps(g, [{ op: "group", ids: ["n1", "n3"] }])).toMatchObject({ ok: false, error: { code: "bad_target" } })
    expect(run(g, [{ op: "ungroup", ids: ["n1"] }]).elements.some((e) => e.groupId)).toBe(false)
    const l = run(demo(), [{ op: "lock", ids: ["n1"], mode: "all" }])
    expect(outline(l)).toContain("locked")
    for (const op of [{ op: "update", id: "n1", text: "z" }, { op: "delete", ids: ["n1"] }, { op: "move", id: "n1", at: { place: "near", target: "f2" } }] as const)
      expect(applyOps(l, [op])).toMatchObject({ ok: false, error: { code: "bad_target" } })
  })
  test("a frame locked as all locks its children", () => {
    const l = run(demo(), [{ op: "lock", ids: ["f1"], mode: "all" }])
    expect(applyOps(l, [{ op: "update", id: "n1", text: "z" }])).toMatchObject({ ok: false, error: { code: "bad_target" } })
    const bg = run(demo(), [{ op: "lock", ids: ["f1"], mode: "background" }])
    expect(applyOps(bg, [{ op: "update", id: "n1", text: "z" }]).ok).toBe(true)
  })
  const three = (): Board => ({ background: "default", elements: [el({ id: "a", type: "rect", x: 0, y: 0 }), el({ id: "b", type: "rect", x: 150, y: 40, w: 50 }), el({ id: "c", type: "rect", x: 400, y: 100, h: 20 })] })
  test("align and distribute", () => {
    const pos = (b: Board) => b.elements.map((e) => [e.x, e.y])
    expect(pos(alignBoard(three(), new Set(["a", "b", "c"]), "align-left"))).toEqual([[0, 0], [0, 40], [0, 100]])
    expect(pos(alignBoard(three(), new Set(["a", "b", "c"]), "align-right"))).toEqual([[400, 0], [450, 40], [400, 100]])
    expect(pos(alignBoard(three(), new Set(["a", "b", "c"]), "align-middle")).map((p) => p[1])).toEqual([30, 30, 50])
    const d = alignBoard(three(), new Set(["a", "b", "c"]), "distribute-h")
    expect(d.elements.map((e) => e.x)).toEqual([0, 225, 400]) // widths 100,50,100 over 500: gaps of 125
  })
  test("arrange align via ops, locked elements stay", () => {
    const b = run(demo(), [{ op: "arrange", ids: ["n1", "n2"], layout: "align-top" }])
    expect(b.elements.find((e) => e.text === "Exportar PDF")!.y).toBe(b.elements.find((e) => e.text === "Login social")!.y)
    expect(applyOps(demo(), [{ op: "arrange", ids: ["n1"], layout: "spiral" }])).toMatchObject({ ok: false, error: { code: "bad_op" } })
  })
  test("applyStyle skips unsupported fields and drops defaults", () => {
    const n = el({ id: "n", type: "note" })
    expect(applyStyle(n, { strokeWidth: "bold", weight: "bold" }).style).toEqual({ color: "default", weight: "bold" })
    expect(applyStyle(applyStyle(n, { weight: "bold" }), { weight: undefined }).style).toEqual({ color: "default" })
  })
})

describe("order and yjs", () => {
  test("a doc with the v1 s.bold key reads as weight bold; clearing the weight later drops the old key", () => {
    const doc = new Y.Doc()
    const m = new Y.Map<unknown>()
    doc.getMap("elements").set("a", m)
    for (const [k, v] of Object.entries({ z: "a", type: "text", x: 0, y: 0, w: 100, h: 60, rotation: 0, frameId: null, text: "", "s.color": "default", "s.bold": true })) m.set(k, v)
    const before = readBoard(doc)
    expect(before.elements[0]!.style).toEqual({ color: "default", weight: "bold" })
    writeBoard(doc, before, { ...before, elements: [{ ...before.elements[0]!, style: { color: "default", weight: "bold", fontPx: 24 } }] })
    expect(m.has("s.bold")).toBe(false)
    expect(readBoard(doc).elements[0]!.style).toEqual({ color: "default", weight: "bold", fontPx: 24 })
    const mid = readBoard(doc)
    writeBoard(doc, mid, { ...mid, elements: [{ ...mid.elements[0]!, style: { color: "default", fontPx: 24 } }] })
    expect(readBoard(doc).elements[0]!.style).toEqual({ color: "default", fontPx: 24 })
  })
  const stack = (): Board => ({ background: "default", elements: [el({ id: "a", type: "rect" }), el({ id: "b", type: "rect", x: 500 }), el({ id: "c", type: "rect", x: 10 })] })
  test("forward/backward hop over overlapping elements only", () => {
    expect(restackOrder(stack(), new Set(["a"]), "forward")).toEqual(["b", "c", "a"].filter((x) => x !== "b").length ? ["b", "c", "a"] : [])
    expect(restackOrder(stack(), new Set(["c"]), "backward")).toEqual(["c", "a", "b"])
    expect(restackOrder(stack(), new Set(["a"]), "front")).toEqual(["b", "c", "a"])
    expect(restackOrder(stack(), new Set(["b"]), "forward")).toEqual(["a", "b", "c"])
  })
  test("yjs restack forward matches the pure order", () => {
    const doc = new Y.Doc()
    writeBoard(doc, emptyBoard(), stack())
    restack(doc, ["a"], "forward")
    expect(readBoard(doc).elements.map((e) => e.id)).toEqual(["b", "c", "a"])
  })
  test("per-field keys: concurrent colour and weight edits both win; legacy style is read and migrated", () => {
    const base: Board = { background: "default", elements: [el({ id: "a", type: "rect", style: { color: "blue" } })] }
    const a = new Y.Doc()
    writeBoard(a, emptyBoard(), base)
    const b = new Y.Doc()
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
    writeBoard(a, base, { ...base, elements: [el({ id: "a", type: "rect", style: { color: "red" } })] })
    writeBoard(b, base, { ...base, elements: [el({ id: "a", type: "rect", style: { color: "blue", strokeWidth: "bold" } })] })
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b)); Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
    expect(readBoard(a).elements[0]!.style).toEqual({ color: "red", strokeWidth: "bold" })
    expect(readBoard(b)).toEqual(readBoard(a))

    const legacy = new Y.Doc()
    const m = new Y.Map<unknown>()
    legacy.getMap("elements").set("a", m)
    for (const [k, v] of Object.entries({ z: "a", type: "rect", x: 0, y: 0, w: 100, h: 60, rotation: 0, frameId: null, text: "", style: { color: "green" } })) m.set(k, v)
    const before = readBoard(legacy)
    expect(before.elements[0]!.style).toEqual({ color: "green" })
    writeBoard(legacy, before, { ...before, elements: [{ ...before.elements[0]!, style: { color: "green", weight: "bold" } }] })
    expect(m.has("style")).toBe(false)
    expect(m.get("s.color")).toBe("green")
    expect(readBoard(legacy).elements[0]!.style).toEqual({ color: "green", weight: "bold" })
  })
})

describe("merging parallel entries", () => {
  const scene = (): Board => ({ background: "default", elements: [
    el({ id: "s1", type: "rect", x: 0, y: 0 }), el({ id: "s2", type: "rect", x: 0, y: 200 }), el({ id: "t", type: "rect", x: 400, y: 100 }),
    el({ id: "a1", type: "arrow", from: { shape: "s1", side: "right" }, to: { shape: "t", side: "left" }, route: "elbow", endHead: "arrow" }),
    el({ id: "a2", type: "arrow", from: { shape: "s2", side: "right" }, to: { shape: "t", side: "left" }, route: "elbow", endHead: "arrow" }),
    el({ id: "a3", type: "arrow", from: { shape: "s2", side: "right" }, to: { shape: "t", side: "left" }, route: "elbow", endHead: "arrow", style: { color: "red" } })
  ] })
  test("members share the last stub and look-alike heads draw once", () => {
    const { routes, heads } = routeBoard(scene())
    const [r1, r2] = [routes.get("a1")!, routes.get("a2")!]
    expect(r1.points.at(-2)).toEqual(r2.points.at(-2)) // both turn at the stub point x = 380
    expect(r1.points.at(-2)!.x).toBe(380)
    expect([...heads.end].sort()).toEqual(["a2", "a3"]) // a2 owns the shared grey head, a3 differs by colour
  })
  test("a lone connector is untouched by merging", () => {
    const b = scene()
    b.elements.splice(4, 2)
    expect(routeBoard(b).heads.end.has("a1")).toBe(true)
  })
})

describe("svg", () => {
  test("covers every kind and style, deterministically, with connectors routed and headed", () => {
    const b = run(demo(), [{ op: "add", type: "shape", text: "H", shape: "cylinder", fill: "subtle", strokeStyle: "dotted" }, { op: "connect", from: "n1", to: "n2", endHead: "diamond" }])
    const svg = toSvg(b)
    expect(svg).toBe(toSvg(b))
    expect(svg).toContain("stroke-dasharray=\"0.1")
    expect(svg).toContain("fill-opacity=\"0.18\"")
    expect(svg.match(/<path/g)!.length).toBeGreaterThan(6)
    expect(svg).not.toContain("NaN")
  })
})

test("a v1.1 outline stays compact for plain elements", () => {
  expect(outline(parseBoard(readFileSync(FIX + "demo.json", "utf8")).board)).toContain('n1 note(yellow) "Login social"')
})

describe("the dark card preview", () => {
  const view = (svg: string) => svg.match(/viewBox="([-\d. ]+)"/)![1]!.split(" ").map(Number) as [number, number, number, number]
  test("is the canvas over the whole view box, at the asked aspect, and the export stays white", () => {
    const svg = toSvg(demo(), 32, { dark: true, min: { w: 480, h: 320 }, aspect: 1.5 })
    const [x, y, w, h] = view(svg)
    expect(w / h).toBeCloseTo(1.5, 2)
    expect(svg).toContain(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#0C0C0E"/>`)
    expect(svg).not.toContain("#1F2937") // no dark-on-dark ink
    expect(toSvg(demo())).toContain('fill="#FFFFFF"')
    expect(toSvg(demo())).toBe(toSvg(demo())) // the theme never leaks into the next call
  })
  test("an empty board and a lone shape keep a page-sized canvas", () => {
    expect(view(toSvg(emptyBoard(), 32, { dark: true, min: { w: 480, h: 320 }, aspect: 1.5 })).slice(2)).toEqual([480, 320])
  })
})
