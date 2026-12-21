import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, test } from "vitest"
import { PasswordStrength } from "./password-strength"

afterEach(cleanup)
const meter = () => screen.getByRole("meter", { name: "Password strength" })
const filled = () => screen.getAllByTestId("strength-step").filter((s) => s.hasAttribute("data-on")).length

test("empty: no fill, no label, the minimum hint", () => {
  render(<PasswordStrength password="" />)
  expect(meter().getAttribute("aria-valuenow")).toBe("0")
  expect(filled()).toBe(0)
  expect(screen.getByText("At least 12 characters")).toBeTruthy()
})

test("weak: one word, one hint, steps by level", () => {
  render(<PasswordStrength password="demo12345678" />)
  expect(meter().getAttribute("aria-valuetext")).toBe("Weak")
  expect(meter().getAttribute("aria-valuenow")).toBe("2")
  expect(filled()).toBe(2)
  expect(screen.getByText("Avoid common passwords")).toBeTruthy()
})

test("good: three steps and advice for reaching strong", () => {
  render(<PasswordStrength password={["kQ7mP2", "xW9vLt"].join("")} />)
  expect(meter().getAttribute("aria-valuetext")).toBe("Good")
  expect(filled()).toBe(3)
  expect(screen.getByText("Add more characters or a few words")).toBeTruthy()
})

test("strong: full, labelled, announced politely, no hint", () => {
  const { container } = render(<PasswordStrength password={["Tr0ub4dor&3", "horse", "staple"].join("-")} />)
  expect(meter().getAttribute("aria-valuetext")).toBe("Strong")
  expect(filled()).toBe(4)
  expect(container.querySelector("[aria-live=polite]")?.textContent).toBe("Strong")
  expect(container.querySelector("p")?.textContent).toBe("")
})

test("a name typed beside it counts against it", () => {
  render(<PasswordStrength password="MariaSilva!9382x" related={["Maria Silva"]} />)
  expect(screen.getByText("Don't use your name or e-mail")).toBeTruthy()
})
