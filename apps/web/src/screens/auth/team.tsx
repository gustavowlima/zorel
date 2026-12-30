import { useEffect, useRef } from "react"
import { AgentFace } from "@zorel/ui/auth"

// The names every new Zorel starts with. Never the account's own agents: before signing in, the page shows nothing of it.
const TEAM = [["Bia", "rose"], ["Téo", "coral"], ["Rafa", "aqua"], ["Luna", "iris"], ["Lia", "orchid"]] as const
const REACH = 2.6 // how far the eyes go, in the face's own 24 by 24 box

/** Five agents above the form: they follow the pointer and what is typed, close their eyes for a password (`shut`), and hop on the way in (`arrived`). */
export function Team({ shut, arrived }: { shut: boolean; arrived: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "off") return
    const look = (x: number, y: number) => {
      for (const face of box.current?.children ?? []) {
        const r = face.getBoundingClientRect()
        const dx = x - r.left - r.width / 2
        const dy = y - r.top - r.height / 2
        const far = Math.hypot(dx, dy) || 1
        const k = (Math.min(1, far / 160) * REACH) / far
        ;(face as HTMLElement).style.setProperty("--x", `${(dx * k).toFixed(2)}px`)
        ;(face as HTMLElement).style.setProperty("--y", `${(dy * k).toFixed(2)}px`)
      }
    }
    const onMove = (e: PointerEvent) => look(e.clientX, e.clientY)
    // About where the text ends: close enough for a glance.
    const onType = (e: Event) => {
      if (!(e.target instanceof HTMLInputElement)) return
      const r = e.target.getBoundingClientRect()
      look(r.left + Math.min(14 + e.target.value.length * 8, r.width - 28), r.top + r.height / 2)
    }
    window.addEventListener("pointermove", onMove)
    document.addEventListener("focusin", onType)
    document.addEventListener("input", onType)
    return () => {
      window.removeEventListener("pointermove", onMove)
      document.removeEventListener("focusin", onType)
      document.removeEventListener("input", onType)
    }
  }, [])
  return (
    <div ref={box} className="zr-team" data-shut={shut || undefined} data-in={arrived || undefined} aria-hidden>
      {TEAM.map(([name, color], n) => (
        <span key={name} style={{ "--n": n } as React.CSSProperties}>
          <AgentFace name={name} color={color} size={48} />
        </span>
      ))}
    </div>
  )
}
