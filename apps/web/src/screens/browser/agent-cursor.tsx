// Where an agent points on its page: an arrow and its name, both in the agent's colour. Solid with a white edge, so it is
// seen on a light page and on a dark one. `x` and `y` are fractions of the page's picture, which it is laid over.
import { hueColor } from "@zorel/ui"
import type { CSSProperties } from "react"

export function AgentCursor({ name, color, position, x, y }: { name: string; color: string | null | undefined; position: number; x: number; y: number }) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute text-(--hue) drop-shadow-md transition-[left,top] duration-500 ease-out motion-reduce:transition-none"
      style={{ left: `${x * 100}%`, top: `${y * 100}%`, "--hue": hueColor(color, position) } as CSSProperties}
    >
      <svg width="18" height="18" viewBox="0 0 18 18" className="block" aria-hidden="true"><path d="M1.5 1.5 6.4 15.6 9 9.4l6.4-2.6z" fill="currentColor" stroke="white" strokeWidth="1.5" strokeLinejoin="round" /></svg>
      <span className="absolute top-3.5 left-3.5 rounded-full bg-(--hue) px-2 py-0.5 text-small leading-small font-medium whitespace-nowrap text-canvas">{name}</span>
    </div>
  )
}
