// The app on a phone (a window up to 760px): when it is one, and as tall as what the keyboard leaves. Its navigation is phone-tabs.tsx.
import { useEffect, useState } from "react"

export function useMedia(query: string) {
  const [matches, setMatches] = useState(() => typeof matchMedia === "function" && matchMedia(query).matches)
  useEffect(() => {
    if (typeof matchMedia !== "function") return
    const list = matchMedia(query)
    const on = () => setMatches(list.matches)
    on()
    list.addEventListener("change", on)
    return () => list.removeEventListener("change", on)
  }, [query])
  return matches
}

export { usePhone } from "@zorel/ui"

/** iOS lays its keyboard over the page: the app takes the height that is left, so the message box stays in sight. */
export function useKeyboardRoom(phone: boolean) {
  useEffect(() => {
    const view = window.visualViewport
    if (!phone || !view) return
    const root = document.documentElement
    const fit = () => {
      if (view.scale > 1.01) return // zoomed in by hand
      root.style.setProperty("--app-h", `${view.height}px`)
      const typing = view.height < window.innerHeight - 100
      root.toggleAttribute("data-keyboard", typing)
      if (typing) root.style.setProperty("--safe-b", "0px") // the keyboard is over the home indicator
      else root.style.removeProperty("--safe-b")
      window.scrollTo(0, 0)
    }
    view.addEventListener("resize", fit)
    view.addEventListener("scroll", fit) // a drag with the keyboard open moves the whole page: it comes back
    return () => {
      view.removeEventListener("resize", fit)
      view.removeEventListener("scroll", fit)
      root.style.removeProperty("--app-h")
      root.removeAttribute("data-keyboard")
      root.style.removeProperty("--safe-b")
    }
  }, [phone])
}
