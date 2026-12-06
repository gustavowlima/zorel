import { expect, test } from "vitest"
import { toBytes } from "./bytes"

test("every shape the shell sends decodes to the same bytes", () => {
  const want = [104, 105]
  for (const raw of [new Uint8Array(want), new Uint8Array(want).buffer, want, btoa("hi")]) expect([...toBytes(raw)]).toEqual(want)
  expect(() => toBytes({})).toThrow()
})
