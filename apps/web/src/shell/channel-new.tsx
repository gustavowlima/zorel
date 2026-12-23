// New channel (GPUI channel_new.rs): a name, a project, who answers and, on a team server, who takes part. It creates the
// chat, names it and opens it.
import { t } from "@zorel/i18n"
import { AgentFace, Button, PersonAvatar, CheckList, Dialog, Field, Note, Segmented, Select } from "@zorel/ui"
import { Lock } from "@zorel/icons"
import { useState } from "react"
import { useOpenNewAgent } from "../screens/agents/new-agent/new-agent-host"
import { engine } from "../engine"
import { defineMessages } from "../state/messages"
import { CHAT_MEMBERS_MAX, callable, defaultAnswer, modelFor, projectCrew } from "./crew"
import { DialogForm } from "./dialog-form"
import { holds, query } from "./rules"
import { useShell } from "./store"
import type { Agent, Chat, Project, Team } from "./types"

export interface Person {
  id: string
  name: string
}

/** The agents suggested for a new channel: the project's crew, or the agent used last outside a project. */
export function suggested(agents: readonly Agent[], teams: readonly Team[], chats: readonly Chat[], projects: readonly Project[], projectId: string | null): string[] {
  const project = projects.find((p) => p.id === projectId)
  const ids = project
    ? projectCrew(project.id, project.agentIds, agents, teams)
    : [defaultAnswer(null, chats, callable(agents, null).map((a) => a.id))].filter((id): id is string => id !== undefined)
  return ids.slice(0, CHAT_MEMBERS_MAX)
}

/** The request for the engine: members always, `people` only for a shared channel that has some. */
export function channelRequest(agentIds: readonly string[], model: string, projectId: string | null, shared: boolean, picked: readonly string[]) {
  return { projectId, model, agentIds, ...(shared && picked.length > 0 && { people: picked }) }
}

const NONE = "none"
const m = defineMessages({
  en: { noAgentsYet: "No agents yet", makeAgent: "Make an agent" },
  "pt-BR": { noAgentsYet: "Nenhum agente ainda", makeAgent: "Criar um agente" }
})

export function ChannelNewDialog({
  projectId = null,
  people,
  me,
  onClose,
  onOpened
}: {
  projectId?: string | null
  /** A team server's people: with them the dialog asks who takes part; without, channels are private. */
  people?: readonly Person[]
  me?: string
  onClose: () => void
  onOpened: (chatId: string) => void
}) {
  const { agents, teams, chats, projects } = useShell()
  const openNewAgent = useOpenNewAgent()
  const [project, setProject] = useState<string | null>(projectId)
  const [chosen, setChosen] = useState<string[] | undefined>() // undefined: the suggestion for the place
  const [name, setName] = useState("")
  const [shared, setShared] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const [search, setSearch] = useState("")
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()

  // In a project, its crew; a new channel outside one takes any teammate (spec 041).
  const home = projects.find((p) => p.id === project)
  const available = callable(agents, home ? projectCrew(home.id, home.agentIds, agents, teams) : null)
  const on = chosen ?? suggested(agents, teams, chats, projects, project)
  const model = modelFor(agents, on)
  const others = (people ?? []).filter((p) => p.id !== me && holds(p.name, query(search)))

  const create = () => {
    if (busy) return
    if (model === undefined) return setProblem(t("channel.noAgent"))
    setBusy(true)
    setProblem(undefined)
    engine.workspaces.createChannel(name.trim(), channelRequest(on, model, project, shared, picked)).then(
      ({ chat }) => onOpened(chat.id),
      (e: unknown) => {
        console.warn("the channel was not created", e)
        setBusy(false)
        setProblem(t("channel.failed"))
      }
    )
  }

  return (
    <Dialog title={t("channel.new")} isOpen onClose={onClose} size="md">
      <DialogForm onSubmit={(e) => (e.preventDefault(), create())}>
        <Field label={t("channel.name")} value={name} onChange={setName} autoFocus />
        <DialogForm.Group>
          <span className="zr-field-label">{t("channel.project")}</span>
          <Select
            label={t("channel.project")}
            value={project ?? NONE}
            onChange={(id) => (setProject(id === NONE ? null : id), setChosen(undefined))} // another place, another suggestion
            options={[{ id: NONE, label: t("channel.projectNone") }, ...projects.map((p) => ({ id: p.id, label: p.name }))]}
          />
          <p className="zr-field-hint">{t(project ? "channel.projectHint" : "channel.noProjectHint")}</p>
        </DialogForm.Group>
        <DialogForm.Group>
          <DialogForm.Head>
            <span className="zr-field-label">{t("channel.agents")}</span>
            {available.length > 0 && <span className="zr-field-hint">{t("channel.chosen", { count: on.length })}</span>}
          </DialogForm.Head>
          {available.length === 0 ? (
            <DialogForm.Callout layout="stack">
              <strong className="font-medium">{m("noAgentsYet")}</strong>
              <span>{t("channel.noAgent")}</span>
              <Button variant="secondary" size="sm" onPress={() => (onClose(), openNewAgent(project ? { kind: "project", id: project } : null))}>{m("makeAgent")}</Button>
            </DialogForm.Callout>
          ) : (
            <>
              <CheckList
                label={t("channel.agents")}
                options={available.map((a) => ({ id: a.id, name: a.name, ...(a.title && { hint: a.title }), lead: <AgentFace name={a.name} color={a.color} position={agents.indexOf(a)} size={24} /> }))}
                value={on}
                // A channel holds eight agents: the ninth is not taken.
                onChange={(next) => next.length <= CHAT_MEMBERS_MAX && setChosen(next)}
              />
              <p className="zr-field-hint">{t("channel.agentsLater")}</p>
            </>
          )}
        </DialogForm.Group>
        {people ? (
          <DialogForm.Group>
            <span className="zr-field-label">{t("channel.who")}</span>
            <Segmented
              label={t("channel.who")}
              value={shared ? "shared" : "private"}
              onChange={(v) => setShared(v === "shared")}
              options={[
                { id: "private", label: t("channel.onlyMe") },
                { id: "shared", label: t("channel.addMembers") }
              ]}
            />
            <p className="zr-field-hint">{t(shared ? "channel.addMembersHint" : "channel.onlyMeHint")}</p>
            {shared && (
              <>
                <DialogForm.Head>
                  <span className="zr-field-label">{t("channel.people")}</span>
                  <span className="zr-field-hint">{t("channel.chosen", { count: picked.length })}</span>
                </DialogForm.Head>
                <Field label={t("channel.searchPeople")} placeholder={t("channel.searchPeople")} value={search} onChange={setSearch} />
                <CheckList label={t("channel.people")} options={others.map((p) => ({ ...p, lead: <PersonAvatar name={p.name} size={24} /> }))} value={picked} onChange={setPicked} />
              </>
            )}
          </DialogForm.Group>
        ) : (
          <DialogForm.Callout>
            <Lock size={16} aria-hidden />
            <span>{t("channel.localNote")}</span>
          </DialogForm.Callout>
        )}
        {model === undefined && available.length > 0 && <p className="zr-field-hint">{t("channel.noAgent")}</p>}
        {problem && <Note tone="danger">{problem}</Note>}
        <div className="zr-dialog-actions">
          <Button variant="ghost" onPress={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" type="submit" isDisabled={busy || model === undefined}>{t("channel.create")}</Button>
        </div>
      </DialogForm>
    </Dialog>
  )
}
