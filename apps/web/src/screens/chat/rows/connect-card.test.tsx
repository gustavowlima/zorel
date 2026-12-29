import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, expect, test, vi } from "vitest"
import type { Approval } from "../../../shell/types"
import { isConnect } from "../../../shell/rules"
import { ConnectCard } from "./connect-card"

afterEach(cleanup)

test("a Connect card names the service and answers Connect or Not now", () => {
  setLocale("en")
  const approval = { id: "a1", tool: "zorel_connect", summary: "Notion" } as Approval
  expect(isConnect(approval)).toBe(true)
  const onConnect = vi.fn()
  const onDecline = vi.fn()
  render(<ConnectCard approval={approval} onConnect={onConnect} onDecline={onDecline} />)
  expect(screen.getByText("Notion")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Connect" }))
  fireEvent.click(screen.getByRole("button", { name: "Ignore" }))
  expect(onConnect).toHaveBeenCalledOnce()
  expect(onDecline).toHaveBeenCalledOnce()
})

test("an MCP server asked by its address is called by its host", () => {
  setLocale("en")
  render(<ConnectCard approval={{ id: "a1", tool: "zorel_connect", summary: "https://demo.acme.com/mcp" } as Approval} onConnect={() => {}} onDecline={() => {}} />)
  expect(screen.getByText("demo.acme.com")).toBeTruthy()
})
