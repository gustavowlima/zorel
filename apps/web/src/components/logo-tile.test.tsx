import { cleanup, render } from "@testing-library/react"
import { afterEach, expect, test } from "vitest"
import { LOGOS, LogoTile } from "./logo-tile"

afterEach(cleanup)

const SHIPPED = import.meta.glob("../../public/brand/*/*.svg")

test("a known id shows its logo from the public brand folder", () => {
  const { container } = render(<LogoTile kind="connectors" name="Linear" ids={["linear"]} className="tile" />)
  const img = container.querySelector("img")
  expect(img?.getAttribute("src")).toBe(`${import.meta.env.BASE_URL}brand/connectors/linear.svg`)
  expect(img?.getAttribute("alt")).toBe("")
  expect(container.firstElementChild?.className).toBe("tile logo-tile")
})

test("a name matches when the id does not (Hugging Face → huggingface)", () => {
  const { container } = render(<LogoTile kind="connectors" name="Hugging Face" ids={["hf-custom"]} className="tile" />)
  expect(container.querySelector("img")?.getAttribute("src")).toMatch(/brand\/connectors\/huggingface\.svg$/)
})

test("an unknown id falls back to the letter tile", () => {
  const { container } = render(<LogoTile kind="connectors" name="playwright" className="tile" />)
  expect(container.querySelector("img")).toBeNull()
  expect(container.firstElementChild?.className).toBe("tile")
  expect(container.textContent).toBe("P")
})

test("the table lists exactly the shipped files", () => {
  for (const kind of Object.keys(LOGOS) as (keyof typeof LOGOS)[]) {
    const files = Object.keys(SHIPPED).filter((p) => p.includes(`/brand/${kind}/`)).map((p) => p.slice(p.lastIndexOf("/") + 1, -4))
    expect([...LOGOS[kind]].sort()).toEqual(files.sort())
  }
})
