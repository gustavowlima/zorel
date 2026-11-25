import { describe, expect, test } from "bun:test"
import type { AgendaItem } from "@zorel/contracts"
import { onDay, splitDay, startOfDay, weekOf } from "./agenda.ts"

const item = (id: string, start: number, over: Partial<AgendaItem> = {}): AgendaItem => ({ id, kind: "meeting", title: id, start, end: start + 1800_000, ...over })

describe("agenda", () => {
  test("the week is Monday to Sunday", () => {
    const week = weekOf(new Date(2026, 10, 25, 15).getTime()) // Wednesday
    expect(week.map((d) => new Date(d).getDate())).toEqual([23, 24, 25, 26, 27, 28, 29])
    expect(weekOf(new Date(2026, 10, 29).getTime())[0]).toBe(new Date(2026, 10, 23).getTime()) // Sunday
  })
  test("today splits into next, later and earlier; routines are never next", () => {
    const day = startOfDay(new Date(2026, 10, 25).getTime())
    const h = (n: number) => day + n * 3600_000
    const items = [item("daily", h(9)), item("brief", h(8), { kind: "routine" }), item("loja", h(10)), item("one", h(14)), item("close", h(17), { kind: "routine" })]
    const { next, later, earlier } = splitDay(onDay(items, day), h(9.75))
    expect(next?.id).toBe("loja")
    expect(later.map((i) => i.id)).toEqual(["one", "close"])
    expect(earlier.map((i) => i.id)).toEqual(["brief", "daily"])
  })
  test("a meeting in progress is next", () => {
    expect(splitDay([item("a", 1000)], 1500).next?.id).toBe("a")
    expect(splitDay([item("a", 1000)], 1000 + 1800_000).next).toBeUndefined()
  })
})
