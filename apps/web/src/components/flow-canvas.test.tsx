import { render, screen } from "@testing-library/react"
import { beforeAll, expect, test } from "vitest"
import { FlowCanvas } from "./flow-canvas"

beforeAll(() => {
  // jsdom has no layout engine: React Flow measures its container with these.
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.DOMMatrixReadOnly = class {
    m22 = 1
  } as never
})

test("the canvas draws the nodes it is given", () => {
  render(
    <div style={{ width: 600, height: 400 }}>
      <FlowCanvas
        nodes={[
          { id: "a", position: { x: 0, y: 0 }, data: { label: "Start" } },
          { id: "b", position: { x: 200, y: 0 }, data: { label: "Send a message" } }
        ]}
        edges={[{ id: "ab", source: "a", target: "b" }]}
      />
    </div>
  )
  expect(screen.getByText("Start")).toBeTruthy()
  expect(screen.getByText("Send a message")).toBeTruthy()
})
