// Tests of the code editor: it draws in a shadow root and measures its rows, so jsdom needs a hand.
import { waitFor } from "@testing-library/react"
import { fakeViewport } from "../../../components/virtual-test-layout"

export function fakeEditorLayout() {
  fakeViewport()
  window.matchMedia ??= () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) as never
  HTMLCanvasElement.prototype.getContext = () => ({ measureText: (text: string) => ({ width: text.length * 8 }) }) as never
  Element.prototype.scrollTo ??= () => {}
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } } as never
}

/** The editable text of the file, once the editor is attached. */
export const editable = (name: string) =>
  waitFor(() => {
    // jsdom keeps `contentEditable` as a property only.
    const el = [...(document.querySelector("diffs-container")?.shadowRoot?.querySelectorAll<HTMLElement>("[role=textbox]") ?? [])].find((each) => each.contentEditable === "true" && (each.ariaLabel ?? each.getAttribute("aria-label")) === name)
    if (!el) throw new Error(`no editor for ${name}`)
    return el
  }, { timeout: 8000 })
