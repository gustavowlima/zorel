// An agent's own computer (GPUI computer.rs; parity 6.32-6.34): where the agent runs its commands. None (this computer,
// inside its sandbox and access level), an isolated Linux container (Podman or Docker) where it installs and runs anything,
// or this computer with no sandbox (full access). With a container: the engine's status, the computer now (for a saved
// agent: off, getting its system, starting, running, stopped; Start, Open folder, Restart, Erase) and the folders of this
// computer lent to it. The choice and the folders are the agent's permissions: the Tools tab owns the draft, this is
// controlled (`own`, `lent`, `onChange`).
import { t } from "@zorel/i18n"
import { Button, ConfirmDialog, Field, IconButton, Note, SettingRow, Segmented, cx } from "@zorel/ui"
import { Folder, FolderOpen, Plus, Refresh, Close } from "@zorel/icons"
import { useCallback, useEffect, useState } from "react"
import { engine } from "../../engine.ts"
import { MAX_LENT, canErase, canRestart, canStart, isChanging, ownWarns, withLent, withoutLent, type ComputerStateName, type OwnComputerChoice } from "./computer-rules.ts"
import { Hint, logFailure } from "./parts.tsx"
import { platform } from "../../platform"
import { shell } from "./shell.ts"
import type { ComputerState, ComputerStatus } from "./types.ts"

/** How often a computer that is changing by itself is looked at again. */
export const POLL_MS = 2_500
const CHOICES: readonly OwnComputerChoice[] = ["none", "container", "host"]

/** The dot beside a computer's state: green running, amber on its way, red unavailable, grey otherwise. */
const STATE_DOT: Partial<Record<ComputerStateName, string>> = { running: "bg-success", pulling: "bg-warning", starting: "bg-warning", unavailable: "bg-danger" }

const stateLabel = (state: ComputerStateName) => t(`computer.state.${state}`)
const stateHint = (state: ComputerStateName) => t(`computer.stateHint.${state}`)

/** The hint under the choice: what the computer is, or what the engine says is missing. */
function ownHint(own: OwnComputerChoice, engineStatus: ComputerStatus | null, failed: boolean): string {
  if (own === "none") return t("computer.ownNone")
  if (own === "host") return t("computer.ownHost")
  if (engineStatus?.engine) return t("computer.ownReady", { engine: engineStatus.engine === "podman" ? "Podman" : "Docker" })
  if (engineStatus?.problem) return engineStatus.problem
  if (engineStatus) return t("computer.ownChecking")
  return failed ? t("common.loadFailed") : t("computer.ownChecking")
}

interface OwnComputerProps {
  /** The saved agent this computer belongs to; null for a new agent, which has no computer to show yet. */
  agentId: string | null
  own: OwnComputerChoice
  lent: readonly string[]
  onChange: (change: { own: OwnComputerChoice; lent: string[] }) => void
  /** A team server's computer: folders are typed (the system's picker sees only this computer). */
  remote?: boolean
}

