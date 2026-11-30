import { render, screen } from "@testing-library/react"
import { beforeAll, expect, test } from "vitest"
import { FlowCanvas } from "./flow-canvas"

beforeAll(() => {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  globalThis.DOMMatrixReadOnly = class { m22 = 1 } as never
})

test("the step flow draws each node through renderNode, with the zoom controls named", () => {
  render(
    <div style={{ width: 600, height: 400 }}>
      <FlowCanvas
        label="Steps as a flow"
        nodes={[{ id: "a", position: { x: 0, y: 0 }, data: { handles: [{ id: "out", type: "source", side: "bottom" }], name: "Start" } }]}
        edges={[]}
        renderNode={(n) => <b>{String((n.data as { name: string }).name)}</b>}
        controls={{ zoomIn: "Zoom in", zoomOut: "Zoom out", fit: "Fit", map: "Map" }}
      />
    </div>
  )
  expect(screen.getByText("Start")).toBeTruthy()
  expect(screen.getByRole("button", { name: "Zoom in" })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Fit" })).toBeTruthy()
  expect(screen.getByRole("group", { name: "Steps as a flow" })).toBeTruthy()
})
