// A React root on the body for a popup that a ProseMirror plugin opens (the "/" menu, the "@" link picker): the plugin lives
// outside the editor's React tree, so each popup draws itself in a root of its own. `show(null)` removes it.
import type { ReactNode } from "react"
import { createRoot } from "react-dom/client"

export function createPopupHost(): { show: (node: ReactNode | null) => void } {
  let host: HTMLDivElement | null = null
  let root: ReturnType<typeof createRoot> | null = null
  return {
    show(node) {
      if (node === null) {
        root?.unmount()
        host?.remove()
        host = null
        root = null
        return
      }
      if (!host) {
        host = document.createElement("div")
        document.body.append(host)
        root = createRoot(host)
      }
      root!.render(node)
    }
  }
}
