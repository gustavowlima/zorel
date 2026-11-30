// The Changes tab: the turns that changed files, newest first. A turn opens to its files (status, path, +/−) and their
// diffs, fetched once per turn; a file narrows the diffs to it. Pressing or dragging over diff lines starts a review
// comment that goes to the message box (side.rs).
import { engine } from "../../../engine"
import { t, formatAge } from "@zorel/i18n"
import { Button, Select } from "@zorel/ui"
import { ChevronDown, ChevronRight, GitBranch } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { commentParagraph, parseDiff, type DiffLine } from "./diff"
import { baseOf, FOLDER, isAgents, keepsTurn } from "./rules"
import type { ChangedTurn, FileDiff, Worktree } from "./types"
import { Delta, Empty, StatusMark } from "./ui"
import { Failed, Loading } from "../../../components/loaded"

export interface ChangesFocus {
  turn: string
  /** One file the diffs are narrowed to. */
  path: string | null
}

const diffs = new Map<string, Promise<FileDiff[]>>()
/** A turn's diff, fetched once (a failed fetch is tried again the next time). */
function turnDiff(turn: string): Promise<FileDiff[]> {
  let known = diffs.get(turn)
  if (!known) {
    known = engine.panels.turnDiff(turn).then((d) => [...d.files])
    known.catch(() => diffs.delete(turn))
    diffs.set(turn, known)
  }
  return known
}

interface ChangesTabProps {
  turns: readonly ChangedTurn[]
  focus: ChangesFocus | null
  onFocus: (focus: ChangesFocus | null) => void
  /** Worktrees of the channel (the picker narrows the turns to one agent's copy), when the chat has any. */
  worktrees: readonly Worktree[]
  gitBase: string | null
  only: string | null
  onOnly: (only: string | null) => void
  onAddToChat: (text: string) => void
}

