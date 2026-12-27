import { expect, test } from "bun:test"
import { browserUse } from "./chat-text"

const step = (tool: string, args = "{}") => ({ tool, args })

test("a reply's browser: its last action and the last address a step opened", () => {
  expect(browserUse([step("bash")])).toBeUndefined()
  const steps = [step("browser_navigate", '{"url":"https://a.example/x"}'), step("browser_navigate", '{"url":"https://user:pw@www.b.example:8080/y?z"}'), step("browser_snapshot")]
  expect(browserUse(steps)).toEqual({ did: "read", host: "b.example" })
  expect(browserUse([step("browser_navigate", '{"url":"https://cut')])).toEqual({ did: "navigate", host: undefined })
  expect(browserUse([step("browser_evaluate")])).toEqual({ did: "steps", host: undefined })
})
