import { expect, setSystemTime, test } from "bun:test"
import { claimLimit } from "./devices"

test("refused hits are not kept, and a flood of addresses cannot grow what is", () => {
  const at = (ms: number) => setSystemTime(new Date(1_000_000 + ms))
  try {
    const allowed = claimLimit(2)
    at(0)
    expect([allowed("a"), allowed("a"), allowed("a")]).toEqual([true, true, false])
    at(30_000)
    expect(allowed("a")).toBe(false)
    at(60_001) // the two counted have expired; the refused ones never counted
    expect([allowed("a"), allowed("a"), allowed("a")]).toEqual([true, true, false])
    for (let i = 0; i < 10_000; i++) allowed(`flood ${i}`)
    expect(allowed("a")).toBe(true) // forgotten to make room
  } finally {
    setSystemTime()
  }
})
