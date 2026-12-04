// A chat's background processes, in its header (parity 6.30; apps/desktop/src/screens/chat/processes.rs): how many
// servers, shells and agent sessions the chat keeps running, with the CPU and memory of each and a Stop, and See all,
// which opens Settings › Processes. Nothing shows when there are none. The list is read when the chat opens, when its
// status changes (`refreshKey`) and every five seconds while the popover is open: nothing polls with it shut.
import { engine } from "../../../engine"
import { formatBytes, t, type MessageKey } from "@zorel/i18n"
import { Button } from "@zorel/ui"
import { Server } from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import { Dialog, DialogTrigger, Popover, Button as AriaButton } from "react-aria-components"
import { ofChat, type ChatProcess, type ProcessKind } from "./rules"
import type { ProcessList } from "./types"

const EVERY_MS = 5000

/** A row's name, worded as the web does: a server's command and ports, a shell's label or number, a session's agent and harness. */
function processTitle(what: ProcessKind, agent: string, harness: string): string {
  if (what.kind === "server") return `${what.command} · ${what.ports.map((port) => `:${port}`).join(" ")}`
  if (what.kind === "terminal") return what.label ?? t("processes.shell", { n: what.n })
  return t("processes.session", { agent, harness })
}

/** Stop for a server, Close for a shell or a session. */
const stopLabel = (what: ProcessKind) => (what.kind === "server" ? t("processes.stop") : t("processes.close"))

const usage = (cpu: number, memory: number) => `${Math.round(cpu)}% · ${formatBytes(memory)}`

interface ChatProcessesProps {
  chatId: string
  /** Name of an agent by id (null: Zorel / the assistant). */
  agentName: (id: string | null) => string
  /** Changes when the chat's status does: the list is read again. */
  refreshKey?: unknown
  onSeeAll: () => void
}

export function ChatProcesses({ chatId, agentName, refreshKey, onSeeAll }: ChatProcessesProps) {
  const [list, setList] = useState<ProcessList | undefined>()
  const [open, setOpen] = useState(false)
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
    <DialogTrigger isOpen={open} onOpenChange={setOpen}>
      <AriaButton className="zr-button zr-button-ghost zr-size-sm" aria-label={t("processes.inChat", { count: mine.rows.length })}>
        <Server size={14} aria-hidden /> {mine.rows.length}
      </AriaButton>
      <Popover className="zr-popover pn-processes" placement="bottom end">
        <Dialog className="pn-roster" aria-label={t("processes.title")}>
          <div className="pn-head-line">
            <strong className="pn-grow">{t("processes.inChat", { count: mine.rows.length })}</strong>
            <span className="pn-muted">{usage(mine.cpu, mine.memory)}</span>
          </div>
          <ul className="pn-rows">
            {mine.rows.map((row) => {
              const agent = row.what.kind === "session" ? agentName(row.what.agentId) : ""
              const harness = row.what.kind === "session" ? providerName(row.what.provider) : ""
              const name = processTitle(row.what, agent, harness)
              return (
                <li key={key(row)} className="pn-row-static" style={{ paddingLeft: row.nested ? 24 : undefined }}>
                  <span className="pn-grow pn-truncate">{name}</span>
                  <span className="pn-muted">{usage(row.cpu, row.memory)}</span>
                  <Button size="sm" variant="ghost" aria-label={`${stopLabel(row.what)}: ${name}`} onPress={() => void stop(row)}>
                    {stopLabel(row.what)}
                  </Button>
                </li>
              )
            })}
          </ul>
          <Button size="sm" variant="ghost" onPress={() => (setOpen(false), onSeeAll())}>
            {t("processes.seeAll")}
          </Button>
        </Dialog>
      </Popover>
    </DialogTrigger>
  )
}

/** The harness's name from the catalog (an unknown provider shows as its id). */
const providerName = (provider: string) => {
  const key = `model.providers.${provider}`
  const text = t(key as MessageKey)
  return text === key ? provider : text
}
