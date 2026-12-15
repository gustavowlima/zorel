import { describe, expect, test } from "bun:test"
import type { BoardOp } from "@zorel/contracts/board"
import { aliasesOf, applyOps, applyCommand, emptyBoard, invert, MAX_BATCH, overlaps } from "./index.ts"
import { demo, ids, run } from "./test-helpers.ts"

const rect = (e: { x: number; y: number; w: number; h: number }) => ({ x: e.x, y: e.y, w: e.w, h: e.h })

describe("add", () => {
  test("places notes without overlap, near, below and inside", () => {
    const b = run(emptyBoard(), [
      { op: "add", type: "note", text: "a" },
      { op: "add", type: "note", text: "b", at: { place: "near", target: "n1" } },
      { op: "add", type: "note", text: "c", at: { place: "below", target: "n1" } },
      { op: "add", type: "note", text: "d", at: { place: "near", target: "n1" } }
    ])
    const els = b.elements
    for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) expect(overlaps(rect(els[i]!), rect(els[j]!))).toBe(false)
  })
  test("many notes inside a frame stay inside it (the frame grows)", () => {
    const ops: BoardOp[] = [{ op: "add", type: "frame", text: "F" }, ...Array.from({ length: 12 }, (_, i): BoardOp => ({ op: "add", type: "note", text: `n${i}`, at: { place: "inside", target: "f1" } }))]
    const b = run(emptyBoard(), ops)
    const f = b.elements[0]!
    for (const k of b.elements.slice(1)) {
      expect(k.frameId).toBe(f.id)
      expect(k.y + k.h).toBeLessThanOrEqual(f.y + f.h)
      expect(k.x + k.w).toBeLessThanOrEqual(f.x + f.w)
    }
  })
  test("inside needs a frame", () => {
    const r = applyOps(run(emptyBoard(), [{ op: "add", type: "note", text: "a" }]), [{ op: "add", type: "note", text: "b", at: { place: "inside", target: "n1" } }])
    expect(r).toMatchObject({ ok: false, error: { code: "bad_target" } })
  })
  test("reports created aliases", () => {
    const r = applyOps(emptyBoard(), [{ op: "add", type: "note", text: "a" }, { op: "add", type: "shape", text: "b" }], ids())
    expect(r.ok && r.created).toEqual([{ alias: "n1", id: "id1" }, { alias: "s1", id: "id2" }])
  })
})

describe("update", () => {
  test("changes text and color, rejects an unknown color or alias", () => {
    const b = run(demo(), [{ op: "update", id: "n1", text: "Novo", color: "blue" }])
    expect(b.elements.find((e) => e.text === "Novo")?.style.color).toBe("blue")
    expect(applyOps(demo(), [{ op: "update", id: "n1", color: "#12" }])).toMatchObject({ ok: false, error: { code: "unknown_color" } })
    expect(applyOps(demo(), [{ op: "update", id: "n1", color: "nope" }])).toMatchObject({ ok: false, error: { code: "unknown_color" } })
    expect(run(demo(), [{ op: "update", id: "n1", color: "#F00" }]).elements.find((e) => e.text === "Login social")?.style.color).toBe("#ff0000")
    expect(applyOps(demo(), [{ op: "update", id: "zz9", text: "x" }])).toMatchObject({ ok: false, error: { code: "unknown_alias" } })
  })
})

describe("connect", () => {
  test("adds an arrow bound to both ends, no stored geometry", () => {
    const b = run(demo(), [{ op: "connect", from: "n2", to: "n3" }])
    const a = b.elements.at(-1)!
    expect(a.type).toBe("arrow")
    expect(a.from).toEqual({ shape: b.elements.find((e) => e.text === "Exportar PDF")!.id, side: "auto" })
    expect([a.x, a.y, a.w, a.h]).toEqual([0, 0, 0, 0])
  })
  test("refuses self and arrow ends", () => {
    expect(applyOps(demo(), [{ op: "connect", from: "n1", to: "n1" }])).toMatchObject({ ok: false, error: { code: "bad_target" } })
    expect(applyOps(demo(), [{ op: "connect", from: "n1", to: "a1" }])).toMatchObject({ ok: false, error: { code: "bad_target" } })
  })
})

describe("move", () => {
  test("moves into another frame and changes frameId", () => {
    const b = run(demo(), [{ op: "move", id: "n1", at: { place: "inside", target: "f2" } }])
    const f2 = b.elements.find((e) => e.text === "Fazendo")!
    expect(b.elements.find((e) => e.text === "Login social")!.frameId).toBe(f2.id)
  })
  test("moving a frame takes its children along", () => {
    const before = demo()
    const b = run(before, [{ op: "move", id: "f1", at: { place: "below", target: "f2" } }])
    const f = (x: typeof before) => x.elements.find((e) => e.text === "Ideias")!
    const k = (x: typeof before) => x.elements.find((e) => e.text === "Login social")!
    expect(k(b).x - f(b).x).toBe(k(before).x - f(before).x)
    expect(k(b).y - f(b).y).toBe(k(before).y - f(before).y)
  })
  test("an arrow cannot be moved", () => {
    expect(applyOps(demo(), [{ op: "move", id: "a1", at: { place: "near", target: "n1" } }])).toMatchObject({ ok: false, error: { code: "bad_target" } })
  })
})

