// Settings › Processes (ported from apps/desktop/src/screens/settings/processes.rs): Zorel's use (memory and CPU live), its
// last 24 hours as a chart (a reading every 5 minutes, kept by the engine) and where it goes by part; then what runs in the
// background now, read every 5 s while the section shows: turns (Stop), servers the agents started (Stop), shells (Close),
// agent sessions (Close) and connections (Disconnect), each with its use.
// Left out: the workspaces' engines group (spec 023), which needs the shell's workspace list.
import { formatBytes, formatPercent, formatAge, t } from "@zorel/i18n"
import { Button, Chart, EmptyState, SettingsGroup, cx } from "@zorel/ui"
import { useEffect, useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../../engine"
import { useResource } from "../../../state/resource"
import { agentName } from "../../../shell/labels"
import { chatTitle } from "../../../shell/labels"
import { Loaded } from "../../../components/loaded"
import { clock } from "./format"
import { daySamples, HISTORY_EVERY_MS, LIST_EVERY_MS, PART_SERIES, processLines, usageSplit, type LineAction, type OpenTarget, type ProcessLine, webLink } from "./rules/processes"
import { shell } from "./shell"
import { Actions, Column, Dot, Group, Muted, Panel, RowHint, RowTitle } from "./ui"
import type { ChatStatus, ProcessList, UsageSample } from "./types"

/** Calls `reload` every `ms` while mounted. */
const useEvery = (reload: () => void, ms: number) =>
  useEffect(() => {
    const timer = setInterval(reload, ms)
    return () => clearInterval(timer)
  }, [reload, ms])

export default function Processes() {
  const list = useResource(engine.settingsB.processes)
  const history = useResource(engine.settingsB.processHistory)
  const chats = useResource(engine.settingsB.chats, ["chats"])
  const agents = useResource(engine.agents.list, ["agents"])
  const projects = useResource(engine.settingsB.projects, ["projects"])
  useEvery(list.reload, LIST_EVERY_MS)
  useEvery(history.reload, HISTORY_EVERY_MS)

  // The agents working now: each chat's status as the engine says it.
  const [statuses, setStatuses] = useState<Record<string, ChatStatus>>({})
  useEffect(() => engine.settingsB.watchStatus((s) => setStatuses((all) => ({ ...all, [s.chatId]: s })), (e) => console.error("status", e)), [])

  const navigate = useNavigate()
  const open = (target: OpenTarget) => {
    if (target.kind === "chat") navigate(`/chat/${target.id}`)
    else if (target.kind === "connectors") navigate("/settings/connectors")
    else if (webLink(target.url)) void shell.openUrl(target.url)
  }
  const act = (action: LineAction) => {
    const done = () => list.reload()
    const run: Record<LineAction["kind"], () => Promise<unknown>> = {
      stopTurn: () => engine.settingsB.interrupt((action as Extract<LineAction, { kind: "stopTurn" }>).chatId),
      stopServer: () => engine.settingsB.stopServer((action as Extract<LineAction, { kind: "stopServer" }>).pid),
      closeTerminal: () => engine.settingsB.closeTerminal((action as Extract<LineAction, { kind: "closeTerminal" }>).chatId, (action as Extract<LineAction, { kind: "closeTerminal" }>).id),
      closeSession: () => engine.settingsB.closeSession((action as Extract<LineAction, { kind: "closeSession" }>).key),
      disconnect: () => engine.settingsB.closeConnection((action as Extract<LineAction, { kind: "disconnect" }>).id)
    }
    run[action.kind]().then(done, (e: unknown) => {
      console.error("process action", e)
      done()
    })
  }

  const team = agents.state.kind === "ready" ? agents.state.data : []
  const chatList = chats.state.kind === "ready" ? chats.state.data : []
  const projectList = projects.state.kind === "ready" ? projects.state.data : []

  return (
    <Column>
      <Loaded resource={list.state} reload={list.reload}>
        {(l: ProcessList) => {
          const lines = processLines(l, {
            turns: Object.values(statuses)
              .filter((s) => s.state === "running" || s.state === "waiting")
              .map((s) => ({ chatId: s.chatId, label: s.label === "" ? agentName(team, s.agentId) : s.label })),
            chatTitle: (id) => {
              const chat = chatList.find((c) => c.id === id)
              return chat ? chatTitle(chat) : undefined
            },
            agentName: (id) => agentName(team, id),
            projectName: (id) => projectList.find((p) => p.id === id)?.name,
            age: (at) => formatAge(at)
          })
          return (
            <>
              <Now usage={l.usage} running={lines.length} />
              <Day list={l} samples={history.state.kind === "ready" ? history.state.data : []} />
              <Split usage={l.usage} />
              {lines.length === 0 ? (
                <EmptyState compact scene="terminal" title={t("processes.empty")} hint={t("processes.emptyHint")} />
              ) : (
                <SettingsGroup title={`${t("processes.usage.runningNow")} · ${lines.length}`}>
                  {lines.map((line) => (
                    <Line key={line.key} line={line} onOpen={open} onAct={act} />
                  ))}
                </SettingsGroup>
              )}
            </>
          )
        }}
      </Loaded>
    </Column>
  )
}

const PROCESS_NAME = "flex min-w-0 flex-1 flex-col [&>span]:truncate"

/** One process as a line: its name and whose it is (the name opens it when it can be opened), its CPU and memory in fixed columns ("–" without use), and its action. */
function Line({ line, onOpen, onAct }: { line: ProcessLine; onOpen: (t: OpenTarget) => void; onAct: (a: LineAction) => void }) {
  const name = (
    <>
      <span>{line.title}</span>
      <RowHint>{line.detail}</RowHint>
    </>
  )
  return (
    <div className={cx("flex items-center gap-3 py-2.5", line.nested && "pl-8")} data-testid={`process-${line.key}`}>
      {line.open ? (
        <button type="button" className={cx(PROCESS_NAME, "cursor-default border-0 bg-transparent p-0 text-left text-inherit [font:inherit]")} onClick={() => onOpen(line.open!)} data-testid={`process-open-${line.key}`}>{name}</button>
      ) : (
        <div className={PROCESS_NAME}>{name}</div>
      )}
      <span className="w-16 flex-none text-right text-fg-muted tabular-nums phone:hidden">{line.usage ? `${Math.round(line.usage.cpu)}%` : "–"}</span>
      <span className="w-18 flex-none text-right text-fg-muted tabular-nums">{line.usage ? formatBytes(line.usage.memory) : "–"}</span>
      <Button variant="ghost" size="sm" onPress={() => onAct(line.action.act)} data-testid={line.action.id}>{line.action.label}</Button>
    </div>
  )
}

/** On top, "Now": one card of three figures (memory, CPU, how many processes run) and the live mark. */
function Now({ usage, running }: { usage: ProcessList["usage"]; running: number }) {
  const stat = (label: string, value: string, hint: string) => (
    <div className="flex flex-1 flex-col">
      <Muted className="text-body-xs">{label}</Muted>
      <span className="text-metric leading-7 font-semibold tracking-tight whitespace-nowrap tabular-nums phone:text-title">{value}</span>
      <Muted className="text-body-xs">{hint}</Muted>
    </div>
  )
  return (
    <Group title={t("processes.usage.nowTitle")} aside={<span className="inline-flex items-center gap-1.5 text-small text-success"><Dot color="var(--color-success)" />{t("processes.usage.live")}</span>}>
      <Panel className="flex px-4.5 py-3.5 [&>*+*]:border-l [&>*+*]:border-border [&>*]:pr-4 [&>*+*]:pl-5 phone:px-3 phone:[&>*]:pr-2 phone:[&>*+*]:pl-2.5">
        {stat(t("processes.usage.memory"), formatBytes(usage.memory), t("processes.usage.ofMemory", { total: formatBytes(usage.totalMemory) }))}
        {stat(t("processes.usage.cpu"), `${Math.round(usage.cpu)}%`, t("processes.usage.cores", { count: usage.cores }))}
        {stat(t("processes.usage.processes"), String(running), t("processes.usage.processesHint"))}
      </Panel>
    </Group>
  )
}

/** The last 24 hours: memory as a line over the day, its peak, and when. */
function Day({ list, samples }: { list: ProcessList; samples: readonly UsageSample[] }) {
  const { points, peak, top } = daySamples(samples, list.usage, Date.now())
  const labels = points.map((p, i) => (i + 1 === points.length ? t("processes.usage.now") : clock(p.at)))
  return (
    <Panel className="flex flex-col gap-3">
      <Actions className="justify-between">
        <span><RowTitle>{t("processes.usage.dayTitle")}</RowTitle>{" "}<Muted>{t("processes.usage.dayEvery")}</Muted></span>
        <Muted>{t("processes.usage.peak", { value: formatBytes(peak) })}</Muted>
      </Actions>
      <Chart
        label={t("processes.usage.dayTitle")}
        labels={labels}
        series={[{ name: t("processes.usage.memory"), color: "var(--color-series-7)", values: points.map((p) => (p.memory / top) * 100), tips: points.map((p) => formatBytes(p.memory)) }]}
        top={100}
        className="h-32"
        show={() => ""}
      />
      {samples.length < 2 && <Muted>{t("processes.usage.dayEmpty")}</Muted>}
    </Panel>
  )
}

/** Where Zorel's memory goes: one bar split by part in its colour, and a legend with each part's share. */
function Split({ usage }: { usage: ProcessList["usage"] }) {
  const split = usageSplit(usage)
  if (!split) return null
  const several = split.parts.length > 1 // one part is the whole: a full bar says nothing
  const color = (id: keyof typeof PART_SERIES) => `var(--color-series-${PART_SERIES[id]})`
  return (
    <Group title={t("processes.usage.split")}>
      <Panel className="flex flex-col gap-3">
        {several && (
          <div className="flex h-2 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={split.parts.map((p) => `${t(`processes.usage.parts.${p.id}` as const)} ${formatPercent(p.share)}`).join(", ")}>
            {split.parts.map((p) => <span key={p.id} style={{ flexBasis: `${p.share * 100}%`, background: color(p.id) }} />)}
          </div>
        )}
        <div className={cx("grid gap-x-6 gap-y-2", several && "grid-cols-2 max-[640px]:grid-cols-1")}>
          {split.parts.map((p) => (
            <span key={p.id} className="flex items-center gap-2 text-fg-secondary">
              <Dot color={color(p.id)} />
              <span className="flex-1">{t(`processes.usage.parts.${p.id}` as const)}</span>
              <span className="tabular-nums">{formatBytes(p.memory)}</span>
            </span>
          ))}
        </div>
      </Panel>
    </Group>
  )
}
