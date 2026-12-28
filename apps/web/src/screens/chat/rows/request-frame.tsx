// The frame of what an agent asks, before and after the answer, so both read as the same card: who asks and what for, the
// request in the same text column, and a foot with the buttons (`open`) or the answer (`answered`: smaller face, no fill).
import { AgentFace, cx } from "@zorel/ui"
import type { ReactNode } from "react"
import { toneOf, useChatCtx } from "../chat-context"
import { ENTER, RowCard } from "./parts"

const LOOKS = {
  open: { card: cx("bg-surface", ENTER), head: "items-center px-4 pt-3.5", face: 28, who: "flex-col", name: "text-body leading-5 text-fg", doing: "leading-small", body: "gap-3 pt-3 pr-4 pb-4 pl-14 phone:pl-4" },
  answered: { card: "bg-canvas", head: "items-center px-4 pt-3", face: 24, who: "flex-wrap items-baseline gap-x-1.5", name: "text-body-sm text-fg-secondary", doing: "", body: "gap-2 pt-2 pr-4 pb-3 pl-13" }
} as const
type Look = keyof typeof LOOKS

export function RequestFrame({ look, agentId, doing, label, children }: { look: Look; agentId: string | null; doing: string; label: string; children: ReactNode }) {
  const tone = toneOf(useChatCtx().agents, agentId)
  const s = LOOKS[look]
  return (
    <RowCard role={look === "open" ? "region" : "group"} aria-label={label} className={cx("flex w-full max-w-150 flex-col self-start overflow-hidden", s.card)}>
      <div className={cx("flex gap-3", s.head)}>
        <AgentFace {...tone} size={s.face} />
        <div className={cx("flex min-w-0 flex-1", s.who)}>
          <strong className={cx("min-w-0 truncate font-semibold", s.name)}>{tone.name}</strong>
          <span className={cx("min-w-0 text-small text-fg-muted wrap-anywhere", s.doing)}>{doing}</span>
        </div>
      </div>
      {children}
    </RowCard>
  )
}

RequestFrame.Body = function Body({ look, children }: { look: Look; children: ReactNode }) {
  return <div className={cx("flex flex-col", LOOKS[look].body)}>{children}</div>
}

/** The band under the hairline, tied to the request above it. */
export const FOOT = "flex items-center gap-x-4 gap-y-2 border-t border-border px-4"
/** The same band with the answer in it: its mark under the face, its words in the text column. */
export const ANSWER = cx(FOOT, "min-h-(--control-h) py-1.5 pl-5 text-small")
