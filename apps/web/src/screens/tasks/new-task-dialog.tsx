// Nova tarefa (spec 030 US10, FR-012): a task the person writes by hand. Title, Detail (optional), Agent (the lead of the
// channel it comes from, else the agent used last), Where (a channel the person sees, or a project: a new private channel
// there) and Start now. Ctrl/Cmd+Enter or Create sends POST /api/tasks; a refusal stays in the dialog. The rules
// (defaults, limits, the body) are rules.ts; this is the form.
import { t } from "@zorel/i18n"
import { Button, Dialog, Field, PillSelect, Switch } from "@zorel/ui"
import { useState } from "react"
import { engine } from "../../engine"
import { useShortcut } from "../../shell/shortcuts"
import { callable, defaultAgent, newTask, type NewTaskProblem, type TaskPlace } from "./rules"
import { Face } from "./task-row"
import type { Agent, Chat, Project, Task } from "./types"

const PROBLEMS: Record<NewTaskProblem, Parameters<typeof t>[0]> = {
  title: "tasks.new.titleProblem",
  detail: "tasks.new.detailProblem",
  agent: "tasks.new.agentProblem",
  place: "tasks.new.placeProblem"
}

const placeId = (place: TaskPlace): string => `${place.kind}:${place.id}`
export function placeOf(id: string): TaskPlace | null {
  const [kind, ...rest] = id.split(":")
  return (kind === "chat" || kind === "project") && rest.length > 0 ? { kind, id: rest.join(":") } : null
}

/** Who is placed where the task goes (spec 041): a channel's members and its project's crew, or the project's crew. */
function placedIn(chats: readonly Chat[], projects: readonly Project[], place: TaskPlace | null): string[] | null {
  if (place === null) return null
  const crew = (id: string | null) => projects.find((p) => p.id === id)?.agentIds ?? []
  if (place.kind === "project") return [...crew(place.id)]
  const chat = chats.find((c) => c.id === place.id)
  return [...(chat?.agentIds ?? []), ...crew(chat?.projectId ?? null)]
}

/** The agent the place starts with, keeping the one chosen when it can still answer there. */
function agentFor(agents: readonly Agent[], chats: readonly Chat[], projects: readonly Project[], place: TaskPlace | null, kept: string | null): string | null {
  const ids = callable(agents, placedIn(chats, projects, place)).map((a) => a.id)
  if (kept && ids.includes(kept)) return kept
  const channel = place?.kind === "chat" ? (chats.find((c) => c.id === place.id) ?? null) : null
  return defaultAgent(channel, chats, ids)
}

interface NewTaskDialogProps {
  /** Where it comes from by default (the Channel filter). */
  channel: string | null
  /** Start now's first value. */
  start: boolean
  agents: readonly Agent[]
  chats: readonly Chat[]
  projects: readonly Project[]
  onClose: () => void
  onCreated: (task: Task) => void
}

export function NewTaskDialog({ channel, start: startFirst, agents, chats, projects, onClose, onCreated }: NewTaskDialogProps) {
  const first: TaskPlace | null = channel ? { kind: "chat", id: channel } : null
  const [title, setTitle] = useState("")
  const [detail, setDetail] = useState("")
  const [place, setPlace] = useState<TaskPlace | null>(first)
  const [agent, setAgent] = useState<string | null>(() => agentFor(agents, chats, projects, first, null))
  const [start, setStart] = useState(startFirst)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const places = [
    ...chats.filter((c) => c.parentId === null).map((c) => ({ id: placeId({ kind: "chat", id: c.id }), label: `# ${chatTitle(c)}`, group: t("tasks.new.whereChannels") })),
    ...projects.map((p) => ({ id: placeId({ kind: "project", id: p.id }), label: p.name, group: t("tasks.new.whereProjects") }))
  ]
  const choices = callable(agents, placedIn(chats, projects, place))

  const send = () => {
    if (busy) return
    const made = newTask(title, detail, agent, place, start)
    if ("problem" in made) return setProblem(t(PROBLEMS[made.problem]))
    setBusy(true)
    setProblem(null)
    engine.tasks
      .create(made.body)
      .then((task) => {
        onClose()
        onCreated(task)
      })
      .catch((error) => {
        console.error("new task:", error)
        setBusy(false)
        setProblem(t("tasks.new.failed"))
      })
  }

  // Mod+Enter sends from any field (the detail keeps a plain Enter for its new line). The dialog is modal and mounted only
  // while open, so the document-wide shortcut fires only where the focus is trapped.
  useShortcut("submit", send)

  return (
    <Dialog title={t("tasks.new.button")} isOpen onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          send()
        }}
      >
        <Field label={t("tasks.new.titleField")} placeholder={t("tasks.new.titlePlaceholder")} value={title} onChange={setTitle} autoFocus />
        <Field label={t("tasks.new.detail")} description={t("tasks.new.detailHint")} multiline value={detail} onChange={setDetail} />
        <div className="flex flex-col gap-1.5">
          <span className="zr-field-label">{t("tasks.new.where")}</span>
          <PillSelect
            label={t("tasks.new.where")}
            size="filled"
            options={places}
            value={place ? placeId(place) : null}
            onChange={(id) => {
              const next = placeOf(id)
              setPlace(next)
              setAgent((kept) => agentFor(agents, chats, projects, next, kept))
            }}
            placeholder={t("select.choose")}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="zr-field-label">{t("tasks.new.agent")}</span>
          <PillSelect
            label={t("tasks.new.agent")}
            size="filled"
            options={choices.map((a) => ({ id: a.id, label: a.name, mark: <Face agents={agents} id={a.id} size={18} /> }))}
            value={agent}
            onChange={setAgent}
            placeholder={t("select.choose")}
          />
          {choices.length === 0 && place && <span className="zr-field-hint">{t("tasks.new.noAgent")}</span>}
        </div>
        <div className="flex flex-col gap-1.5">
          <Switch isSelected={start} onChange={setStart}>
            {t("tasks.new.startNow")}
          </Switch>
          {!start && <span className="zr-field-hint">{t("tasks.new.startNowHint")}</span>}
        </div>
        {problem && (
          <p className="m-0 text-small text-danger" role="alert">
            {problem}
          </p>
        )}
        <div className="zr-dialog-actions">
          <Button variant="ghost" onPress={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" isDisabled={busy}>
            {t("tasks.new.create")}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

/** A channel's title: the untitled ones read "New chat". */
export const chatTitle = (chat: Pick<Chat, "title">): string => (["", "New chat", "Novo chat"].includes(chat.title) ? t("chat.untitled") : chat.title)
