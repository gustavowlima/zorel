import { setLocale } from "@zorel/i18n"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter, useLocation } from "react-router"
import { afterEach, beforeEach, expect, test } from "vitest"
import { Starter, STARTER_PATH } from "./starter"

beforeEach(() => { setLocale("en"); localStorage.clear() })
afterEach(cleanup)

function Where() {
  const { pathname, search } = useLocation()
  return <output>{pathname + search}</output>
}
const open = () => render(<MemoryRouter><Starter /><Where /></MemoryRouter>)

test("the example opens the editor with the suggested slot", () => {
  open()
  fireEvent.click(screen.getByRole("button", { name: "Set up this example" }))
  expect(screen.getByRole("status").textContent).toBe(STARTER_PATH)
})

test("a dismissed example stays away", () => {
  open()
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }))
  expect(screen.queryByText("Monday summary")).toBeNull()
  cleanup()
  open()
  expect(screen.queryByText("Monday summary")).toBeNull()
})
