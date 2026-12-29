// The app on a phone (a window up to 760px): the sidebar is a drawer over the screen, opened from the top bar, and the app is as
// tall as what the keyboard leaves.
import { t } from "@zorel/i18n"
import { PanelLeft } from "@zorel/icons"
import { IconButton } from "@zorel/ui"
import { type ReactNode, useEffect, useState } from "react"
import { Dialog, Modal, ModalOverlay } from "react-aria-components"
import { useShell } from "./store"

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

/** The same line as the `phone:` styles. */
export const usePhone = () => useMedia("(max-width: 760px)")

/** iOS lays its keyboard over the page: the app takes the height that is left, so the message box stays in sight. */
export function useKeyboardRoom(phone: boolean) {
  useEffect(() => {
    const view = window.visualViewport
    if (!phone || !view) return
    const root = document.documentElement
    const fit = () => {
      if (view.scale > 1.01) return // zoomed in by hand
      root.style.setProperty("--app-h", `${view.height}px`)
      if (view.height < window.innerHeight - 100) root.style.setProperty("--safe-b", "0px") // the keyboard is over the home indicator
      else root.style.removeProperty("--safe-b")
      window.scrollTo(0, 0)
    }
    view.addEventListener("resize", fit)
    view.addEventListener("scroll", fit) // a drag with the keyboard open moves the whole page: it comes back
    return () => {
      view.removeEventListener("resize", fit)
      view.removeEventListener("scroll", fit)
      root.style.removeProperty("--app-h")
      root.style.removeProperty("--safe-b")
    }
  }, [phone])
}

export function PhoneNavButton({ onPress }: { onPress: () => void }) {
  const { pending } = useShell()
  return (
    <span className="absolute top-1.5 left-1.5 z-1 inline-flex">
      <IconButton icon={PanelLeft} iconSize={20} label={pending > 0 ? `${t("nav.label")}, ${t("nav.waitingIn", { count: pending })}` : t("nav.label")} className="text-fg-secondary" onPress={onPress} />
      {pending > 0 && <i className="pointer-events-none absolute top-1.5 right-1.5 size-2 rounded-full bg-accent" aria-hidden />}
    </span>
  )
}

export function PhoneNav({ isOpen, onClose, children }: { isOpen: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <ModalOverlay isOpen={isOpen} onOpenChange={(open) => !open && onClose()} isDismissable className="fixed inset-0 z-50 bg-overlay data-[entering]:animate-fade-in data-[exiting]:animate-fade-out">
      <Modal className="h-full w-[min(20rem,86vw)] border-r border-border bg-frame pt-(--safe-t) pb-(--safe-b) pl-(--safe-l) data-[entering]:animate-nav-in data-[exiting]:animate-nav-out">
        <Dialog aria-label={t("nav.label")} className="flex h-full outline-none">{children}</Dialog>
      </Modal>
    </ModalOverlay>
  )
}
