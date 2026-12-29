import { setLocale } from "@zorel/i18n"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter, useLocation } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

vi.mock("../../engine", () => ({ engine: { changes: () => () => {} } }))

import { Starters } from "./starters"

beforeEach(() => setLocale("en"))
afterEach(cleanup)

function Where() {
  return <output>{useLocation().search}</output>
}

test("picking a template asks the modal for that template", () => {
  render(<MemoryRouter initialEntries={["/agents"]}><Starters /><Where /></MemoryRouter>)
  fireEvent.click(screen.getByTestId("template-researcher"))
  expect(screen.getByRole("status").textContent).toBe("?newAgent=1&template=researcher")
})