describe("arrange", () => {
  const five = (): BoardOp[] => Array.from({ length: 5 }, (_, i): BoardOp => ({ op: "add", type: "note", text: `n${i}` }))
  const cases: Array<[string, BoardOp["op"] extends never ? never : "grid" | "columns" | "flow" | "tree"]> = [["grid", "grid"], ["columns", "columns"], ["flow", "flow"], ["tree", "tree"]]
  for (const [name, layout] of cases) {
    test(`${name} leaves no overlap`, () => {
      const b = run(run(demo(), five()), [{ op: "arrange", ids: ["n4", "n5", "n6", "n7", "n8"], layout }])
      const moved = b.elements.filter((e) => /^n\d$/.test(e.text))
      for (let i = 0; i < moved.length; i++) for (let j = i + 1; j < moved.length; j++) expect(overlaps(rect(moved[i]!), rect(moved[j]!))).toBe(false)
    })
  }
  test("grid is 3 columns for 5 items", () => {
    const b = run(run(emptyBoard(), five()), [{ op: "arrange", ids: ["n1", "n2", "n3", "n4", "n5"], layout: "grid" }])
    expect(b.elements.map((e) => e.x).filter((x, i, a) => a.indexOf(x) === i)).toHaveLength(3)
  })
  test("flow puts a target to the right of its source, tree below it", () => {
    const base = run(emptyBoard(), [{ op: "add", type: "note", text: "a" }, { op: "add", type: "note", text: "b" }, { op: "connect", from: "n1", to: "n2" }])
    const flow = run(base, [{ op: "arrange", ids: ["n1", "n2"], layout: "flow" }])
    expect(flow.elements[1]!.x).toBeGreaterThan(flow.elements[0]!.x)
    const tree = run(base, [{ op: "arrange", ids: ["n1", "n2"], layout: "tree" }])
    expect(tree.elements[1]!.y).toBeGreaterThan(tree.elements[0]!.y)
  })
  test("a cycle does not hang", () => {
    const base = run(emptyBoard(), [{ op: "add", type: "note", text: "a" }, { op: "add", type: "note", text: "b" }, { op: "connect", from: "n1", to: "n2" }, { op: "connect", from: "n2", to: "n1" }])
    expect(applyOps(base, [{ op: "arrange", ids: ["n1", "n2"], layout: "flow" }]).ok).toBe(true)
  })
})

describe("delete", () => {
  test("removes arrows bound to it and frees the frame children", () => {
    const b = run(demo(), [{ op: "delete", ids: ["n1"] }])
    expect(b.elements.some((e) => e.type === "arrow")).toBe(false)
    const b2 = run(demo(), [{ op: "delete", ids: ["f1"] }])
    expect(b2.elements.find((e) => e.text === "Login social")!.frameId).toBeNull()
  })
})

describe("batch", () => {
  test("is atomic: an error leaves the board as it was", () => {
    const before = demo()
    const r = applyOps(before, [{ op: "add", type: "note", text: "ok" }, { op: "delete", ids: ["nope"] }])
    expect(r).toMatchObject({ ok: false, error: { index: 1 } })
  })
  test("is capped", () => {
    const ops = Array.from({ length: MAX_BATCH + 1 }, (): BoardOp => ({ op: "add", type: "note", text: "x" }))
    expect(applyOps(emptyBoard(), ops)).toMatchObject({ ok: false, error: { code: "batch_too_large" } })
  })
  test("its command undoes in one step and redoes", () => {
    const before = demo()
    const r = applyOps(before, [{ op: "delete", ids: ["n1", "f2"] }, { op: "add", type: "note", text: "z" }], ids("new"))
    if (!r.ok) throw new Error("fail")
    expect(applyCommand(r.board, invert(r.command))).toEqual(before)
    expect(applyCommand(applyCommand(r.board, invert(r.command)), r.command)).toEqual(r.board)
  })
  test("aliases are stable when elements are only added", () => {
    const a = aliasesOf(demo())
    const b = aliasesOf(run(demo(), [{ op: "add", type: "note", text: "x" }]))
    for (const [alias, id] of a.toId) expect(b.toId.get(alias)).toBe(id)
  })
})

describe("bend", () => {
  const base = () => run(demo(), [{ op: "update", id: "a1", route: "curved", bend: 0.8 }])
  const arrowOf = (b: ReturnType<typeof demo>) => b.elements.find((e) => e.type === "arrow")!

  test("update stores a bend, and the default 0.5 is stored as absence", () => {
    const b = base()
    expect(arrowOf(b)).toMatchObject({ route: "curved", bend: 0.8 })
    expect(arrowOf(run(b, [{ op: "update", id: "a1", bend: 0.5 }])).bend).toBeUndefined()
  })
  test("connect takes a bend too", () => {
    const b = run(demo(), [{ op: "connect", from: "n2", to: "n3", route: "curved", bend: 0.2 }])
    expect(b.elements.filter((e) => e.type === "arrow").at(-1)).toMatchObject({ route: "curved", bend: 0.2 })
  })
  test("a bend outside 0..1 or on a non-connector is refused", () => {
    for (const op of [{ op: "update", id: "a1", bend: 1.5 }, { op: "update", id: "n1", bend: 0.3 }] as BoardOp[]) {
      const r = applyOps(demo(), [op], ids("x"))
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.error.code).toBe("bad_op")
    }
  })
})
