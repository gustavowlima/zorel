// jsdom has no layout: for a windowed list to mount rows, every element needs a viewport. Call it in a `beforeEach`.
export function fakeViewport(height = 600) {
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => height })
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 800 })
  Object.defineProperty(Element.prototype, "clientHeight", { configurable: true, get: () => height })
  HTMLElement.prototype.getBoundingClientRect = () => ({ width: 800, height, top: 0, left: 0, right: 800, bottom: height, x: 0, y: 0, toJSON: () => ({}) })
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as never
}
