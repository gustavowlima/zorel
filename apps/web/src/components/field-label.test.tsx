import { cleanup, render, screen } from "@testing-library/react"
import { Field } from "@zorel/ui"
import { afterEach, expect, test } from "vitest"

afterEach(cleanup)

test("a hidden label is visually hidden but still names the field", () => {
  render(<Field label="Cor de ação" hideLabel value="" onChange={() => {}} />)
  expect(screen.getByRole("textbox", { name: "Cor de ação" })).toBeTruthy()
  expect(screen.getByText("Cor de ação").className).toContain("zr-visually-hidden")
})

test("a label that is not hidden stays visible", () => {
  render(<Field label="Chave do bot" value="" onChange={() => {}} />)
  expect(screen.getByRole("textbox", { name: "Chave do bot" })).toBeTruthy()
  expect(screen.getByText("Chave do bot").className).not.toContain("zr-visually-hidden")
})
