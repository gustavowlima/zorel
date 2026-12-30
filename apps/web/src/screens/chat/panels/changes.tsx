// The Changes tab: what isn't committed yet in the chat's folder, then the turns that changed files, newest first. Each opens to its files (status, path, +/−) and their
// diffs (a turn's are fetched once); a file narrows the diffs to it. The tab scrolls itself, so only the diffs in sight are drawn.
import { engine } from "../../../engine"
import { t, formatAge } from "@zorel/i18n"
import { Virtualizer } from "@pierre/diffs/react"
import { Button, EmptyRow, Select, cx } from "@zorel/ui"
import { ChevronDown, ChevronRight, Branch } from "@zorel/icons"
import { type ReactNode, useEffect, useState } from "react"
import type { Resource } from "../../../state/resource"
import { m } from "../messages"
import { DiffView } from "./diff-view"
import { baseOf, FOLDER, isAgents, keepsTurn } from "./rules"
import type { ChangedTurn, FileDiff, Worktree } from "./types"
import { Delta, MONO, PRESS_ROW, Rows, StatusMark, STILL, Text } from "./ui"
import { Loading, reasonOf } from "../../../components/loaded"

export interface ChangesFocus {
  turn: string
  /** One file the diffs are narrowed to. */
  path: string | null
}

/** The focus of what isn't committed (a turn's focus is its id). */
const UNCOMMITTED = "uncommitted"
const NOTHING: Resource<readonly FileDiff[]> = { kind: "ready", data: [], reloading: false }
/** Files whose diffs still show all at once. */
const MANY = 20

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
  /** What isn't committed yet in the chat's folder. */
  uncommitted: Resource<readonly FileDiff[]>
  gitBase: string | null
  only: string | null
  onOnly: (only: string | null) => void
  onAddToChat: (text: string) => void
}

export function ChangesTab({ turns, focus, onFocus, worktrees, uncommitted, gitBase, only, onOnly, onAddToChat }: ChangesTabProps) {
  const copies = worktrees.flatMap((w) => (w.agentId ? [w.agentId] : []))
  const shown = turns.filter((turn) => keepsTurn(only, turn.agentId, copies)).sort((a, b) => b.at - a.at)
  const agents = worktrees.filter(isAgents)
  const picker =
    agents.length > 0 ? (
      <div className="flex items-center gap-2 px-6 pb-2 text-fg-muted phone:px-4">
        <Branch size={16} aria-hidden />
        <Select
          variant="filter"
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
  // The folder's own work, whoever did it: not part of one agent's copy.
  const open = only === null || only === FOLDER ? uncommitted : NOTHING
  const files = open.kind === "ready" ? open.data : []
  if (shown.length === 0 && files.length === 0) {
    return (
      <>
        {picker}
        {open.kind === "loading" ? <Loading /> : (
          <div className="p-3">
            {open.kind === "failed" ? <EmptyRow title={t("common.loadFailed")} hint={reasonOf(open.message)} /> : <EmptyRow title={t("workspace.noChanges")} hint={m("changesHint")} />}
          </div>
        )}
      </>
    )
  }
  const current = focus ?? { turn: shown[0]?.turnId ?? UNCOMMITTED, path: null }
  const groupProps = (id: string) => ({
    open: id === current.turn,
    onToggle: () => onFocus({ turn: id === current.turn ? "" : id, path: null })
  })
  const listProps = (id: string) => ({ path: current.path, onPath: (path: string | null) => onFocus({ turn: id, path }), onAddToChat })
  return (
    <Virtualizer className="min-h-0 flex-1 overflow-y-auto pb-1">
    <div>
      {picker}
      {files.length > 0 && (
        <Group title={m("uncommitted")} mark={<DeltaOf changes={files} />} {...groupProps(UNCOMMITTED)}>
          <Files changes={files} diffs={{ kind: "ready", files }} {...listProps(UNCOMMITTED)} />
        </Group>
      )}
      {shown.map((turn) => (
        <Group
          key={turn.turnId}
          title={t("workspace.turnBy", { agent: turn.agentName, time: formatAge(turn.at) })}
          mark={turn.revertedAt !== null ? <Text as="span">{t("workspace.undone")}</Text> : <DeltaOf changes={turn.changes} />}
          {...groupProps(turn.turnId)}
        >
          <TurnFiles turn={turn} {...listProps(turn.turnId)} />
        </Group>
      ))}
    </div>
    </Virtualizer>
  )
}

const DeltaOf = ({ changes }: { changes: ChangedTurn["changes"] }) => <Delta added={changes.reduce((sum, c) => sum + c.added, 0)} removed={changes.reduce((sum, c) => sum + c.removed, 0)} />

/** One set of changes: its line (who and when, or that it isn't committed) that opens to the files. */
function Group({ title, mark, open, onToggle, children }: { title: string; mark: ReactNode; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section className="border-b border-border last:border-b-0">
      <Button variant="ghost" className={cx(STILL, "h-auto w-full justify-start gap-2.5 rounded-none bg-transparent px-6 py-3 text-left text-body leading-body font-medium text-fg data-[hovered]:bg-hover phone:px-4 touch:min-h-11")} aria-expanded={open} onPress={onToggle}>
        {open ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
        <span className="min-w-0 flex-1">{title}</span>
        {mark}
      </Button>
      {open && children}
    </section>
  )
}

type Diffs = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; files: readonly FileDiff[] }
interface FilesProps {
  /** One file the diffs are narrowed to. */
  path: string | null
  onPath: (path: string | null) => void
  onAddToChat: (text: string) => void
}

function TurnFiles({ turn, ...rest }: { turn: ChangedTurn } & FilesProps) {
  const [diffs, setDiffs] = useState<Diffs>({ kind: "loading" })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    setDiffs({ kind: "loading" })
    turnDiff(turn.turnId).then(
      (files) => live && setDiffs({ kind: "ready", files }),
      (error) => {
        console.warn("diff", error)
        if (live) setDiffs({ kind: "failed" })
      }
    )
    return () => {
      live = false
    }
  }, [turn.turnId, attempt])
  return <Files changes={turn.changes} diffs={diffs} onRetry={() => setAttempt((n) => n + 1)} {...rest} />
}

