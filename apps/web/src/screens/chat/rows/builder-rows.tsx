// The chat in Builder mode ("create agents", builder.rs): Zorel's intro, its proposal as a card to Create or Discard, the
// "Creating…" line while the decision is in, and the agents this conversation made (each opens its page).
// "Edit first" opens a drawer per proposed agent (its model and what it may reach); Create sends those edits as overrides.
import { defineMessages } from "../../../state/messages"
import { t, type MessageKey } from "@zorel/i18n"
import { AgentFace, Button, IconButton } from "@zorel/ui"
import { ChevronRight, Pencil } from "lucide-react"
import { useState } from "react"
import { toneOf, useChatCtx } from "../chat-context"
import { accessKey, factsOf, overridesOf, type DraftEdit, type ProposedAgent } from "../model/builder"
import { proposalOf } from "../model/rules"
import { ProposalEditor } from "./proposal-editor"

const SUGGESTIONS = ["review", "triage", "docs", "team"] as const
// Roles beyond programming (support, planning, research): the catalog's four are all for code.
const ROLES = defineMessages({
  en: { support: "An agent that drafts replies to my customers", week: "An agent that organises my week and reminds me", research: "An agent that researches a topic and summarises it with sources" },
  "pt-BR": { support: "Um agente que escreve respostas para meus clientes", week: "Um agente que organiza minha semana e me lembra", research: "Um agente que pesquisa um assunto e resume com as fontes" }
})
const ROLE_KEYS = ["support", "week", "research"] as const

export function IntroRow() {
  const ctx = useChatCtx()
  const builder = ctx.agents.find((a) => a.id === ctx.record?.agentIds[0])
  const tone = toneOf(ctx.agents, builder?.id)
  return (
    <div className="chat-empty">
      <AgentFace color={tone.color} position={tone.position} size={48} />
      <h2>{builder?.name ?? t("builder.title")}</h2>
      <p>{t("builder.introBody")}</p>
      <div className="chat-suggestions">
        {SUGGESTIONS.map((key) => {
          const text = t(`builder.suggest.${key}` as MessageKey)
          return (
            <Button key={key} onPress={() => ctx.actions.say(text)}>
              {text}
            </Button>
          )
        })}
        {ROLE_KEYS.map((key) => (
          <Button key={key} onPress={() => ctx.actions.say(ROLES(key))}>
            {ROLES(key)}
          </Button>
        ))}
      </div>
    </div>
  )
}

export function ProposalRow() {
  const ctx = useChatCtx()
  const approval = proposalOf(ctx.chat.approvals)
  // A new proposal starts from what Zorel proposed: the edits belong to one approval.
  return approval ? <Proposal key={approval.id} drafts={approval.proposal?.kind === "create" ? approval.proposal.agents : []} /> : null
}

function Proposal({ drafts }: { drafts: ReadonlyArray<ProposedAgent> }) {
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
              <AgentFace position={ctx.agents.length + i} size={36} />
              <div className="chat-proposal-main">
                <strong>{draft.name}</strong>
                <p className="chat-proposal-role">{draft.title ? `${draft.title} · ${t("builder.proposedBy")}` : t("builder.proposedBy")}</p>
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
        <Button variant="ghost" isDisabled={ctx.builderBusy} onPress={() => ctx.actions.decideProposal(false)}>{t("builder.discard")}</Button>
        <Button variant="primary" isDisabled={ctx.builderBusy || drafts.length === 0} onPress={() => ctx.actions.decideProposal(true, overridesOf(drafts.length, edits))}>
          {team ? t("builder.createAll", { count: drafts.length }) : t("builder.createNamed", { name: drafts[0]?.name ?? "" })}
        </Button>
      </div>
      {open && editing !== undefined ? <ProposalEditor draft={open} edit={edits[editing]} onChange={(change) => edit(editing, change)} tone={ctx.agents.length + editing} onClose={() => setEditing(undefined)} /> : null}
    </section>
  )
}

export const CreatingRow = () => <p className="chat-tone-muted chat-creating" role="status">{t("builder.creating")}</p>

/** Agents this conversation made (the server's clock on both sides). */
export function CreatedRow() {
  const ctx = useChatCtx()
  const since = ctx.record?.createdAt ?? Number.MAX_VALUE
  const made = ctx.agents.filter((a) => !a.builtin && a.archivedAt === null && a.createdAt >= since)
  if (made.length === 0) return null
  return (
    <section className="chat-proposal" aria-label={t("builder.created")}>
      <header className="chat-proposal-head">
        <h3>{t("builder.created")}</h3>
        <p>{t("builder.createdHint")}</p>
      </header>
      <ul>
        {made.map((agent) => {
          const tone = toneOf(ctx.agents, agent.id)
          return (
            <li key={agent.id} className="chat-created">
              <Button variant="ghost" className="chat-created-open" onPress={() => ctx.actions.openAgent(agent.id)}>
                <AgentFace color={tone.color} position={tone.position} size={28} />
                <span className="chat-created-name">{agent.name}</span>
                <ChevronRight size={16} strokeWidth={1.6} aria-hidden />
              </Button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
