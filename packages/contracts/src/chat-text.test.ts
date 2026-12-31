import { expect, test } from "bun:test"
import { browserActions, browserUse } from "./chat-text"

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

test("a reply's browser: each action with what it was on, those of one call too", () => {
  const done = (tool: string, result: string, status = "ok") => ({ tool, result, status })
  const run = '1. Opened Shop — https://shop.example/\n2. Typed in "E-mail".\n3. Clicked "Buy it. Now".\nPage: Thanks — https://shop.example/ok\n1. not a step'
  expect(browserActions([done("bash", "1. Opened"), done("browser_tabs", "No tabs."), done("browser_run", run), done("browser_snapshot", "Page: Thanks — https://shop.example/ok\n- x"), done("browser_click", "timeout", "error")])).toEqual([
    { did: "navigate", about: "Shop", status: "ok" },
    { did: "type", about: "E-mail", status: "ok" },
    { did: "click", about: "Buy it. Now", status: "ok" },
    { did: "read", about: "Thanks", status: "ok" },
    { did: "click", about: "", status: "error" }
  ])
  expect(browserActions([done("browser_run", "", "running")])).toEqual([{ did: "steps", about: "", status: "running" }])
})
