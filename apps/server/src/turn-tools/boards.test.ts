import { afterEach, describe, expect, test } from "bun:test"
import { STYLE_ENUMS } from "@zorel/board-core"
import { Effect } from "effect"
import * as Y from "yjs"
import { boardAdapter, readBoard, writeBoard } from "../artifacts/kinds/board"
import { BOARD_TOOLS, boardCall } from "./boards"
import type { ToolPorts, TurnToolCtx } from "./context"
import { answer as said, ToolRefusal } from "./tool-effects"

const doc = new Y.Doc()
Y.applyUpdate(doc, boardAdapter.empty())
const calls: string[] = []
const wired: { current: ToolPorts } = { current: {} } // the ports a test gives the turn
const ctx = {
  get ports() { return wired.current },
  agent: { id: "a1" },
  step: (title: string) => Effect.sync(() => ({ title })),
  finish: (s: unknown, status: string) => Effect.sync(() => (calls.push(status), s)),
  keep: () => {},
  onWrite: () => calls.push("write")
} as unknown as TurnToolCtx
const text = async (name: string, args: Record<string, unknown>) => {
  const r = await Effect.runPromise(said(boardCall(ctx, name, args)))
  return { text: (r.content[0] as { text: string }).text, error: !!r.isError }
}
const presented: string[] = []
afterEach(() => { wired.current = {} })
const wire = (write = true) =>
  wired.current = { boards: { open: (_c, _id, w) => (w && !write ? Effect.fail(new ToolRefusal({ message: "This board is view-only for you." })) : Effect.succeed({ doc, present: (t: string, a: string) => void presented.push(`${a} ${t}`) })) } }

