// What a part of a request asks the person, answered over the chat so nothing in it moves (spec 062): the small button that
// says something waits, and the dialog it opens, with the same words and buttons the request has in a reply.
import { t } from "@zorel/i18n"
import { Close } from "@zorel/icons"
import { AgentFace, Button, Dialog, IconButton, cx } from "@zorel/ui"
import { isQuestion } from "../../../shell/rules"
import { toneOf, useChatCtx } from "../chat-context"
import { m } from "../messages"
import type { Approval } from "../types"
import { RequestCard } from "./request-card"

/** Something waits for the person: a word in amber where the state would be, as tall as the line it is on. */
export function AnswerButton({ approval, about, onPress, className }: { approval: Approval; about: string; onPress: () => void; className?: string }) {
  const label = m(isQuestion(approval) ? "answer" : "review")
  return (
    <Button size="xs" aria-label={m("answerAbout", { label, about })} className={cx("flex-none bg-warning-soft text-warning", className)} onPress={onPress}>
      {label}
    </Button>
  )
}

export function AnswerDialog({ approval, about, onClose }: { approval: Approval; about: string; onClose: () => void }) {
  const { agents, actions } = useChatCtx()
  const tone = toneOf(agents, approval.agentId)
  return (
    <Dialog
      title={tone.name}
      isOpen
      onClose={onClose}
      header={(title) => (
        <div className="flex items-center gap-3">
          <AgentFace {...tone} size={28} />
          <div className="min-w-0 flex-1 [&_.zr-dialog-title]:text-body [&_.zr-dialog-title]:leading-5">
            {title}
            <p className="m-0 truncate text-small leading-small text-fg-muted">{about}</p>
          </div>
          <IconButton icon={Close} label={t("common.close")} onPress={onClose} />
        </div>
      )}
    >
      <RequestCard key={approval.id} approval={approval} look="bare" decide={(...said) => (actions.decide(...said), onClose())} />
    </Dialog>
  )
}
