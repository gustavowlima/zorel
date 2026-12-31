// An agent's proposal of new agents (its `zorel_create_agent` request, spec 042): a card in the reply of who proposes, to
// Create or Discard. The pencil opens the creation form filled with the proposal; Create sends those edits as overrides.
// Any agent may propose; nothing is created until the person approves here.
import { proposalOf } from "@zorel/client"
import { t } from "@zorel/i18n"
import { AgentFace, Button, IconButton, cx } from "@zorel/ui"
import { Pencil } from "@zorel/icons"
import { useState } from "react"
import { LogoTile } from "../../../components/logo-tile"
import { canCreate, type Fields } from "../../agents/new-agent/rules"
import { actionOf } from "../../../shell/rules"
import { requestTitle } from "../../inbox/approval-card"
import { m as im } from "../../inbox/messages"
import { REQUEST_BOX, RequestFrame, requestIcon } from "../../inbox/request-frame"
import { useChatCtx } from "../chat-context"
import { accessKey, factsOf, fieldsOfProposal, overrideOf, type ProposedAgent } from "../model/builder"
import { providerLabel, splitModel } from "../model/labels"
import type { Approval } from "../types"
import { ProposalEditor } from "./proposal-editor"

export function ProposalRow() {
  const approval = proposalOf(useChatCtx().chat.approvals)
  // A new proposal starts from what the agent proposed: the edits belong to one approval.
  return approval ? <Proposal key={approval.id} approval={approval} drafts={approval.proposal?.kind === "create" ? approval.proposal.agents : []} /> : null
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

function Proposal({ approval, drafts }: { approval: Approval; drafts: ReadonlyArray<ProposedAgent> }) {
  const ctx = useChatCtx()
  const [edits, setEdits] = useState<ReadonlyArray<Fields | undefined>>([])
  const [editing, setEditing] = useState<number>()
  const agents = drafts.map((draft, i) => edits[i] ?? fieldsOfProposal(draft))
  const team = drafts.length > 1
  const open = editing === undefined ? undefined : agents[editing]
  const create = (
    <Button variant="primary" size="sm" className="min-w-0" isDisabled={ctx.deciding || agents.length === 0 || !agents.every((a) => canCreate(a, false))} onPress={() => ctx.actions.decideProposal(true, drafts.map((draft, i) => overrideOf(draft, edits[i])))}>
      <span className="truncate">{team ? t("builder.createAll", { count: agents.length }) : t("builder.createNamed", { name: agents[0]?.name.trim() ?? "" })}</span>
    </Button>
  )
  return (
    <div data-request={approval.id} className="flex flex-col">
      <RequestFrame
        label={t("builder.proposal")}
        icon={requestIcon(approval)}
        title={requestTitle(approval)}
        notes={[approval.consequence && im("ifYes", { what: actionOf(approval.consequence) }), team ? t("builder.teamHint") : undefined]}
        actions={
          <>
            <Button size="sm" isDisabled={ctx.deciding} onPress={() => ctx.actions.decideProposal(false)}>{t("builder.discard")}</Button>
            {create}
          </>
        }
      >
        <ul className={cx(REQUEST_BOX, "m-0 flex list-none flex-col divide-y divide-border p-0")}>
          {agents.map((fields, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: drafts are positional: edits and the avatar position are indexed by i.
            <li key={i} className="flex items-start gap-3 p-3.5">
              <AgentFace name={fields.name} position={ctx.agents.length + i} size={32} />
              <div className="flex min-w-0 flex-1 flex-col">
                <strong className="truncate text-body-sm leading-5 font-semibold text-fg">{fields.name}</strong>
                {fields.title ? <span className="truncate text-small leading-4 text-fg-muted">{fields.title}</span> : null}
                {fields.description ? <p className="m-0 mt-2 line-clamp-3 text-body-sm leading-5 text-fg-secondary">{fields.description}</p> : null}
                <div className="mt-2"><Facts draft={drafts[i]!} fields={fields} /></div>
              </div>
              <IconButton icon={Pencil} label={t("builder.editFirst")} className="-mt-1 -mr-1 flex-none text-fg-muted" onPress={() => setEditing(i)} />
            </li>
          ))}
        </ul>
      </RequestFrame>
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
    </div>
  )
}
