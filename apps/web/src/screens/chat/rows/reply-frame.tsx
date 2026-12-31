// A reply's frame: the face, the name in the agent's colour and the time on one line (and, while it runs, Stop at the far
// right), then the reply under them at the whole width. A reply that goes on from the one above has no such line.
import { AgentFace, cx, hueColor } from "@zorel/ui"
import { AgentHover } from "./agent-card"
import type { CSSProperties, ReactNode } from "react"

export type FaceState = "idle" | "working" | "waiting"

export interface Who {
  name: string
  /** Who it is, for the card on hover; without it the head is plain. */
  agentId?: string | null | undefined
  color: string | null | undefined
  position: number
  model?: string | undefined
}

export function ReplyFrame({ who, time, state = "idle", column, tail, end }: { who: Who | undefined; time?: string | undefined; state?: FaceState; column: ReactNode; tail?: ReactNode; end?: ReactNode }) {
  return (
    <div className="relative flex min-w-0 flex-col" data-face={state}>
      {who ? (
        <div className="mb-3 flex items-center gap-2.5">
          <AgentFace name={who.name} color={who.color} position={who.position} size={28} working={state === "working"} />
          <AgentHover agentId={who.agentId}>
            <span className="relative touch:after:absolute touch:after:-inset-x-2 touch:after:-inset-y-3 text-body leading-body font-semibold text-[color-mix(in_srgb,var(--hue)_62%,white)]" style={{ "--hue": hueColor(who.color, who.position) } as CSSProperties}>{who.name}</span>
          </AgentHover>
          {time ? <span className="text-small leading-body text-fg-muted tabular-nums">{time}</span> : null}
          {/* The model shows only while the pointer or the keyboard is on the reply; a screen with no hover shows it. */}
          {who.model ? <span className={cx("truncate text-small leading-body text-fg-dim opacity-0 transition-opacity duration-(--dur-fast) group-hover/row:opacity-100 group-focus-within/row:opacity-100 motion-reduce:transition-none phone:hidden [@media(hover:none)]:opacity-100")}>{who.model}</span> : null}
          {end ? <span className="-my-1 ml-auto flex-none">{end}</span> : null}
        </div>
      ) : null}
      <div className="flex min-w-0 flex-col gap-4 text-body leading-lead text-fg">{column}</div>
      {tail}
    </div>
  )
}

/** A centred line in the timeline (handoffs, failover moves, an agent's own copy): hairlines either side. */
export function Separator({ text }: { text: string }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: the separator carries a text label, which an hr cannot hold.
    <div className="flex items-center gap-3 text-fg-muted" role="separator" aria-label={text}>
      <span className="h-px flex-1 bg-border" />
      <p className="m-0 max-w-144 text-center text-small">{text}</p>
      <span className="h-px flex-1 bg-border" />
    </div>
  )
}
