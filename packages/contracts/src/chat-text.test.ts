import { expect, test } from "bun:test"
import { browserUse } from "./chat-text"

const step = (tool: string, args = "{}", result = "") => ({ tool, args, result })

test("a reply's browser: its last action and the last address a step opened", () => {
  expect(browserUse([step("bash")])).toBeUndefined()
  const steps = [step("browser_navigate", '{"url":"https://a.example/x"}'), step("browser_navigate", '{"url":"https://user:pw@www.b.example:8080/y?z"}'), step("browser_snapshot")]
  expect(browserUse(steps)).toEqual({ did: "read", title: undefined, host: "b.example" })
  expect(browserUse([step("browser_navigate", '{"url":"https://cut')])).toEqual({ did: "navigate", title: undefined, host: undefined })
  expect(browserUse([step("browser_evaluate")])).toEqual({ did: "steps", title: undefined, host: undefined })
  // Where it really ended (after a redirect or a click) is in the step's result.
  const went = [step("browser_navigate", '{"url":"https://a.example"}', "Opened A — https://a.example/"), step("browser_click", "{}", "Clicked. Now: Delivery — fast — https://www.b.example/x"), step("browser_scroll")]
  expect(browserUse(went)).toEqual({ did: "scroll", title: "Delivery — fast", host: "b.example" })
  // Looking at the tabs opened no page; a tab opened at an address did.
  expect(browserUse([step("browser_tabs"), step("browser_tabs", '{"action":"new"}')])).toBeUndefined()
  expect(browserUse([step("browser_tabs", '{"action":"new","url":"https://a.example/x"}'), step("browser_tabs")])).toEqual({ did: "navigate", title: undefined, host: "a.example" })
})
