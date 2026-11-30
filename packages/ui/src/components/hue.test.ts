import { expect, test } from "bun:test"
import { agentHue, contrastWithWhite, fit, hueKey, MIN_EYE_CONTRAST, parseHue, parseRgb, readTyped, strip, type Rgb } from "./hue.ts"

test("an uncoloured agent keeps the hue of its place and a chosen one wins", () => {
  expect(agentHue(null, 0)).toEqual({ kind: "named", index: 0 })
  expect(agentHue(undefined, 7)).toEqual({ kind: "named", index: 1 }) // places cycle over the six old hues
  expect(agentHue("slate", 0)).toEqual({ kind: "named", index: 11 })
  expect(agentHue("nonsense", 2)).toEqual({ kind: "named", index: 2 }) // unreadable: its place's hue
})

test("a colour round-trips through its key", () => {
  for (const value of ["lavender", "coral", "sky", "slate", "#8a6fd1"]) {
    const hue = parseHue(value)!
    expect(parseHue(hueKey(hue))).toEqual(hue)
  }
  expect(parseHue("#8A6FD1")).toEqual(parseHue("#8a6fd1"))
  for (const bad of ["", "blue", "#abc", "8a6fd1", "#8a6fd1ff"]) expect(parseHue(bad)).toBeUndefined()
})

test("a colour of one's own is fitted so the eyes read on it", () => {
  const cases: Rgb[] = [[255, 255, 255], [255, 255, 0], [0, 0, 0], [0, 0, 255], [255, 0, 0], [0, 255, 0], [18, 18, 20]]
  for (const rgb of cases) expect(contrastWithWhite(fit(rgb))).toBeGreaterThanOrEqual(MIN_EYE_CONTRAST)
  const close = (a: Rgb, b: Rgb) => a.every((x, i) => Math.abs(x - b[i]!) <= 2)
  const lavender: Rgb = [0xb6, 0xa3, 0xf0]
  expect(close(fit(lavender), lavender)).toBe(true) // already in the family
  const once = fit([40, 90, 250])
  expect(close(fit(once), once)).toBe(true)
})

test("the hue strip goes round the circle in the family", () => {
  const colours = strip(24)
  expect(colours).toHaveLength(24)
  for (const rgb of colours) expect(contrastWithWhite(rgb)).toBeGreaterThanOrEqual(MIN_EYE_CONTRAST)
  expect(colours[0]).not.toEqual(colours[12]!)
})

test("a typed colour is fitted and a wrong one is said", () => {
  expect(readTyped("")).toEqual({ rgb: undefined, invalid: false })
  expect(readTyped("#zzz")).toEqual({ rgb: undefined, invalid: true })
  expect(readTyped("#ffff00").rgb).not.toEqual([255, 255, 0]) // too light for the eyes
  expect(readTyped("b6a3f0").rgb).toBeDefined() // the # is optional
  expect(parseRgb("#8A6FD1")).toEqual([0x8a, 0x6f, 0xd1])
})