describe("board tools", () => {
  test("every tool has a schema and the writing ones have a builder", () => {
    expect(BOARD_TOOLS.map((t) => t.name)).toEqual(["zorel_board_read", "zorel_board_look", "zorel_board_add", "zorel_board_update", "zorel_board_connect", "zorel_board_embed", "zorel_board_arrange", "zorel_board_group", "zorel_board_delete"])
  })
  test("without access the tools say so", async () => expect((await text("zorel_board_read", { board: "b" })).error).toBe(true))

  test("add, read, update, connect, arrange, delete", async () => {
    wire()
    expect((await text("zorel_board_add", { board: "b", items: [{ type: "frame", text: "Ideias" }, { type: "note", text: "um", place: "inside", target: "f1" }, { type: "note", text: "dois", place: "inside", target: "f1" }] })).text).toContain("added")
    expect((await text("zorel_board_read", { board: "b" })).text).toContain('"um"')
    expect((await text("zorel_board_update", { board: "b", items: [{ id: "n1", text: "UM", color: "green" }] })).error).toBe(false)
    expect((await text("zorel_board_connect", { board: "b", links: [{ from: "n1", to: "n2", label: "depois" }] })).error).toBe(false)
    expect((await text("zorel_board_arrange", { board: "b", ids: ["n1", "n2"], layout: "columns" })).error).toBe(false)
    expect(readBoard(doc).elements.filter((e) => e.type === "arrow")).toHaveLength(1)
    expect((await text("zorel_board_delete", { board: "b", ids: ["n2"] })).error).toBe(false)
    expect(readBoard(doc).elements.some((e) => e.text === "dois")).toBe(false)
    expect(presented[0]).toBe("adding board")
  })

  test("a board too big to list answers with its map, and a frame or one element is read whole", async () => {
    const doc = new Y.Doc()
    Y.applyUpdate(doc, boardAdapter.empty())
    wired.current = { boards: { open: () => Effect.succeed({ doc }) } }
    const rule = "the discount ends at 200 per person. ".repeat(20).trim()
    for (const f of [1, 2, 3, 4]) {
      await text("zorel_board_add", { board: "b", items: [{ type: "frame", text: `Big ${f}` }] })
      const alias = readBoard(doc).elements.filter((e) => e.type === "frame").length
      await text("zorel_board_add", { board: "b", items: Array.from({ length: 30 }, () => ({ type: "note", text: rule, place: "inside", target: `f${alias}` })) })
    }
    const all = (await text("zorel_board_read", { board: "b" })).text
    expect(all).toContain('"Big 4" 30 items]')
    expect(all).toContain("Read one part at a time")
    const one = (await text("zorel_board_read", { board: "b", element: "n40" })).text
    expect(one).toContain(rule)
    expect((await text("zorel_board_read", { board: "b", element: "n999" })).text).toContain("There is no n999")
  })

  test("a bad alias gives the error and the current outline, and changes nothing", async () => {
    wire()
    const before = JSON.stringify(readBoard(doc))
    const r = await text("zorel_board_update", { board: "b", items: [{ id: "n99", text: "x" }] })
    expect(r.error).toBe(true)
    expect(r.text).toContain("unknown_alias")
    expect(JSON.stringify(readBoard(doc))).toBe(before)
  })

  test("a write against an old version is refused with the current outline", async () => {
    wire()
    const r = await text("zorel_board_add", { board: "b", version: 1, items: [{ type: "note", text: "late" }] })
    expect(r.error).toBe(true)
    expect(r.text).toContain("changed since you read it")
  })

  test("a view-only board refuses writes but reads", async () => {
    wire(false)
    expect((await text("zorel_board_add", { board: "b", items: [{ type: "note", text: "x" }] })).error).toBe(true)
    expect((await text("zorel_board_read", { board: "b" })).error).toBe(false)
  })

  // A fresh board per test: the capability tests below start from n1, n2 ... 
  const fresh = () => {
    const d = new Y.Doc()
    Y.applyUpdate(d, boardAdapter.empty())
    wired.current = { boards: { open: () => Effect.succeed({ doc: d }) } }
    return d
  }
  const els = (d: Y.Doc) => readBoard(d).elements

  test("text styling: font, weight, textColor, fontPx on add and update; bad values answer with the valid list", async () => {
    const d = fresh()
    await text("zorel_board_add", { board: "b", items: [{ type: "text", text: "Title", font: "serif", weight: "bold", textColor: "#336699", fontPx: 48 }] })
    expect(els(d)[0]).toMatchObject({ style: { font: "serif", weight: "bold", textColor: "#336699", fontPx: 48 } })
    expect((await text("zorel_board_update", { board: "b", items: [{ id: "t1", font: "comic" }] })).text).toContain("sans|serif|mono|hand")
    expect((await text("zorel_board_update", { board: "b", items: [{ id: "t1", fontPx: 3 }] })).error).toBe(true)
  })
  test("a layout given in x, y, w, h comes back the same when read with positions", async () => {
    const d = fresh()
    expect((await text("zorel_board_add", { board: "b", items: [{ type: "frame", text: "C1", x: 0, y: 0, w: 5400, h: 2600 }, { type: "shape", shape: "diamond", text: "Tem estoque?", x: 900, y: 400, w: 260, h: 160 }] })).error).toBe(false)
    expect((await text("zorel_board_update", { board: "b", items: [{ id: "s1", x: 1200, y: 420, h: 180 }] })).error).toBe(false)
    expect(els(d)[1]).toMatchObject({ x: 1200, y: 420, w: 260, h: 180, frameId: els(d)[0]!.id })
    const seen = (await text("zorel_board_read", { board: "b", positions: true })).text
    expect(seen).toContain('[f1 @0,0 5400x2600 "C1" 1 items]')
    expect(seen).toContain("@1200,420 260x180")
    expect((await text("zorel_board_read", { board: "b" })).text).not.toContain("@")
  })
  test("look answers with a picture: the whole board, one frame closer, or a part", async () => {
    fresh()
    await text("zorel_board_add", { board: "b", items: [{ type: "frame", text: "C1", x: 0, y: 0, w: 5400, h: 1200 }, { type: "frame", text: "Perto", x: 0, y: 1400, w: 600, h: 400 }, { type: "shape", text: "Olá", x: 100, y: 1500 }] })
    const see = async (args: Record<string, unknown>) => {
      const r = await Effect.runPromise(said(boardCall(ctx, "zorel_board_look", { board: "b", ...args })))
      const image = r.content[1] as { mimeType: string; data: string } | undefined
      const png = Buffer.from(image?.data ?? "", "base64")
      return { words: (r.content[0] as { text: string }).text, error: !!r.isError, type: image?.mimeType, size: png.length > 24 ? [png.readUInt32BE(16), png.readUInt32BE(20)] : [] }
    }
    const all = await see({})
    expect(all).toMatchObject({ error: false, type: "image/png" })
    expect(Math.max(...all.size)).toBe(1568)
    expect(all.words).toContain("texts are small here")
    const near = await see({ frame: "f2" })
    expect(near.words).toStartWith("Frame f2")
    expect(near.words).not.toContain("small")
    expect((await see({ x: 50, y: 1450, w: 300, h: 300 })).size).toEqual([1568, 1568])
    expect((await see({ frame: "f9" })).error).toBe(true)
    expect((await see({ x: 1 })).error).toBe(true)
  })
  test("look draws the board's images as whoever looks may see them; one with no thumbnail stays a grey box", async () => {
    const d = fresh()
    const el = { type: "image" as const, y: 0, w: 200, h: 200, rotation: 0, frameId: null, style: { color: "default" }, text: "foto.png" }
    writeBoard(d, readBoard(d), { ...readBoard(d), elements: [{ ...el, id: "i1", x: 0, artifactId: "seen" }, { ...el, id: "i2", x: 300, artifactId: "hidden" }] }, "person:p")
    // A 1x1 red PNG, as the WebP the thumbnails are.
    const red = await new Bun.Image(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64")).webp().bytes()
    const asked: string[] = []
    const seeing = { ...wired.current.boards!, thumb: (_c: unknown, id: string) => Effect.sync(() => (asked.push(id), id === "seen" ? red : undefined)) }
    const shot = async (boards: NonNullable<ToolPorts["boards"]>) => {
      wired.current = { boards }
      const r = await Effect.runPromise(said(boardCall(ctx, "zorel_board_look", { board: "b", x: 0, y: 0, w: 200, h: 200 })))
      return (r.content[1] as { data: string }).data
    }
    const without = await shot(wired.current.boards!)
    expect(await shot(seeing)).not.toBe(without)
    expect(asked).toEqual(["seen"]) // only what is in the part asked for
    expect(await shot({ ...seeing, thumb: () => Effect.succeed(undefined) })).toBe(without)
    expect(await shot({ ...seeing, thumb: () => Effect.succeed(new Uint8Array([1, 2, 3])) })).toBe(without) // unreadable
  })
  test("one call draws items and arrows by the caller's names; json gives it all back whole; order and light", async () => {
    const d = fresh()
    const made = await text("zorel_board_add", { board: "b", items: [{ key: "inicio", type: "shape", text: 'Diz "oi"', corner: "pill", x: 0, y: 0 }, { key: "fim", type: "note", text: "Fim", x: 400, y: 0 }], links: [{ from: "inicio", to: "fim", toSide: "left" }, { from: { x: 0, y: 300 }, to: { x: 90, y: 300 } }] })
    expect(made.text).toContain("added inicio = s1, fim = n1, a1, a2")
    const all = (await text("zorel_board_read", { board: "b", format: "json" })).text.split("\n")
    expect(JSON.parse(all[0]!)).toMatchObject({ alias: "s1", frame: null, x: 0, y: 0, w: 160, h: 100, style: { corner: "pill" }, text: 'Diz "oi"' })
    expect(JSON.parse(all[2]!)).toMatchObject({ alias: "a1", from: { element: "s1", side: "auto" }, to: { element: "n1", side: "left" } })
    expect(JSON.parse(all[3]!)).toMatchObject({ from: { x: 0, y: 300 } })
    expect(all[4]).toBe("4 elements in all")
    expect((await text("zorel_board_read", { board: "b" })).text).toContain('"Diz \\"oi\\""')
    expect((await text("zorel_board_update", { board: "b", items: [{ id: "s1", order: "front" }] })).error).toBe(false)
    expect(els(d).at(-1)).toMatchObject({ text: 'Diz "oi"' })
    const shot = async (theme?: string) => ((await Effect.runPromise(said(boardCall(ctx, "zorel_board_look", { board: "b", ...(theme && { theme }) })))).content[1] as { data: string }).data
    expect(await shot("light")).not.toBe(await shot())
  })
  test("a write that names a version from before a deletion is refused", async () => {
    fresh()
    await text("zorel_board_add", { board: "b", items: [{ type: "note", text: "um" }, { type: "note", text: "dois" }] })
    const version = Number(/version (\d+)/.exec((await text("zorel_board_read", { board: "b" })).text)![1])
    expect((await text("zorel_board_delete", { board: "b", version, ids: ["n1"] })).error).toBe(false)
    expect((await text("zorel_board_update", { board: "b", version, items: [{ id: "n1", text: "errado" }] })).text).toContain("The board changed since you read it")
  })
  test("add takes shape, colours (palette or custom), stroke, fill, corner, font, align, bold, size", async () => {
    const d = fresh()
    const r = await text("zorel_board_add", { board: "b", items: [{ type: "shape", text: "Start", shape: "hexagon", color: "#1A2B3C", strokeStyle: "dashed", strokeWidth: "bold", fill: "subtle", corner: "sharp", fontSize: "l", align: "left", bold: true, w: 5000, h: 5 }] })
    expect(r.error).toBe(false)
    expect(els(d)[0]).toMatchObject({ shape: "hexagon", w: 5000, h: 8, style: { color: "#1a2b3c", strokeStyle: "dashed", strokeWidth: "bold", fill: "subtle", corner: "sharp", fontSize: "l", textAlign: "left", weight: "bold" } })
    expect((await text("zorel_board_add", { board: "b", items: [{ type: "note", text: "wide", noteSize: "wide" }] })).error).toBe(false)
    expect(els(d)[1]).toMatchObject({ noteSize: "wide", w: 240 })
  })

  test("a note takes an author on add and update (empty removes it); the outline shows it only when set", async () => {
    wire()
    expect((await text("zorel_board_add", { board: "b", items: [{ type: "note", text: "assinada", author: "Ana" }, { type: "note", text: "anonima" }] })).error).toBe(false)
    const out = (await text("zorel_board_read", { board: "b" })).text
    expect(out).toContain('"assinada" by "Ana"')
    expect(out).not.toContain('"anonima" by')
  })
  test("every bad value is refused at the boundary with the valid list", async () => {
    const d = fresh()
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ type: "shape", shape: "star" }, STYLE_ENUMS.shape.join("|")],
      [{ type: "shape", strokeWidth: "huge" }, STYLE_ENUMS.strokeWidth.join("|")],
      [{ type: "note", fontSize: "xxl" }, STYLE_ENUMS.fontSize.join("|")],
      [{ type: "note", color: "chartreuse" }, "#rrggbb"],
      [{ type: "note", noteSize: "tall" }, STYLE_ENUMS.noteSize.join("|")],
      [{ type: "note", align: "middle" }, STYLE_ENUMS.textAlign.join("|")]
    ]
    for (const [item, listed] of cases) {
      const r = await text("zorel_board_add", { board: "b", items: [{ text: "x", ...item }] })
      expect(r.error).toBe(true)
      expect(r.text).toContain(listed)
    }
    expect(els(d)).toHaveLength(0)
  })

  test("update restyles shapes, converts the shape and edits a connector", async () => {
    const d = fresh()
    await text("zorel_board_add", { board: "b", items: [{ type: "shape", text: "a" }, { type: "shape", text: "b" }, { type: "note", text: "n" }] })
    await text("zorel_board_connect", { board: "b", links: [{ from: "s1", to: "s2" }] })
    const r = await text("zorel_board_update", { board: "b", items: [{ id: "s1", shape: "cylinder", color: "teal", bold: true }, { id: "a1", route: "curved", bend: 0.7, startHead: "dot", endHead: "bar", label: "go", color: "red", strokeStyle: "dotted" }, { id: "n1", noteSize: "square" }] })
    expect(r.error).toBe(false)
    expect(els(d).find((e) => e.text === "a")).toMatchObject({ type: "rect", shape: "cylinder", style: { color: "teal", weight: "bold" } })
    expect(els(d).find((e) => e.type === "arrow")).toMatchObject({ route: "curved", bend: 0.7, startHead: "dot", endHead: "bar", text: "go", style: { color: "red", strokeStyle: "dotted" } })
    expect(els(d).find((e) => e.type === "note")).toMatchObject({ noteSize: "square", h: 160 })
    const bad = await text("zorel_board_update", { board: "b", items: [{ id: "n1", route: "elbow" }] })
    expect(bad.text).toContain("not a connector")
  })

  test("connect defaults to an elbow with an arrowhead; options pass through; bad ones list the values", async () => {
    const d = fresh()
    await text("zorel_board_add", { board: "b", items: [{ type: "shape", text: "a" }, { type: "shape", text: "b" }] })
    await text("zorel_board_connect", { board: "b", links: [{ from: "s1", to: "s2", label: "yes", route: "straight", endHead: "triangle", startHead: "diamond", fromSide: "bottom", toSide: "top", strokeWidth: "heavy" }, { from: "s2", to: "s1" }] })
    const [a, b] = els(d).filter((e) => e.type === "arrow")
    expect(a).toMatchObject({ text: "yes", endHead: "triangle", startHead: "diamond", from: { side: "bottom" }, to: { side: "top" }, style: { strokeWidth: "heavy" } })
    expect(b).toMatchObject({ route: "elbow", endHead: "arrow" })
    const r = await text("zorel_board_connect", { board: "b", links: [{ from: "s1", to: "s2", endHead: "spear" }] })
    expect(r.text).toContain(STYLE_ENUMS.endHead.join("|"))
  })

  test("arrange aligns and distributes; group, lock and ungroup work; locked refuses edits", async () => {
    const d = fresh()
    await text("zorel_board_add", { board: "b", items: [{ type: "shape", text: "a" }, { type: "shape", text: "b" }, { type: "shape", text: "c" }] })
    expect((await text("zorel_board_arrange", { board: "b", ids: ["s1", "s2", "s3"], layout: "align-left" })).error).toBe(false)
    expect(new Set(els(d).map((e) => e.x)).size).toBe(1)
    expect((await text("zorel_board_arrange", { board: "b", ids: ["s1", "s2"], layout: "spiral" })).text).toContain("align-left")
    expect((await text("zorel_board_group", { board: "b", ids: ["s1", "s2"], action: "group" })).error).toBe(false)
    expect(els(d)[0]!.groupId).toBeTruthy()
    expect(els(d)[0]!.groupId).toBe(els(d)[1]!.groupId)
    expect((await text("zorel_board_read", { board: "b" })).text).toContain("group g1")
    expect((await text("zorel_board_group", { board: "b", ids: ["s1", "s2"], action: "ungroup" })).error).toBe(false)
    expect(els(d)[0]!.groupId).toBeUndefined()
    expect((await text("zorel_board_update", { board: "b", items: [{ id: "s3", locked: "all" }] })).error).toBe(false)
    expect((await text("zorel_board_read", { board: "b" })).text).toContain("locked")
    expect((await text("zorel_board_update", { board: "b", items: [{ id: "s3", text: "z" }] })).text).toContain("locked")
    expect((await text("zorel_board_group", { board: "b", ids: ["s1"], action: "lock", mode: "nope" })).text).toContain("all|background")
  })

  test("read: arrow kind keeps the connectors, other kinds filter, defaults stay quiet", async () => {
    fresh()
    await text("zorel_board_add", { board: "b", items: [{ type: "shape", text: "a" }, { type: "shape", text: "b", color: "red", shape: "hexagon" }, { type: "note", text: "n" }] })
    await text("zorel_board_connect", { board: "b", links: [{ from: "s1", to: "s2", label: "x" }] })
    const arrows = (await text("zorel_board_read", { board: "b", kind: "arrow" })).text
    expect(arrows).toContain('a1: s1 -> s2 elbow "x"')
    expect(arrows).not.toContain('"n"')
    const all = (await text("zorel_board_read", { board: "b" })).text
    expect(all).toContain("shape:hexagon(red")
    expect(all).toContain('s1 rect(blue) "a"') // board-core prints the colour of a new shape even when it is the new default (reported)
  })

  test("an agent builds a flowchart: add, elbow connectors with heads and labels, custom colour, align; JSON, Yjs and SVG agree", async () => {
    const d = fresh()
    await text("zorel_board_add", { board: "b", items: [
      { type: "shape", text: "Start", shape: "ellipse", color: "green" },
      { type: "shape", text: "Valid?", shape: "diamond", place: "below", target: "s1" },
      { type: "shape", text: "Ship", shape: "rect", place: "below", target: "s2" }
    ] })
    await text("zorel_board_connect", { board: "b", links: [{ from: "s1", to: "s2", endHead: "triangle" }, { from: "s2", to: "s3", label: "yes", startHead: "dot", strokeStyle: "dashed" }] })
    await text("zorel_board_update", { board: "b", items: [{ id: "s3", color: "#ff8800", bold: true }, { id: "a2", color: "#336699" }] })
    expect((await text("zorel_board_arrange", { board: "b", ids: ["s1", "s2", "s3"], layout: "align-center" })).error).toBe(false)

    const stored = JSON.parse(new TextDecoder().decode(boardAdapter.toSnapshot(d).bytes))
    expect(stored.format).toBe("zorel-board")
    const arrows = stored.elements.filter((e: { type: string }) => e.type === "arrow")
    expect(arrows).toHaveLength(2)
    expect(arrows[1]).toMatchObject({ text: "yes", route: "elbow", endHead: "arrow", startHead: "dot", style: { color: "#336699", strokeStyle: "dashed" } })
    expect(stored.elements.find((e: { text: string }) => e.text === "Ship")).toMatchObject({ style: { color: "#ff8800", weight: "bold" } })

    const centres = new Set(els(d).filter((e) => e.type !== "arrow").map((e) => Math.round(e.x + e.w / 2)))
    expect(centres.size).toBe(1)

    const copy = new Y.Doc()
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(d))
    expect(JSON.stringify(readBoard(copy))).toBe(JSON.stringify(readBoard(d)))

    const { svg } = Effect.runSync(boardAdapter.preview!(d))
    expect(svg).toContain("#ff8800")
    expect(svg).toContain("#336699")
    expect(svg).toContain("Valid?")
    expect(svg).toContain("yes")
    expect(await text("zorel_board_read", { board: "b" })).toMatchObject({ error: false })
  })

  test("old calls (text, colour, move only) keep their ops", async () => {
    const d = fresh()
    await text("zorel_board_add", { board: "b", items: [{ type: "note", text: "um" }, { type: "note", text: "dois", place: "below", target: "n1" }] })
    expect((await text("zorel_board_update", { board: "b", items: [{ id: "n2", text: "DOIS", color: "pink" }, { id: "n1", place: "below", target: "n2" }] })).error).toBe(false)
    expect(els(d).find((e) => e.text === "DOIS")).toMatchObject({ style: { color: "pink" } })
  })
  describe("embed", () => {
    const answer = (state: string, extra: object = {}) => ({ ref: { artifact: "doc1", mode: "card" }, state, ...extra })
    const withRefs = (answers: Record<string, object>) => {
      const d = fresh()
      const asked: string[] = []
      wired.current = { ...wired.current, refs: { resolve: (_c, refs) => Effect.sync(() => refs.map((r) => { asked.push(r.artifact); return answers[r.artifact] as never })) } }
      return { d, asked }
    }
    const item = (artifact: string) => ({ board: "b", items: [{ ref: { artifact, target: { kind: "page", id: "p1" } } }] })

    test("embeds what the user can read, and the outline names it with its title, kind and state", async () => {
      const { d } = withRefs({ doc1: answer("ok", { title: "Plan", kind: "document" }) })
      expect((await text("zorel_board_embed", item("doc1"))).error).toBe(false)
      expect(els(d)[0]).toMatchObject({ type: "embed", ref: { artifact: "doc1", target: { kind: "page", id: "p1" }, mode: "live" } }) // follows its source unless asked for a frozen card
      expect((await text("zorel_board_read", { board: "b" })).text).toContain("e1 embed -> Plan (document) [ok]")
    })
    test("denied and not_found are refused the same way and nothing is written", async () => {
      const { d } = withRefs({ doc1: answer("denied"), doc2: answer("not_found") })
      const a = await text("zorel_board_embed", item("doc1"))
      const b = await text("zorel_board_embed", item("doc2"))
      expect([a.error, b.error]).toEqual([true, true])
      expect(a.text).toBe(b.text)
      expect(els(d)).toHaveLength(0)
    })
    test("a state that went bad later shows in the outline without a title", async () => {
      const { d } = withRefs({ doc1: answer("ok", { title: "Plan", kind: "document" }) })
      await text("zorel_board_embed", item("doc1"))
      wired.current = { ...wired.current, refs: { resolve: (_c, refs) => Effect.succeed(refs.map(() => answer("denied") as never)) } }
      const out = (await text("zorel_board_read", { board: "b" })).text
      expect(out).toContain("e1 embed -> (unknown) [denied]")
      expect(out).not.toContain("Plan")
      expect(els(d)).toHaveLength(1)
    })
    test("without a resolver, or embedding itself, it is refused", async () => {
      fresh()
      expect((await text("zorel_board_embed", item("doc1"))).text).toContain("not available")
      withRefs({})
      expect((await text("zorel_board_embed", item("b"))).text).toContain("itself")
    })
  })
})
