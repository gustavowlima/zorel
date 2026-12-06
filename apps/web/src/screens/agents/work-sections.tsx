// Agent page › Activity, first half (the web app's agent-work.tsx): what the agent is doing this moment (every chat it is working in, live,
// waiting on you first), and its sessions: every run it made, newest first, each with its project and chat, how it ended,
// when, how long, its steps, errors and tokens; a run opens its chat on its reply.
import { formatAge, formatCompact, formatDuration, t } from "@zorel/i18n"
import { EmptyState, Section, Spinner } from "@zorel/ui"
import { CircleCheck, CircleStop, CircleX } from "lucide-react"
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

export function WorkSections({ agent, statuses }: { agent: Agent; statuses: readonly ChatStatus[] }) {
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
    <>
      <Section title={t("agent.work.now")}>
        {live.length === 0 ? (
          <div className="ag-now-card">
            <span className="ag-now" data-tone="success"><span className="ag-dot" aria-hidden />{t("agents.available")}</span>
            <span className="ag-hint">{t("agent.work.idle")}</span>
          </div>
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
      <Section title={t("agent.work.sessions")}>
        <Loaded resource={runs.state} reload={runs.reload}>
          {(list) =>
            list.length === 0 ? (
              <EmptyState compact scene="chat" title={t("agent.work.noSessions")} />
            ) : (
              <div className="ag-table ag-table-runs" role="table" aria-label={t("agent.work.sessions")}>
                <div className="ag-row ag-thead" role="row">
                  <span role="columnheader">{t("agent.work.colSession")}</span>
                  <span role="columnheader" className="ag-hide-s">{t("agent.work.colSummary")}</span>
                  <span role="columnheader" className="ag-end">{t("agent.work.colDetails")}</span>
                </div>
                {list.map((run) => {
                  const chat = chatList.find((c) => c.id === run.chatId)
                  const failed = run.state === "failed"
                  const stopped = run.state === "interrupted"
                  const preview = run.preview.replace(/^\s*[-*]\s+/, "").replace(/\*\*/g, "").trim() // the reply as a line: no list dash or bold marks
                  const summary = failed || stopped ? [failed ? t("agent.work.failed") : t("agent.work.stopped"), preview].filter(Boolean).join(" · ") : preview
                  const task = chat?.title.startsWith(`${agent.name}: `)
                  const meta = runMeta(run, now)
                  return (
                    <div key={run.turnId} className="ag-row ag-row-linked" role="row">
                      <div role="cell" className="ag-cell">
                        <Link to={`/chat/${run.chatId}${run.messageId ? `?at=${run.messageId}` : ""}`} className="ag-row-main" aria-label={t("agent.work.openChat")}>
                          {run.state === "running" ? <Spinner label={t("agent.work.running")} /> : failed ? <CircleX size={16} color="var(--color-danger)" aria-label={t("agent.work.failed")} /> : stopped ? <CircleStop size={16} color="var(--color-warning)" aria-label={t("agent.work.stopped")} /> : <CircleCheck size={16} color="var(--color-success)" aria-hidden />}
                          <span className="ag-row-text">
                            <span className="ag-row-name">{chat ? chatTitle(chat) : t("agent.work.deletedChat")}</span>
                            <span className="ag-row-line">{projectName(projectList, chat?.projectId)}</span>
                          </span>
                        </Link>
                      </div>
                      <div role="cell" className={`ag-cell ag-cell-muted ag-hide-s${failed ? " ag-cell-warn" : ""}`}>{summary || "—"}</div>
                      <div role="cell" className="ag-cell ag-end ag-cell-run">
                        {task && <Tag>{t("agent.work.task")}</Tag>}
                        <span className="ag-run-meta">
                          <span>{meta[0]}</span>
                          <span className="ag-row-line">{meta.slice(1).join(" · ")}</span>
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )
          }
        </Loaded>
      </Section>
    </>
  )
}
