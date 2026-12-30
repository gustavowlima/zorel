// Agent page › Activity, first half (the web app's agent-work.tsx): what the agent is doing this moment (every chat it is working in, live,
// waiting on you first), and its sessions: every run it made, newest first, each with its project and chat, how it ended,
// when, how long, its steps, errors and tokens; a run opens its chat on its reply.
import { formatAge, formatCompact, formatDuration, t } from "@zorel/i18n"
import { EmptyState, Section, Spinner, cx } from "@zorel/ui"
import { Stop, ErrorIcon } from "@zorel/icons"
import { Link } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { List, Row } from "./rows"
import { CELL_MUTED, Table } from "./table"
import { Dot, Hint, Now, Tag } from "./ui"
import { Loaded } from "../../components/loaded"
import type { ChatStatus } from "./data"
import type { Agent, AgentRun, Chat, Project } from "./types"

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
  const tone = { running: "success", waiting: "warning", failed: "danger", idle: "muted" } as const

  return (
    <>
      <Section title={t("agent.work.now")}>
        {live.length === 0 ? (
          <div className="flex min-h-(--row-h) flex-wrap items-center gap-3 rounded-card border border-border bg-surface px-5 py-3">
            <Now className="font-medium text-fg">{t("agents.available")}</Now>
            <Hint as="span">{t("agent.work.idle")}</Hint>
          </div>
        ) : (
          <List>
            {live.map(({ status, chat }) => (
              <List.Item key={chat.id}>
                <Row>
                  <Row.Main to={`/chat/${chat.id}`}>
                    <Dot tone={tone[status.state]} />
                    <Row.Text>
                      <Row.Name>{chatTitle(chat)}</Row.Name>
                      <Row.Line tone={status.state === "waiting" ? "warning" : "muted"}>{status.label === "" ? wording[status.state] : `${wording[status.state]} · ${status.label}`}</Row.Line>
                    </Row.Text>
                  </Row.Main>
                  <Row.Line>{projectName(projectList, chat.projectId)}</Row.Line>
                </Row>
              </List.Item>
            ))}
          </List>
        )}
      </Section>
      <Section title={t("agent.work.sessions")}>
        <Loaded resource={runs.state} reload={runs.reload}>
          {(list) =>
            list.length === 0 ? (
              <EmptyState compact scene="chat" title={t("agent.work.noSessions")} />
            ) : (
              <Table columns="runs" label={t("agent.work.sessions")}>
                <Table.Head>
                  <Table.Col>{t("agent.work.colSession")}</Table.Col>
                  <Table.Col hide="s">{t("agent.work.colSummary")}</Table.Col>
                  <Table.Col end>{t("agent.work.colDetails")}</Table.Col>
                </Table.Head>
                {list.map((run) => {
                  const chat = chatList.find((c) => c.id === run.chatId)
                  const failed = run.state === "failed"
                  const stopped = run.state === "interrupted"
                  const preview = run.preview.replace(/^\s*[-*]\s+/, "").replace(/\*\*/g, "").trim() // the reply as a line: no list dash or bold marks
                  const summary = failed || stopped ? [failed ? t("agent.work.failed") : t("agent.work.stopped"), preview].filter(Boolean).join(" · ") : preview
                  const task = chat?.title.startsWith(`${agent.name}: `)
                  const meta = runMeta(run, now)
                  return (
                    <Table.Row key={run.turnId} className="relative">
                      <Table.Cell>
                        <Row.Main cover to={`/chat/${run.chatId}${run.messageId ? `?at=${run.messageId}` : ""}`} aria-label={t("agent.work.openChat")}>
                          {/* A finished run has no mark: only what is happening or went wrong stands out. */}
                          <span className="flex w-4 flex-none justify-center">{run.state === "running" ? <Spinner label={t("agent.work.running")} className="border-t-success!" /> : failed ? <ErrorIcon size={16} color="var(--color-danger)" aria-label={t("agent.work.failed")} /> : stopped ? <Stop size={16} color="var(--color-text-dim)" aria-label={t("agent.work.stopped")} /> : null}</span>
                          <Row.Text className="gap-0">
                            <Row.Name>{chat ? chatTitle(chat) : t("agent.work.deletedChat")}</Row.Name>
                            <Row.Line>{projectName(projectList, chat?.projectId)}</Row.Line>
                            <Row.Line className="hidden phone:block">{meta.slice(1).join(" · ")}</Row.Line>
                          </Row.Text>
                        </Row.Main>
                      </Table.Cell>
                      <Table.Cell hide="s" className={cx(CELL_MUTED, failed && "text-danger")}>{summary}</Table.Cell>
                      <Table.Cell end className="flex items-center gap-2 tabular-nums">
                        {task && <Tag>{t("agent.work.task")}</Tag>}
                        <span className="flex flex-col items-end text-body-sm text-fg-secondary">
                          <span>{meta[0]}</span>
                          <Row.Line className="phone:hidden">{meta.slice(1).join(" · ")}</Row.Line>
                        </span>
                      </Table.Cell>
                    </Table.Row>
                  )
                })}
              </Table>
            )
          }
        </Loaded>
      </Section>
    </>
  )
}
