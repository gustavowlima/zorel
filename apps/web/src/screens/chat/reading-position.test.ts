import { describe, expect, test } from "vitest"
import { placeOf, pruneReadings, readReading, writeReading } from "./reading-position"

const memory = () => {
  const data = new Map<string, string>()
  return { data, store: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) } }
}

describe("reading position", () => {
  test("a place is kept per chat and read back as it was", () => {
    const { store } = memory()
    writeReading("a", { atEnd: false, key: "row-7", offset: 42 }, store)
    writeReading("b", { atEnd: false, key: "row-2", offset: 0 }, store)
    expect(readReading("a", store)).toEqual({ atEnd: false, key: "row-7", offset: 42 })
    expect(readReading("b", store)).toEqual({ atEnd: false, key: "row-2", offset: 0 })
    expect(readReading("c", store)).toBeUndefined()
  })

  test("the end is the default, so saving it removes the entry", () => {
    const { store, data } = memory()
    writeReading("a", { atEnd: false, key: "row-7", offset: 1 }, store)
    writeReading("a", { atEnd: true }, store)
    expect(data.size).toBe(0)
    expect(readReading("a", store)).toBeUndefined()
  })

  test("a damaged entry is no place at all", () => {
    const { store, data } = memory()
    for (const raw of ["not json", "null", "[]", '{"atEnd":false}', '{"atEnd":false,"key":"","offset":1}', '{"atEnd":false,"key":"r","offset":-3}', '{"atEnd":false,"key":"r","offset":"9"}', '{"atEnd":"yes"}']) {
      data.set("zorel.reading.a", raw)
      expect(readReading("a", store)).toBeUndefined()
    }
    data.set("zorel.reading.a", '{"atEnd":true}')
    expect(readReading("a", store)).toEqual({ atEnd: true })
  })

  test("blocked storage never throws", () => {
    const blocked = { getItem: () => { throw new Error("denied") }, setItem: () => { throw new Error("denied") }, removeItem: () => { throw new Error("denied") } }
    expect(readReading("a", blocked)).toBeUndefined()
    expect(() => writeReading("a", { atEnd: false, key: "r", offset: 1 }, blocked)).not.toThrow()
  })

  test("places of chats that no longer exist are pruned, the rest and other keys stay", () => {
    const { data, store } = memory()
    writeReading("kept", { atEnd: false, key: "r", offset: 1 }, store)
    writeReading("gone", { atEnd: false, key: "r", offset: 1 }, store)
    data.set("zorel.draft.gone", "text")
    const keys = () => [...data.keys()]
    pruneReadings(new Set(["kept"]), { get length() { return data.size }, key: (i: number) => keys()[i] ?? null, removeItem: store.removeItem })
    expect(keys().sort()).toEqual(["zorel.draft.gone", "zorel.reading.kept"])
  })

  test("pruning in blocked storage never throws", () => {
    const blocked = { length: 1, key: () => { throw new Error("denied") }, removeItem: () => {} }
    expect(() => pruneReadings(new Set(), blocked)).not.toThrow()
  })
})

describe("the place kept for what is on screen", () => {
  const rows = [{ key: "m1", kind: "message" }, { key: "note-0", kind: "note" }, { key: "m2", kind: "message" }, { key: "t9", kind: "live" }]
  test("a message is kept as it is, with its offset (never below zero)", () => {
    expect(placeOf({ key: "m2", offset: 30 }, rows)).toEqual({ atEnd: false, key: "m2", offset: 30 })
    expect(placeOf({ key: "m2", offset: -4 }, rows)).toEqual({ atEnd: false, key: "m2", offset: 0 })
  })
  test("a note or the live reply is kept as the message above it", () => {
    expect(placeOf({ key: "note-0", offset: 9 }, rows)).toEqual({ atEnd: false, key: "m1", offset: 0 })
    expect(placeOf({ key: "t9", offset: 9 }, rows)).toEqual({ atEnd: false, key: "m2", offset: 0 })
  })
  test("nothing to keep without a message above, or when the row is unknown", () => {
    expect(placeOf({ key: "x", offset: 0 }, rows)).toBeUndefined()
    expect(placeOf({ key: "n", offset: 0 }, [{ key: "n", kind: "note" }])).toBeUndefined()
    expect(placeOf(undefined, rows)).toBeUndefined()
  })
})
