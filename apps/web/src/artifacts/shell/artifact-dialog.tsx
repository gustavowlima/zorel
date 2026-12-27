// An artifact over the screen the person is on (a chat): the same shell as beside the list, with Expand to its own page.
// Not @zorel/ui's Dialog: that one makes everything outside it inert and closes on any Escape, and an editor's menus and
// floating bars live on the body and use Escape themselves. Here only the app behind (#root) is inert, so they keep working.
import { useEffect, useRef } from "react"
import { createPortal } from "react-dom"
import { useNavigate } from "react-router"
import { ArtifactShell } from "./artifact-shell"
import { m } from "./messages"

export function ArtifactDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const navigate = useNavigate()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const before = document.activeElement
    const app = document.getElementById("root")
    const was = app?.inert ?? false
    if (app) app.inert = true
    box.current?.focus({ preventScroll: true })
    return () => {
      if (app) app.inert = was
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true })
    }
  }, [])
  return createPortal(
    // The press, not the click: selecting text and letting go over the backdrop must not close it.
    <div className="fixed inset-0 z-100 flex items-center justify-center bg-overlay p-6 animate-fade-in motion-reduce:animate-none max-[720px]:p-3 touch:pt-[calc(0.75rem+var(--safe-t))] touch:pb-[calc(0.75rem+var(--safe-b))]" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={m("open")}
        tabIndex={-1}
        className="flex h-full max-h-240 w-full max-w-300 flex-col overflow-hidden rounded-dialog border border-border-floating bg-dialog shadow-float outline-none animate-pop-in motion-reduce:animate-none"
        // Only from the dialog itself: inside, Escape belongs to the editor (a cell, a selection, a menu).
        onKeyDown={(e) => e.key === "Escape" && e.target === e.currentTarget && onClose()}
      >
        <ArtifactShell id={id} mode="panel" onExpand={() => navigate(`/artifacts/${id}`)} onClose={onClose} />
      </div>
    </div>,
    document.body
  )
}