export function OwnComputer({ agentId, own, lent, onChange, remote = false }: OwnComputerProps) {
  const [status, setStatus] = useState<ComputerStatus | null>(null)
  const [statusFailed, setStatusFailed] = useState(false)
  const [now, setNow] = useState<ComputerState | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [typed, setTyped] = useState("")
  const [erasing, setErasing] = useState(false)
  // A team server's computer, or a browser (no system picker): the folder is typed.
  const typedOnly = remote || !platform.supports("folderPicker")

  const loadEngine = useCallback(() => {
    setStatusFailed(false)
    engine.settings.computer().then(setStatus).catch((e) => {
      console.error("computer: engine", e)
      setStatusFailed(true)
    })
  }, [])
  useEffect(() => {
    if (own === "container" && status === null) loadEngine()
  }, [own, status, loadEngine])

  /** The computer now (a saved agent's only). A failed read keeps what was shown. */
  const refresh = useCallback(() => {
    if (!agentId) return
    engine.settings.computerState(agentId).then(setNow).catch(logFailure("computer: state"))
  }, [agentId])
  useEffect(() => {
    if (own === "container") refresh()
  }, [own, refresh])

  // Looks again every few seconds while the computer changes or an action runs, and only then.
  const changing = busy || (now !== null && isChanging(now.state))
  useEffect(() => {
    if (!changing) return
    const timer = setInterval(refresh, POLL_MS)
    return () => clearInterval(timer)
  }, [changing, refresh])

  const choose = (next: OwnComputerChoice) => {
    if (next === own) return
    setNotice(null)
    onChange({ own: next, lent: [...lent] })
  }
  const lend = (path: string): boolean => {
    const next = withLent(lent, path)
    if (!next) {
      if (lent.length >= MAX_LENT) setNotice(t("computer.lentFull"))
      return false
    }
    setNotice(null)
    onChange({ own, lent: next })
    return true
  }
  const pick = () => shell.pickFolder().then((path) => path && lend(path)).catch(logFailure("computer: pick folder"))

  const act = async (run: (id: string) => Promise<unknown>) => {
    if (!agentId) return
    setBusy(true)
    try {
      await run(agentId)
    } catch (e) {
      console.error("computer: action", e)
    }
    setBusy(false)
    refresh()
  }

  const warn = ownWarns(own, status)
  const ready = status?.engine != null
  return (
    <div>
      <SettingRow
        lead={<Folder size={16} aria-hidden />}
        title={t("computer.own")}
        hint={ownHint(own, status, statusFailed)}
        tone={warn ? "warning" : undefined}
        control={
          <Segmented
            label={t("computer.own")}
            value={own}
            options={CHOICES.map((c) => ({ id: c, label: c === "none" ? t("agent.perm.level.none") : c === "container" ? t("computer.ownContainer") : t("computer.ownHostLabel") }))}
            onChange={(id) => choose(id as OwnComputerChoice)}
          />
        }
      />
      {own === "container" && ready && (
        <div className="ml-12 flex flex-col gap-3 border-l border-border pb-3 pl-4 pt-1">
          {agentId && now && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-none items-center gap-2">
                {/* The state is a word beside its dot, never colour alone. */}
                <span className="inline-flex h-5.5 items-center gap-1.5 rounded-full bg-control px-2.5 text-label"><i className={cx("size-2 rounded-full", STATE_DOT[now.state])} aria-hidden />{stateLabel(now.state)}</span>
                <Hint>{now.problem ?? stateHint(now.state)}</Hint>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1">
                {canStart(now.state) && <Button variant="secondary" size="sm" isDisabled={busy} onPress={() => void act(engine.settings.startComputer)}>{t("computer.start")}</Button>}
                <Button variant="ghost" size="sm" onPress={() => void act(engine.settings.openComputerFolder)}><FolderOpen size={16} aria-hidden />{t("computer.openFolder")}</Button>
                {canRestart(now.state) && <Button variant="ghost" size="sm" isDisabled={busy} onPress={() => void act(engine.settings.restartComputer)}><Refresh size={16} aria-hidden />{t("computer.restart")}</Button>}
                {canErase(now.state) && <Button variant="ghost" size="sm" isDisabled={busy} onPress={() => setErasing(true)}>{t("computer.erase")}</Button>}
              </div>
            </div>
          )}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="font-medium">{t("computer.lentTitle")}</div>
                <Hint>{t("computer.lentHint")}</Hint>
              </div>
              {!typedOnly && <Button variant="secondary" size="sm" onPress={() => void pick()}><Plus size={16} aria-hidden />{t("computer.lend")}</Button>}
            </div>
            {lent.map((path) => (
              <div key={path} className="flex items-center gap-2 rounded-control bg-surface px-2.5 py-1.5">
                <Folder size={16} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{path}</span>
                <IconButton icon={Close} label={t("computer.unlend", { path })} onPress={() => { setNotice(null); onChange({ own, lent: withoutLent(lent, path) }) }} />
              </div>
            ))}
            {typedOnly && (
              <div className="flex flex-none items-center gap-2">
                <Field label={t("computer.lentPath")} value={typed} onChange={setTyped} onKeyDown={(e) => e.key === "Enter" && lend(typed) && setTyped("")} />
                <Button variant="secondary" size="sm" onPress={() => lend(typed) && setTyped("")}>{t("computer.lend")}</Button>
              </div>
            )}
            {notice && <Note tone="warning">{notice}</Note>}
          </div>
        </div>
      )}
      <ConfirmDialog isOpen={erasing} title={t("computer.eraseTitle")} body={t("computer.eraseBody")} action={t("computer.erase")} cancel={t("common.cancel")} onCancel={() => setErasing(false)} onConfirm={() => { setErasing(false); void act(engine.settings.eraseComputer) }} />
    </div>
  )
}
