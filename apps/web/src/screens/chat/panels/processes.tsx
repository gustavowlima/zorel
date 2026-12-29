// A chat's background processes, in its header (parity 6.30; apps/desktop/src/screens/chat/processes.rs): how many
// servers, shells and agent sessions the chat keeps running, with the CPU and memory of each and a Stop, and See all,
// which opens Settings › Processes. Nothing shows when there are none. The list is read when the chat opens, when its
// status changes (`refreshKey`) and every five seconds while the popover is open: nothing polls with it shut.
import { engine } from "../../../engine"
import { formatBytes, t, type MessageKey } from "@zorel/i18n"
import { AgentFace, IconButton, MenuList, MenuRow, MenuSection, MenuSeparator, Popover, buttonStyles } from "@zorel/ui"
import { ChevronRight, Close, Rectangle, Server, Terminal } from "@zorel/icons"
import { useCallback, useEffect, useState, type ReactNode } from "react"
import { Button as AriaButton } from "react-aria-components"
import { ofChat, type ChatProcess, type ProcessKind } from "./rules"
import type { ProcessList } from "./types"

const EVERY_MS = 5000

type AgentLook = { name: string; color: string | null | undefined; position: number }

/** How a process shows: its mark, its name and, before its use, what it is doing. */
function lookOf(what: ProcessKind, agentOf: (id: string | null) => AgentLook): { mark: ReactNode; name: string; detail?: string } {
  if (what.kind === "server") return { mark: <Server size={16} aria-hidden />, name: `${what.command} · ${what.ports.map((port) => `:${port}`).join(" ")}` }
  if (what.kind === "terminal") return { mark: <Terminal size={16} aria-hidden />, name: what.label ?? t("processes.shell", { n: what.n }), detail: t(what.busy ? "processes.busy" : "processes.idle") }
  const agent = agentOf(what.agentId)
  return { mark: <AgentFace {...agent} size={20} />, name: agent.name, detail: providerName(what.provider) }
}

/** What it takes: the memory, and the CPU once there is any to speak of. */
const usage = (cpu: number, memory: number) => [formatBytes(memory), Math.round(cpu) > 0 ? `${Math.round(cpu)}% ${t("processes.usage.cpu")}` : ""].filter(Boolean).join(" · ")

interface ChatProcessesProps {
  chatId: string
  /** An agent's name and face by id (null: Zorel / the assistant). */
  agentOf: (id: string | null) => AgentLook
  /** Changes when the chat's status does: the list is read again. */
  refreshKey?: unknown
  onSeeAll: () => void
  /** Controlled by the phone header's "…" menu, which lists it only when `onCount` says there are some. */
  isOpen?: boolean
  onOpenChange?: (open: boolean) => void
  onCount?: (count: number) => void
}

export function ChatProcesses({ chatId, agentOf, refreshKey, onSeeAll, isOpen, onOpenChange, onCount }: ChatProcessesProps) {
  const [list, setList] = useState<ProcessList | undefined>()
  const [own, setOwn] = useState(false)
  const open = isOpen ?? own
  const setOpen = (next: boolean) => (setOwn(next), onOpenChange?.(next))
  const read = useCallback(() => {
    engine.panels.processes().then(setList, (error: unknown) => console.warn("/api/processes", error)) // kept when a later read fails
  }, [])
  useEffect(read, [read, refreshKey, chatId])
  useEffect(() => {
    if (!open) return
    read()
    const timer = setInterval(read, EVERY_MS)
    return () => clearInterval(timer)
  }, [open, read])
  const count = list ? ofChat(list, chatId).rows.length : 0
  useEffect(() => onCount?.(count), [count])

  if (!list) return null
  const mine = ofChat(list, chatId)
  if (mine.rows.length === 0) return null
  const stop = async (row: ChatProcess) => {
    const { stop } = row
    try {
      if (stop.type === "server") await engine.panels.stopServerProcess(stop.pid)
      else if (stop.type === "terminal") await engine.panels.closeTerminal(stop.chat, stop.id)
      else await engine.panels.closeSession(stop.key)
    } catch (error) {
      console.warn("stop", error)
    }
    read()
  }
  const key = (row: ChatProcess) => (row.stop.type === "server" ? `server-${row.stop.pid}` : row.stop.type === "terminal" ? `terminal-${row.stop.id}` : `session-${row.stop.key}`)
  return (
    <Popover
      label={t("processes.title")}
      placement="bottom end"
      body="menu"
      className="w-80"
      isOpen={open}
      onOpenChange={setOpen}
      trigger={
        <AriaButton className={buttonStyles({ variant: "ghost", size: "sm" })} aria-label={t("processes.inChat", { count: mine.rows.length })}>
          <Server size={16} aria-hidden /> {mine.rows.length}
        </AriaButton>
      }
    >
      <MenuList label={t("processes.title")} role="group" className="max-h-[min(26rem,70vh)]">
        <MenuSection className="flex justify-between gap-3">
          {t("processes.title")}
          {mine.rows.length > 1 ? <span className="font-normal tabular-nums">{usage(mine.cpu, mine.memory)}</span> : null}
        </MenuSection>
        {mine.rows.map((row) => {
          const { mark, name, detail } = lookOf(row.what, agentOf)
          return (
            <li key={key(row)} className="flex min-h-(--menu-row-h) items-center gap-2 rounded-inset py-1 pr-1 pl-2 hover:bg-hover" style={{ marginLeft: row.nested ? 28 : undefined }}>
              <span className="inline-flex size-5 flex-none items-center justify-center text-fg-muted">{mark}</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-small leading-small text-fg">{name}</span>
                <span className="truncate text-label leading-label text-fg-muted tabular-nums">{[detail, usage(row.cpu, row.memory)].filter(Boolean).join(" · ")}</span>
              </span>
              {/* A server is stopped; a shell or a session is closed. */}
              <IconButton icon={row.what.kind === "server" ? Rectangle : Close} label={`${t(row.what.kind === "server" ? "processes.stop" : "processes.close")}: ${name}`} className="text-fg-muted" onPress={() => void stop(row)} />
            </li>
          )
        })}
        <MenuSeparator />
        <MenuRow lead="check" label={t("processes.seeAll")} trailing={<ChevronRight size={16} aria-hidden />} onPress={() => (setOpen(false), onSeeAll())} />
      </MenuList>
    </Popover>
  )
}

/** The harness's name from the catalog (an unknown provider shows as its id). */
const providerName = (provider: string) => {
  const key = `model.providers.${provider}`
  const text = t(key as MessageKey)
  return text === key ? provider : text
}
