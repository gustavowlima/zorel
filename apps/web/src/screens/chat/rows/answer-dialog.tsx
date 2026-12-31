// What a part of a request asks the person, answered over the chat so nothing in it moves (spec 062): the small button that
// says something waits, and the dialog it opens, with the same words and buttons the request has in a reply.
import { t } from "@zorel/i18n"
import { Close } from "@zorel/icons"
import { AgentFace, Button, Dialog, DialogActions, IconButton, cx } from "@zorel/ui"
import { isQuestion } from "../../../shell/rules"
import { ApprovalCard, QuestionActions, QuestionBody, useAnswer } from "../../inbox/approval-card"
import { toneOf, useChatCtx } from "../chat-context"
import { m } from "../messages"
import type { Approval } from "../types"
import { isYesNo, YesNoActions, YesNoBody, yesNoDoing } from "./request-card"

/** Something waits for the person: a word in amber where the state would be, as tall as the line it is on. */
export function AnswerButton({ approval, about, onPress, className }: { approval: Approval; about: string; onPress: () => void; className?: string }) {
  const label = m(isQuestion(approval) ? "answer" : "review")
  return (
    <Button size="xs" aria-label={m("answerAbout", { label, about })} className={cx("flex-none bg-warning-soft text-warning", className)} onPress={onPress}>
      {label}
    </Button>
  )
}

function QuestionPart({ approval, onDone }: { approval: Approval; onDone: () => void }) {
  const { actions, drafts } = useChatCtx()
  const answer = useAnswer(approval, (...said) => (actions.decide(...said), onDone()), drafts[approval.id], (d) => actions.draft(approval.id, d))
  return (
    <>
      <QuestionBody answer={answer} />
      <DialogActions><QuestionActions answer={answer} size="sm" /></DialogActions>
    </>
  )
}

export function AnswerDialog({ approval, about, onClose }: { approval: Approval; about: string; onClose: () => void }) {
  const { agents, actions } = useChatCtx()
  const tone = toneOf(agents, approval.agentId)
  const decide: typeof actions.decide = (...said) => (actions.decide(...said), onClose())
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
            <p className="m-0 truncate text-small leading-small text-fg-muted">{isYesNo(approval) ? `${yesNoDoing(approval, tone.name)} · ${about}` : about}</p>
          </div>
          <IconButton icon={Close} label={t("common.close")} onPress={onClose} />
        </div>
      )}
    >
      {isQuestion(approval) ? (
        <QuestionPart key={approval.id} approval={approval} onDone={onClose} />
      ) : isYesNo(approval) ? (
        <>
          <YesNoBody approval={approval} />
          <YesNoActions approval={approval} decide={decide} />
        </>
      ) : (
        <ApprovalCard approval={approval} onDecide={decide} />
      )}
    </Dialog>
  )
}
