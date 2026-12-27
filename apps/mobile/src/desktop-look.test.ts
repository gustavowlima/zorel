// The phone wears the desktop's colours and corners. Both lists are copies (React Native reads no CSS), so this fails when
// packages/ui/src/tokens.css changes and they don't.
import { expect, test } from "bun:test"
import { radius } from "./radius"

const ui = new URL("../../../packages/ui/", import.meta.url).pathname

test("the generated colours are the desktop's of today", () => {
  const run = Bun.spawnSync([process.execPath, `${ui}scripts/native-tokens.ts`, "--check"], { stderr: "pipe" })
  expect(run.stderr.toString()).toBe("")
  expect(run.exitCode).toBe(0)
})

test("the corners are the desktop's", async () => {
  const css = await Bun.file(`${ui}src/tokens.css`).text()
  const px = (name: string) => Number(new RegExp(`--radius-${name}: (\\d+)px;`).exec(css)?.[1])
  expect({ card: radius.card, sheet: radius.sheet, composer: radius.composer, bubble: radius.bubble }).toEqual({ card: px("card"), sheet: px("sheet"), composer: px("block"), bubble: px("bubble") })
  expect([radius.control, radius.button, radius.menuItem]).toEqual([px("item"), px("item"), px("item")])
})
