// A reply's frame (prototype): the head is the face, the name (500) and the time (muted) on one line, and the column sits
// under it, inset by the face and its gap, with a thin line in the agent's colour down its length.
import { AgentFace, hueColor } from "@zorel/ui"
import { AgentHover } from "./agent-card"
import type { ReactNode } from "react"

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
  return (
    <div className="chat-reply" data-face={state}>
      {who ? (
        <div className="chat-reply-head">
          <AgentHover agentId={who.agentId}>
            <span className="chat-face" data-state={state}>
              <AgentFace name={who.name} color={who.color} position={who.position} size={36} working={state === "working"} />
            </span>
            <span className="chat-reply-name">{who.name}</span>
          </AgentHover>
          {time ? <span className="chat-reply-time">{time}</span> : null}
          {who.model ? <span className="chat-reply-model">{who.model}</span> : null}
        </div>
      ) : null}
      <div className="chat-reply-body">
        {who ? <span className="chat-reply-line" style={{ background: hueColor(who.color, who.position) }} aria-hidden /> : null}
        <div className="chat-reply-column">{column}</div>
      </div>
      {tail ? <div className="chat-reply-tail">{tail}</div> : null}
    </div>
  )
}

/** A centred line in the timeline (handoffs, failover moves, an agent's own copy): hairlines either side. */
export function Separator({ text }: { text: string }) {
  return (
    <div className="chat-separator" role="separator" aria-label={text}>
      <span />
      <p>{text}</p>
      <span />
    </div>
  )
}