/** The changed files and their diffs. Past MANY files the list scrolls on its own and a diff shows for the file pressed. */
function Files({ changes, diffs, path, onPath, onAddToChat, onRetry }: { changes: ChangedTurn["changes"]; diffs: Diffs; onRetry?: () => void } & FilesProps) {
  const many = changes.length > MANY
  return (
    <div>
      <Rows aria-label={t("workspace.changes")} className={cx("px-4 pb-2 phone:px-2", many && "max-h-72 overflow-y-auto")}>
        {changes.map((change) => {
          const selected = path === change.path
          return (
            <li key={change.path}>
              <Button variant="ghost" className={cx(PRESS_ROW, STILL, "h-auto justify-start font-normal touch:min-h-11")} aria-pressed={selected} data-selected={selected || undefined} onPress={() => onPath(selected ? null : change.path)}>
                <StatusMark status={change.status} />
                <span className={cx("min-w-0 flex-1 truncate text-small", MONO)}>{change.path}</span>
                <Delta added={change.added} removed={change.removed} />
              </Button>
            </li>
          )
        })}
      </Rows>
      {diffs.kind === "loading" && (
        <div className="flex items-center gap-2 px-6 pb-3 text-fg-muted">
          <Loading label={t("workspace.loadingDiff")} />
          <span>{t("workspace.loadingDiff")}</span>
        </div>
      )}
      {diffs.kind === "failed" && (
        <div className="px-3 pb-3" role="alert">
          <EmptyRow title={t("common.loadFailed")} action={<Button size="sm" onPress={onRetry}>{t("common.retry")}</Button>} />
        </div>
      )}
      {diffs.kind === "ready" &&
        diffs.files
          .filter((file) => (path === null ? !many : file.path === path))
          .map((file) => (
            <div key={file.path} className="mx-3 mb-3 overflow-hidden rounded-card bg-canvas">
              <div className="flex items-center gap-2 px-3 py-2">
                <span className={cx("min-w-0 flex-1 truncate text-small", MONO)}>{file.path}</span>
                <Delta added={file.added} removed={file.removed} />
              </div>
              {file.patch === "" ? <Text className="p-4">{t("workspace.binary")}</Text> : <DiffView path={file.path} patch={file.patch} onAddToChat={onAddToChat} />}
            </div>
          ))}
    </div>
  )
}
