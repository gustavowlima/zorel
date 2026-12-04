// Agent page › Work (the web app's agent-work.tsx): what the agent is doing this moment (every chat it is working in, live,
// waiting on you first), and its sessions: every run it made, newest first, each with its project and chat, how it ended,
// when, how long, its steps, errors and tokens; a run opens its chat on its reply.
import { formatAge, formatCompact, formatDuration, t } from "@zorel/i18n"
import { EmptyState, Section, Spinner } from "@zorel/ui"
import { CircleCheck, CircleStop, CircleX, History } from "lucide-react"
import { Link } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { Tag } from "./ui.tsx"
import { Loaded } from "../../components/loaded"
import type { ChatStatus } from "./data.ts"
import type { Agent, AgentRun, Chat, Project } from "./types.ts"

/** The steps a run shows (no thoughts and no reply text). */
export const workSteps = (steps: AgentRun["steps"]) => steps.filter((s) => s.tool !== "thought" && s.tool !== "reply").length

/** The project a chat is in, by name (General when it has none). */
export const projectName = (projects: readonly Project[], id: string | null | undefined) => (id ? projects.find((p) => p.id === id)?.name : undefined) ?? t("agent.work.general")

const chatTitle = (chat: Chat) => (chat.title === "" ? t("common.assistant") : chat.title)

/** The meta line of a run: when, how long, steps, errors, tokens. */
function runMeta(run: AgentRun, now: number): string[] {
  const took = run.startedAt !== null && run.endedAt !== null ? run.endedAt - run.startedAt : null
  const errors = run.steps.filter((s) => s.status === "error").length
  const tokens = run.inputTokens + run.outputTokens
  return [
    run.state === "running" ? t("agent.work.running") : formatAge(run.endedAt ?? run.startedAt ?? now, now),
    ...(took !== null && took >= 1000 ? [formatDuration(took)] : []),
    t("activity.steps", { count: workSteps(run.steps) }),
    ...(errors > 0 ? [t("activity.errors", { count: errors })] : []),
    ...(tokens > 0 ? [t("agent.tokens", { n: formatCompact(tokens) })] : [])
  ]
}

export function WorkTab({ agent, statuses }: { agent: Agent; statuses: readonly ChatStatus[] }) {
  const runs = useResource(() => engine.agents.runs(agent.id), ["chats"])
  const chats = useResource(() => engine.agents.chats(), ["chats"])
  const projects = useResource(() => engine.agents.projects(), ["projects"])
  const chatList = chats.state.kind === "ready" ? chats.state.data : []
  const projectList = projects.state.kind === "ready" ? projects.state.data : []
  const now = Date.now()
  // What it does now: its live chats, waiting on you first.
  const live = statuses
    .filter((s) => (s.agentId === agent.id || s.agentIds?.includes(agent.id)) && s.state !== "idle")
    .flatMap((status) => {
      const chat = chatList.find((c) => c.id === status.chatId && c.agentIds.includes(agent.id))
      return chat ? [{ status, chat }] : []
    })
    .sort((a, b) => Number(b.status.state === "waiting") - Number(a.status.state === "waiting"))
  const wording = { running: t("agent.work.running"), waiting: t("agent.work.waiting"), failed: t("agent.work.failed"), idle: "" } as const
  const dot = { running: "ag-dot-accent", waiting: "ag-dot-warning", failed: "ag-dot-danger", idle: "" } as const

  return (
    <div className="ag-page" style={{ padding: 0 }}>
      <Section title={t("agent.work.now")} note={t("agent.work.nowHint")}>
        {live.length === 0 ? (
          <p className="ag-hint">{t("agent.work.idle")}</p>
        ) : (
          <ul className="ag-list">
            {live.map(({ status, chat }) => (
              <li key={chat.id}>
                <div className="ag-row">
                  <Link to={`/chat/${chat.id}`} className="ag-row-main">
                    <span className={`ag-dot ${dot[status.state]}`} aria-hidden />
                    <span className="ag-row-text">
                      <span className="ag-row-name">{chatTitle(chat)}</span>
                      <span className={`ag-row-line${status.state === "waiting" ? " ag-row-line-wait" : ""}`}>{status.label === "" ? wording[status.state] : `${wording[status.state]} · ${status.label}`}</span>
                    </span>
                  </Link>
                  <span className="ag-row-line">{projectName(projectList, chat.projectId)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title={t("agent.work.sessions")} note={t("agent.work.sessionsHint")}>
        <Loaded resource={runs.state} reload={runs.reload}>
          {(list) =>
            list.length === 0 ? (
              <EmptyState icon={History} title={t("agent.work.noSessions")} />
            ) : (
              <ul className="ag-list">
                {list.map((run) => {
                  const chat = chatList.find((c) => c.id === run.chatId)
                  const failed = run.state === "failed"
                  const stopped = run.state === "interrupted"
                  const preview = run.preview.trim()
                  const meta = runMeta(run, now).join(" · ")
                  const hint = failed || stopped ? [failed ? t("agent.work.failed") : t("agent.work.stopped"), preview].filter(Boolean).join(" · ") : preview === "" ? meta : preview
                  const task = chat?.title.startsWith(`${agent.name}: `)
                  return (
                    <li key={run.turnId}>
                      <div className="ag-row">
                        <Link to={`/chat/${run.chatId}${run.messageId ? `?at=${run.messageId}` : ""}`} className="ag-row-main" aria-label={t("agent.work.openChat")}>
                          {run.state === "running" ? <Spinner label={t("agent.work.running")} /> : failed ? <CircleX size={16} color="var(--color-danger)" aria-label={t("agent.work.failed")} /> : stopped ? <CircleStop size={16} color="var(--color-warning)" aria-label={t("agent.work.stopped")} /> : <CircleCheck size={16} color="var(--color-success)" aria-hidden />}
                          <span className="ag-row-text">
                            <span className="ag-row-name">{`${projectName(projectList, chat?.projectId)} › ${chat ? chatTitle(chat) : t("agent.work.deletedChat")}`}</span>
                            <span className={`ag-row-line${failed ? " ag-row-line-wait" : ""}`}>{hint}</span>
                          </span>
                        </Link>
                        <div className="ag-row-tail">
                          {task && <Tag>{t("agent.work.task")}</Tag>}
                          <span className="ag-row-line">{meta}</span>
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )
          }
        </Loaded>
      </Section>
    </div>
  )
}
