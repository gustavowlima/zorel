// An agent's proposal of new agents (its `zorel_create_agent` request, spec 042): a card at the end of the chat to Create
// or Discard. "Edit first" opens a drawer per proposed agent (its model and what it may reach); Create sends those edits
// as overrides. Any agent may propose; nothing is created until the person approves here.
import { t } from "@zorel/i18n"
import { AgentFace, Button, IconButton } from "@zorel/ui"
import { Pencil } from "@zorel/icons"
import { useState } from "react"
import { useChatCtx } from "../chat-context"
import { accessKey, factsOf, overridesOf, type DraftEdit, type ProposedAgent } from "../model/builder"
import { proposalOf } from "../model/rules"
import { RowCard } from "./parts"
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
    <RowCard as="section" surface className="flex flex-col overflow-hidden" aria-label={t("builder.proposal")}>
      <header className="px-5 pt-4 pb-3">
        <h3 className="m-0 text-lead font-semibold">{t("builder.proposal")}</h3>
        {team ? <p className="m-0 mt-0.5 text-small text-fg-muted">{t("builder.teamHint")}</p> : null}
      </header>
      <ul className="m-0 flex list-none flex-col p-0">
        {drafts.map((draft, i) => {
          const facts = factsOf(draft, edits[i], ctx.models)
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: drafts are positional: edits and the avatar position are indexed by i.
            <li key={i} className="flex items-start gap-3.5 border-t border-border py-3.5 pr-4 pl-5">
              <AgentFace name={draft.name} position={ctx.agents.length + i} size={36} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <strong className="text-body font-semibold text-fg">{draft.name}</strong>
                <p className="m-0 text-small text-fg-muted">{draft.title ? `${draft.title} · ${t("builder.proposedBy", { name: by })}` : t("builder.proposedBy", { name: by })}</p>
                {draft.description ? <p className="m-0 mt-1 line-clamp-2 text-body-sm leading-body text-fg-secondary">{draft.description}</p> : null}
                <p className="m-0 mt-2 flex flex-wrap gap-1.5">
                  {[facts.model, t(accessKey(facts.access)), facts.powers > 0 ? t("builder.powerCount", { count: facts.powers }) : ""].filter(Boolean).map((fact) => <span key={fact} className="rounded-full bg-control px-2 py-0.5 text-label text-fg-secondary">{fact}</span>)}
                </p>
              </div>
              <IconButton icon={Pencil} label={t("builder.editFirst")} className="-mt-0.5 flex-none text-fg-muted" onPress={() => setEditing(i)} />
            </li>
          )
        })}
      </ul>
      <div className="flex justify-end gap-2 border-t border-border px-4 py-3">
        <Button variant="ghost" isDisabled={ctx.deciding} onPress={() => ctx.actions.decideProposal(false)}>{t("builder.discard")}</Button>
        <Button variant="primary" isDisabled={ctx.deciding || drafts.length === 0} onPress={() => ctx.actions.decideProposal(true, overridesOf(drafts.length, edits))}>
          {team ? t("builder.createAll", { count: drafts.length }) : t("builder.createNamed", { name: drafts[0]?.name ?? "" })}
        </Button>
      </div>
      {open && editing !== undefined ? <ProposalEditor draft={open} edit={edits[editing]} onChange={(change) => edit(editing, change)} by={by} tone={ctx.agents.length + editing} onClose={() => setEditing(undefined)} /> : null}
    </RowCard>
  )
}
