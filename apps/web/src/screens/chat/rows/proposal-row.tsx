// An agent's proposal of new agents (its `zorel_create_agent` request, spec 042): a card at the end of the chat to Create
// or Discard. "Edit first" opens a drawer per proposed agent (its model and what it may reach); Create sends those edits
// as overrides. Any agent may propose; nothing is created until the person approves here.
import { t } from "@zorel/i18n"
import { AgentFace, Button, IconButton } from "@zorel/ui"
import { Pencil } from "lucide-react"
import { useState } from "react"
import { useChatCtx } from "../chat-context"
import { accessKey, factsOf, overridesOf, type DraftEdit, type ProposedAgent } from "../model/builder"
import { proposalOf } from "../model/rules"
import { ProposalEditor } from "./proposal-editor"

export function ProposalRow() {
  const ctx = useChatCtx()
  const approval = proposalOf(ctx.chat.approvals)
  // A new proposal starts from what the agent proposed: the edits belong to one approval.
  const by = ctx.agents.find((a) => a.id === approval?.agentId)?.name ?? ""
  return approval ? <Proposal key={approval.id} by={by} drafts={approval.proposal?.kind === "create" ? approval.proposal.agents : []} /> : null
}

function Proposal({ drafts, by }: { drafts: ReadonlyArray<ProposedAgent>; by: string }) {
  const ctx = useChatCtx()
  const [edits, setEdits] = useState<ReadonlyArray<DraftEdit | undefined>>([])
  const [editing, setEditing] = useState<number>()
  const edit = (i: number, change: DraftEdit) => setEdits((now) => Object.assign([...now], { [i]: { ...now[i], ...change } }))
  const team = drafts.length > 1
  const open = editing === undefined ? undefined : drafts[editing]
  return (
    <section className="chat-proposal" aria-label={t("builder.proposal")}>
      <header className="chat-proposal-head">
        <h3>{t("builder.proposal")}</h3>
        {team ? <p>{t("builder.teamHint")}</p> : null}
      </header>
      <ul>
        {drafts.map((draft, i) => {
          const facts = factsOf(draft, edits[i], ctx.models)
          return (
            <li key={i}>
              <AgentFace name={draft.name} position={ctx.agents.length + i} size={36} />
              <div className="chat-proposal-main">
                <strong>{draft.name}</strong>
                <p className="chat-proposal-role">{draft.title ? `${draft.title} · ${t("builder.proposedBy", { name: by })}` : t("builder.proposedBy", { name: by })}</p>
                {draft.description ? <p className="chat-proposal-about">{draft.description}</p> : null}
                <p className="chat-proposal-facts">
                  {[facts.model, t(accessKey(facts.access)), facts.powers > 0 ? t("builder.powerCount", { count: facts.powers }) : ""].filter(Boolean).map((fact) => <span key={fact}>{fact}</span>)}
                </p>
              </div>
              <IconButton icon={Pencil} label={t("builder.editFirst")} onPress={() => setEditing(i)} />
            </li>
          )
        })}
      </ul>
      <div className="chat-proposal-actions">
        <Button variant="ghost" isDisabled={ctx.deciding} onPress={() => ctx.actions.decideProposal(false)}>{t("builder.discard")}</Button>
        <Button variant="primary" isDisabled={ctx.deciding || drafts.length === 0} onPress={() => ctx.actions.decideProposal(true, overridesOf(drafts.length, edits))}>
          {team ? t("builder.createAll", { count: drafts.length }) : t("builder.createNamed", { name: drafts[0]?.name ?? "" })}
        </Button>
      </div>
      {open && editing !== undefined ? <ProposalEditor draft={open} edit={edits[editing]} onChange={(change) => edit(editing, change)} by={by} tone={ctx.agents.length + editing} onClose={() => setEditing(undefined)} /> : null}
    </section>
  )
}
