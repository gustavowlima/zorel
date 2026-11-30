import { expect, test, vi } from "vitest"
import { read, readJson, write, type Store } from "./local-store"

const memory = (): Store => {
  const m = new Map<string, string>()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }
}
const blocked: Store = {
  getItem: () => { throw new Error("SecurityError") },
  setItem: () => { throw new Error("QuotaExceededError") },
  removeItem: () => { throw new Error("SecurityError") }
}

test("writes, reads and removes", () => {
  const s = memory()
  write("k", "v", s)
  expect(read("k", s)).toBe("v")
  write("k", null, s)
  expect(read("k", s)).toBeNull()
})

test("readJson parses or falls back on missing and broken values", () => {
  const s = memory()
  expect(readJson("j", { a: 1 }, s)).toEqual({ a: 1 })
  write("j", '{"a":2}', s)
  expect(readJson("j", { a: 1 }, s)).toEqual({ a: 2 })
  write("j", "{nope", s)
  expect(readJson("j", { a: 1 }, s)).toEqual({ a: 1 })
})

test("blocked storage (private mode) never throws", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
  expect(read("k", blocked)).toBeNull()
  expect(readJson("k", 7, blocked)).toBe(7)
  expect(() => write("k", "v", blocked)).not.toThrow()
  expect(() => write("k", null, blocked)).not.toThrow()
  expect(warn).toHaveBeenCalled()
  warn.mockRestore()
})