export function ChangesTab({ turns, focus, onFocus, worktrees, gitBase, only, onOnly, onAddToChat }: ChangesTabProps) {
  const copies = worktrees.flatMap((w) => (w.agentId ? [w.agentId] : []))
  const shown = turns.filter((turn) => keepsTurn(only, turn.agentId, copies)).sort((a, b) => b.at - a.at)
  const agents = worktrees.filter(isAgents)
  const picker =
    agents.length > 0 ? (
      <div className="pn-picker">
        <GitBranch size={14} aria-hidden />
        <Select
          label={t("worktrees.pick")}
          value={only === null ? "*" : only === FOLDER ? "folder" : only}
          onChange={(id) => {
            onOnly(id === "*" ? null : id === "folder" ? FOLDER : id)
            onFocus(null)
          }}
          options={[
            { id: "*", label: t("worktrees.all") },
            { id: "folder", label: `${baseOf(worktrees, gitBase)} · ${t("worktrees.folder")}` },
            ...agents.map((w) => ({ id: w.agentId ?? "", label: `${w.branch} · +${Math.round(w.added)} −${Math.round(w.removed)}` }))
          ]}
        />
      </div>
    ) : null
  if (shown.length === 0) {
    return (
      <>
        {picker}
        <Empty title={t("workspace.noChanges")} hint={t("workspace.noChangesHint")} />
      </>
    )
  }
  const current = focus ?? { turn: shown[0]?.turnId ?? "", path: null }
  return (
    <div className="pn-column">
      {picker}
      {shown.map((turn) => {
        const open = turn.turnId === current.turn
        const added = turn.changes.reduce((sum, c) => sum + c.added, 0)
        const removed = turn.changes.reduce((sum, c) => sum + c.removed, 0)
        return (
          <section key={turn.turnId} className="pn-turn">
            <Button
              className="pn-turn-head"
              aria-expanded={open}
              onPress={() => onFocus(open ? { turn: "", path: null } : { turn: turn.turnId, path: null })}
            >
              {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
              <span className="pn-grow">{t("workspace.turnBy", { agent: turn.agentName, time: formatAge(turn.at) })}</span>
              {turn.revertedAt !== null ? <span className="pn-muted">{t("workspace.undone")}</span> : <Delta added={added} removed={removed} />}
            </Button>
            {open && <TurnFiles turn={turn} path={current.path} onFocus={onFocus} onAddToChat={onAddToChat} />}
          </section>
        )
      })}
    </div>
  )
}

function TurnFiles({ turn, path, onFocus, onAddToChat }: { turn: ChangedTurn; path: string | null; onFocus: ChangesTabProps["onFocus"]; onAddToChat: (text: string) => void }) {
  const [state, setState] = useState<{ kind: "loading" } | { kind: "failed" } | { kind: "ready"; files: FileDiff[] }>({ kind: "loading" })
  useEffect(() => {
    let live = true
    setState({ kind: "loading" })
    turnDiff(turn.turnId).then(
      (files) => live && setState({ kind: "ready", files }),
      (error) => {
        console.warn("diff", error)
        if (live) setState({ kind: "failed" })
      }
    )
    return () => {
      live = false
    }
  }, [turn.turnId])
  return (
    <div className="pn-turn-body">
      <ul className="pn-rows" aria-label={t("workspace.changes")}>
        {turn.changes.map((change) => {
          const selected = path === change.path
          return (
            <li key={change.path}>
              <Button className="pn-row" aria-pressed={selected} data-selected={selected || undefined} onPress={() => onFocus({ turn: turn.turnId, path: selected ? null : change.path })}>
                <StatusMark status={change.status} />
                <span className="pn-grow pn-mono pn-truncate">{change.path}</span>
                <Delta added={change.added} removed={change.removed} />
              </Button>
            </li>
          )
        })}
      </ul>
      {state.kind === "loading" && (
        <div className="pn-inline">
          <Loading label={t("workspace.loadingDiff")} />
          <span>{t("workspace.loadingDiff")}</span>
        </div>
      )}
      {state.kind === "failed" && <Failed detail={t("common.loadFailedHint")} />}
      {state.kind === "ready" &&
        state.files
          .filter((file) => path === null || file.path === path)
          .map((file) => (
            <div key={file.path} className="pn-diff-card">
              <div className="pn-diff-head">
                <span className="pn-grow pn-mono pn-truncate">{file.path}</span>
                <Delta added={file.added} removed={file.removed} />
              </div>
              {file.patch === "" ? <p className="pn-muted pn-pad">{t("workspace.binary")}</p> : <DiffView path={file.path} patch={file.patch} onAddToChat={onAddToChat} />}
            </div>
          ))}
    </div>
  )
}

interface Pick {
  from: number
  to: number
  dragging: boolean
  comment: string | null
}

/** One file's diff: lines with their numbers; a press (or a drag) on lines picks them and opens a comment box. */
export function DiffView({ path, patch, onAddToChat }: { path: string; patch: string; onAddToChat: (text: string) => void }) {
  const lines = useRef<DiffLine[]>([])
  lines.current = parseDiff(patch)
  const [pick, setPick] = useState<Pick | null>(null)
  const [text, setText] = useState("")
  useEffect(() => {
    // A release anywhere ends the drag (the pointer may leave the lines).
    const end = () => setPick((p) => (p?.dragging ? { ...p, dragging: false, comment: "" } : p))
    window.addEventListener("pointerup", end)
    return () => window.removeEventListener("pointerup", end)
  }, [])
  const selected = pick ? [Math.min(pick.from, pick.to), Math.max(pick.from, pick.to)] : null
  const send = () => {
    if (!pick) return
    const paragraph = commentParagraph(path, lines.current, pick.from, pick.to, text.trim())
    if (paragraph) onAddToChat(paragraph)
    setPick(null)
    setText("")
  }
  return (
    <div className="pn-diff" role="table" aria-label={path}>
      {lines.current.map((line, i) => (
        <div key={i}>
          <div
            role="row"
            className={`pn-line pn-line-${line.kind}`}
            data-picked={selected && i >= (selected[0] ?? 0) && i <= (selected[1] ?? 0) ? "" : undefined}
            onPointerDown={line.kind === "hunk" ? undefined : () => { setText(""); setPick({ from: i, to: i, dragging: true, comment: null }) }}
            onPointerEnter={() => setPick((p) => (p?.dragging ? { ...p, to: i } : p))}
          >
            <span className="pn-num">{line.old ?? ""}</span>
            <span className="pn-num">{line.new ?? ""}</span>
            <span className="pn-code">{line.text}</span>
          </div>
          {pick?.comment !== null && pick && !pick.dragging && Math.max(pick.from, pick.to) === i && (
            <div className="pn-comment">
              <textarea className="zr-input zr-textarea" autoFocus aria-label={t("diff.comment")} placeholder={t("diff.commentHint")} value={text} onChange={(e) => setText(e.target.value)} />
              <div className="pn-actions">
                <Button size="sm" variant="ghost" onPress={() => setPick(null)}>
                  {t("common.cancel")}
                </Button>
                <Button size="sm" variant="primary" isDisabled={text.trim() === ""} onPress={send}>
                  {t("diff.addComment")}
                </Button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
