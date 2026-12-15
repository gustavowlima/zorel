import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, test } from "vitest"
import { PinPreview } from "./pin-preview"

afterEach(cleanup)

test("the preview of a pin shows who said it and the text, and counts the replies", () => {
  const thread = {
    id: "t1", status: "open", anchor: { kind: "board", x: 0, y: 0 },
    comments: [
      { id: "c1", author: { kind: "person", id: "u1" }, body: "ajustar a cor", createdAt: Date.now() },
      { id: "c2", author: { kind: "person", id: "u1" }, body: "feito", createdAt: Date.now() }
    ]
  } as never
  render(<PinPreview thread={thread} at={{ x: 100, y: 100 }} find={() => ({ id: "u1", name: "Gustavo", color: "#888" }) as never} />)
  expect(screen.getByText("Gustavo")).toBeTruthy()
  expect(screen.getByText("ajustar a cor")).toBeTruthy()
  expect(screen.getByText("+1")).toBeTruthy()
})
