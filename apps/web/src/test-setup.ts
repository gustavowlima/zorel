// jsdom has no layout engine and no CSS API: the pieces React Aria and React Flow read.
const css = (globalThis as { CSS?: { escape?: (value: string) => string } }).CSS
if (!css?.escape) {
  Object.defineProperty(globalThis, "CSS", { value: { escape: (value: string) => value.replace(/[^\w-]/g, "\\$&"), supports: () => false }, configurable: true })
}

// jsdom has no Web Animations: React Aria asks for an element's animations when it enters or leaves.
if (!Element.prototype.getAnimations) Element.prototype.getAnimations = () => []
