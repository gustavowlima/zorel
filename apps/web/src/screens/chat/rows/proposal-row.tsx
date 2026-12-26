// An agent's proposal of new agents (its `zorel_create_agent` request, spec 042): a card in the reply of who proposes, to
// Create or Discard. The pencil opens the creation form filled with the proposal; Create sends those edits as overrides.
// Any agent may propose; nothing is created until the person approves here.
import { t } from "@zorel/i18n"
import { AgentFace, Button, IconButton } from "@zorel/ui"
import { Pencil } from "@zorel/icons"
import { useState } from "react"
import { LogoTile } from "../../../components/logo-tile"
import { canCreate, type Fields } from "../../agents/new-agent/rules"
import { useChatCtx } from "../chat-context"
import { accessKey, factsOf, fieldsOfProposal, overrideOf, type ProposedAgent } from "../model/builder"
import { providerLabel, splitModel } from "../model/labels"
import { proposalOf } from "../model/rules"
import { RowCard } from "./parts"
import { ProposalEditor } from "./proposal-editor"

export function ProposalRow() {
  const approval = proposalOf(useChatCtx().chat.approvals)
  // A new proposal starts from what the agent proposed: the edits belong to one approval.
  return approval ? <Proposal key={approval.id} drafts={approval.proposal?.kind === "create" ? approval.proposal.agents : []} /> : null
}

/** What the agent is made with, on one line: its model with its mark, its access and its permissions. */
function Facts({ draft, fields }: { draft: ProposedAgent; fields: Fields }) {
  const facts = factsOf(draft, fields, useChatCtx().models)
  const provider = splitModel(fields.model)[0]
  return (
    <p className="m-0 flex min-w-0 items-center gap-1.5 text-small leading-small text-fg-muted">
      <LogoTile kind="providers" name={providerLabel(provider)} ids={[provider]} className="inline-flex size-4 flex-none items-center justify-center rounded-full text-label" />
      <span className="min-w-0">{[facts.model, t(accessKey(facts.access)), facts.powers > 0 ? t("builder.powerCount", { count: facts.powers }) : ""].filter(Boolean).join(" · ")}</span>
    </p>
  )
}

function Proposal({ drafts }: { drafts: ReadonlyArray<ProposedAgent> }) {
  const ctx = useChatCtx()
  const [edits, setEdits] = useState<ReadonlyArray<Fields | undefined>>([])
  const [editing, setEditing] = useState<number>()
  const agents = drafts.map((draft, i) => edits[i] ?? fieldsOfProposal(draft))
  const team = drafts.length > 1
  const open = editing === undefined ? undefined : agents[editing]
  const create = (
    <Button variant="primary" className="min-w-0" isDisabled={ctx.deciding || agents.length === 0 || !agents.every((a) => canCreate(a, false))} onPress={() => ctx.actions.decideProposal(true, drafts.map((draft, i) => overrideOf(draft, edits[i])))}>
      <span className="truncate">{team ? t("builder.createAll", { count: agents.length }) : t("builder.createNamed", { name: agents[0]?.name.trim() ?? "" })}</span>
    </Button>
  )
  return (
    <RowCard as="section" surface data-request={proposalOf(ctx.chat.approvals)?.id} className="flex w-full max-w-150 flex-col self-start overflow-hidden" aria-label={t("builder.proposal")}>
      <ul className="m-0 flex list-none flex-col p-0">
        {agents.map((fields, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: drafts are positional: edits and the avatar position are indexed by i.
          <li key={i} className="flex items-start gap-3 p-4 not-first:border-t not-first:border-border">
            <AgentFace name={fields.name} position={ctx.agents.length + i} size={36} />
            <div className="flex min-w-0 flex-1 flex-col">
              <strong className="truncate text-body leading-5 font-semibold text-fg">{fields.name}</strong>
              {fields.title ? <span className="truncate text-small leading-4 text-fg-muted">{fields.title}</span> : null}
              {fields.description ? <p className="m-0 mt-2 line-clamp-3 text-body-sm leading-body text-fg-secondary">{fields.description}</p> : null}
              {team ? <div className="mt-2"><Facts draft={drafts[i]!} fields={fields} /></div> : null}
            </div>
            <IconButton icon={Pencil} label={t("builder.editFirst")} className="-mt-1 -mr-1 flex-none text-fg-muted" onPress={() => setEditing(i)} />
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border bg-field py-2.5 pr-2.5 pl-4">
        {team ? <p className="m-0 text-small leading-small text-fg-muted">{t("builder.teamHint")}</p> : agents[0] ? <Facts draft={drafts[0]!} fields={agents[0]} /> : null}
        <div className="ml-auto flex min-w-0 gap-2">
          <Button isDisabled={ctx.deciding} onPress={() => ctx.actions.decideProposal(false)}>{t("builder.discard")}</Button>
          {create}
        </div>
      </div>
      {open && editing !== undefined ? (
        <ProposalEditor
          fields={open}
          reason={drafts[editing]!.reason}
          tone={ctx.agents.length + editing}
          onChange={(fields) => setEdits((now) => Object.assign([...now], { [editing]: fields }))}
          onClose={() => setEditing(undefined)}
          actions={
            <>
              <Button variant={team ? "primary" : "secondary"} onPress={() => setEditing(undefined)}>{t("builder.done")}</Button>
              {team ? null : create}
            </>
          }
        />
      ) : null}
    </RowCard>
  )
}
