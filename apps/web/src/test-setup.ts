import { configure } from "@testing-library/react"
import { afterAll } from "vitest"

// With every file running at once, a lazily imported piece can take more than the default second to arrive.
configure({ asyncUtilTimeout: 5000 })

// jsdom has no layout engine and no CSS API: the pieces React Aria and React Flow read.
const css = (globalThis as { CSS?: { escape?: (value: string) => string } }).CSS
if (!css?.escape) {
  Object.defineProperty(globalThis, "CSS", { value: { escape: (value: string) => value.replace(/[^\w-]/g, "\\$&"), supports: () => false }, configurable: true })
}

// jsdom has no Web Animations: React Aria asks for an element's animations when it enters or leaves.
if (!Element.prototype.getAnimations) Element.prototype.getAnimations = () => []

// jsdom has no ResizeObserver: the artifact docks measure their slot with one. Tests that need real callbacks stub their own.
if (!globalThis.ResizeObserver) globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }

// The document editor works on timers of its own (ProseMirror 20 ms after a change, its bubble menu 100 ms): past the file's
// end jsdom is gone and the run fails with "document is not defined". The real timer is kept here, a test may leave fake ones on.
const later = globalThis.setTimeout
afterAll(() => new Promise<void>((done) => void later(done, 150)))
