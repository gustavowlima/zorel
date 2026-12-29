// A reply's frame (prototype): the head is the face, the name (500) and the time (muted) on one line, and the column sits
// under it, inset by the face and its gap, with a thin line in the agent's colour down its length.
import { AgentFace, cx } from "@zorel/ui"
import { usePhone } from "../../../shell/phone-nav"
import { AgentHover } from "./agent-card"
import type { ReactNode } from "react"

/** The time and the model show only while the pointer or the keyboard is on the reply (`group/row`), always on a screen with no hover. */
const META = "text-small opacity-0 transition-opacity duration-(--dur-fast) group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(hover:none)]:opacity-100"

export type FaceState = "idle" | "working" | "waiting"

export interface Who {
  name: string
  /** Who it is, for the card on hover; without it the head is plain. */
  agentId?: string | null | undefined
  color: string | null | undefined
  position: number
  model?: string | undefined
}

export function ReplyFrame({ who, time, state = "idle", column, tail }: { who: Who | undefined; time?: string | undefined; state?: FaceState; column: ReactNode; tail?: ReactNode }) {
  const phone = usePhone()
  return (
    <div className="flex max-w-205 flex-col gap-2 phone:gap-1" data-face={state}>
      {who ? (
        <div className="flex items-center gap-2">
          <AgentHover agentId={who.agentId}>
            <span className="inline-flex rounded-full data-[state=working]:animate-[chat-breathe_2.4s_ease-in-out_infinite] motion-reduce:animate-none" data-state={state}>
              <AgentFace name={who.name} color={who.color} position={who.position} size={phone ? 24 : 36} working={state === "working"} />
            </span>
            <span className="text-body leading-body font-medium">{who.name}</span>
          </AgentHover>
          {time ? <span className={cx(META, "text-fg-muted")}>{time}</span> : null}
          {who.model ? <span className={cx(META, "text-fg-dim phone:hidden")}>{who.model}</span> : null}
        </div>
      ) : null}
      <div className="relative">
        <div className="flex min-w-0 flex-col gap-2 pl-11 leading-body phone:pl-0 text-fg-secondary">{column}</div>
      </div>
      {tail ? <div className="-mt-1.5 flex flex-col gap-2 pl-8.5 phone:pl-0">{tail}</div> : null}
    </div>
  )
}

/** A centred line in the timeline (handoffs, failover moves, an agent's own copy): hairlines either side. */
export function Separator({ text }: { text: string }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: the separator carries a text label, which an hr cannot hold.
    <div className="flex items-center gap-3 text-fg-muted" role="separator" aria-label={text}>
      <span className="h-px flex-1 bg-border" />
      <p className="m-0 max-w-144 text-center">{text}</p>
      <span className="h-px flex-1 bg-border" />
    </div>
  )
}
