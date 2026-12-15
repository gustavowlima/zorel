import { describe, expect, it } from "vitest"
import { HANDLE_CURSORS, hoverCursor } from "./handle-cursors"

const box = { x: 100, y: 100, w: 200, h: 100 }
const at = (p: { x: number; y: number }, extra: Partial<Parameters<typeof hoverCursor>[0]> = {}) => hoverCursor({ box, p, zoom: 1, onBody: false, base: "default", ...extra })

describe("handle cursors", () => {
  it("maps each corner to its diagonal", () => {
    expect(at({ x: 100, y: 100 })).toBe("nwse-resize")
    expect(at({ x: 300, y: 200 })).toBe("nwse-resize")
    expect(at({ x: 300, y: 100 })).toBe("nesw-resize")
    expect(at({ x: 100, y: 200 })).toBe("nesw-resize")
  })
  it("has the side cursors in the table", () => {
    expect([HANDLE_CURSORS.n, HANDLE_CURSORS.e, HANDLE_CURSORS.s, HANDLE_CURSORS.w]).toEqual(["ns-resize", "ew-resize", "ns-resize", "ew-resize"])
  })
  it("moves over the body and returns to the tool's cursor away from it", () => {
    expect(at({ x: 200, y: 150 }, { onBody: true })).toBe("move")
    expect(at({ x: 500, y: 500 })).toBe("default")
    expect(at({ x: 100, y: 100 }, { box: null })).toBe("default")
  })
  it("keeps the grab area constant on screen", () => {
    expect(at({ x: 104, y: 104 }, { zoom: 1 })).toBe("nwse-resize")
    expect(at({ x: 104, y: 104 }, { zoom: 4 })).toBe("default")
  })
})
