// One fact of the list: its sentence (or its text being edited, or what it replaces and with what), one line of where it
// came from, and its actions by state (spec 036; the port of fact_row, origin_line and fact_actions).
import { t, type MessageKey } from "@zorel/i18n"
import { Button, IconButton, Menu, cx } from "@zorel/ui"
import { ArrowRight, More, Minus, Pin, Plus, Trash, Undo } from "@zorel/icons"
import { useState } from "react"
import { Link } from "react-router"
import { m } from "./messages"
import { destinations, dayMonth, isEssential, justLearned, ownerName } from "./rules"
import type { Memory, Owners } from "./types"

/** Where a fact came from, in one small line: who wrote or kept it, the chat it was learned in (a link) and its age; on Forgotten also its owner. */
export function OriginLine({ fact, memories, owners, showScope, editing }: { fact: Memory; memories: readonly Memory[]; owners: Owners; showScope: boolean; editing: boolean }) {
  if (editing) return <div className="mem-meta">{t("memory.editKeys")}</div>
  const replaces = fact.replaces != null && memories.some((other) => other.id === fact.replaces)
  const chat = fact.chatId ? owners.chats.find((c) => c.id === fact.chatId) : undefined
  const date = dayMonth(fact.createdAt)
  const link = !replaces && fact.origin !== "manual" ? chat : undefined
  // The first that holds words the line.
  const whoKeys: [boolean, MessageKey][] = [
    [replaces, "knowledge.updatesFact"],
    [fact.origin === "manual", "memory.saidOn"],
    [link !== undefined, "memory.learnedIn"],
    [true, "memory.learnedOn"]
  ]
  const who = t(whoKeys.find(([holds]) => holds)![1], { date })
  return (
    <div className="mem-meta">
      <span>{who}</span>
      {link && (
        <Link className="mem-link" to={`/chat/${link.id}`}>
          {link.title}
        </Link>
      )}
      {(replaces || link) && <span>· {date}</span>}
      {showScope && <span className="mem-owner">{ownerName(fact.scope, owners)}</span>}
    </div>
  )
}

/** The text of a fact being edited: Enter saves, Esc or leaving the field cancels. */
export function FactEditor({ initial, label, onSave, onCancel }: { initial: string; label: string; onSave: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(initial)
  return (
    <textarea
      className="zr-input zr-textarea mem-edit"
      aria-label={label}
      // biome-ignore lint/a11y/noAutofocus: the editor only mounts after an explicit edit action, so focus follows the user's intent
      autoFocus
      rows={2}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={onCancel}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
          event.preventDefault()
          onSave(text.trim())
        } else if (event.key === "Escape") onCancel()
      }}
    />
  )
}

export interface FactHandlers {
  onEdit: (fact: Memory) => void
  onSaveEdit: (fact: Memory, text: string) => void
  onCancelEdit: () => void
  onPatch: (fact: Memory, body: Record<string, unknown>, receipt?: { label: string; undo: Record<string, unknown> }) => void
  onForget: (fact: Memory) => void
  onDelete: (fact: Memory) => void
}

interface FactRowProps extends FactHandlers {
  fact: Memory
  memories: readonly Memory[]
  owners: Owners
  now: number
  showScope: boolean
  editing: boolean
  /** Why the last change to this fact was refused. */
  failed: string | null
}

export function FactRow({ fact, memories, owners, now, showScope, editing, failed, ...on }: FactRowProps) {
  const target = fact.replaces != null ? memories.find((other) => other.id === fact.replaces) : undefined
  const forgotten = fact.state === "forgotten"
  return (
    <div className="mem-fact" data-testid={`fact-row-${fact.id}`}>
      <div className="mem-fact-main">
        <div className="mem-fact-text">
          {editing ? (
            <FactEditor initial={fact.text} label={t("common.edit")} onSave={(text) => on.onSaveEdit(fact, text)} onCancel={on.onCancelEdit} />
          ) : target ? (
            <div className="mem-diff">
              <div className="mem-del"><span className="mem-diff-tag" role="img" aria-label={t("knowledge.diffBefore")} title={t("knowledge.diffBefore")}><Minus size={16} /></span><span>{target.text}</span></div>
              <div className="mem-add"><span className="mem-diff-tag" role="img" aria-label={t("knowledge.diffAfter")} title={t("knowledge.diffAfter")}><Plus size={16} /></span><span>{fact.text}</span></div>
            </div>
          ) : (
            <div className={cx("mem-sentence", forgotten && "mem-forgotten")}>{fact.text}</div>
          )}
          <OriginLine fact={fact} memories={memories} owners={owners} showScope={showScope} editing={editing} />
        </div>
        {!editing && <FactActions fact={fact} owners={owners} now={now} {...on} />}
      </div>
      {failed && (
        <div className="mem-note" role="alert">
          {failed}
        </div>
      )}
    </div>
  )
}

// A forgotten fact comes back (Restore) or goes for good (Delete for good, which asks first). An active one has its pin
// (pressed while it is always in context) and its menu; one learned today has Undo first, which forgets it.
function FactActions({ fact, owners, now, onEdit, onPatch, onForget, onDelete }: { fact: Memory; owners: Owners; now: number } & FactHandlers) {
  if (fact.state === "forgotten") {
    return (
      <div className="mem-actions">
        <Button size="sm" onPress={() => onPatch(fact, { state: "active" }, { label: t("memory.restored"), undo: { state: "forgotten" } })}>
          <Undo size={16} aria-hidden /> {t("knowledge.restore")}
        </Button>
        <IconButton icon={Trash} label={t("memory.deleteForGood")} onPress={() => onDelete(fact)} />
      </div>
    )
  }
  const pinned = isEssential(fact)
  const places = destinations(fact.scope, owners)
  const entries = [
    { id: "edit", label: t("common.edit") },
    ...places.map((scope) => ({ id: `move:${scope}`, label: `${t("memory.moveTo")} ${ownerName(scope, owners)}`, icon: ArrowRight })),
    { id: "forget", label: t("knowledge.forget"), danger: true }
  ]
  const act = (id: string) => {
    if (id === "edit") onEdit(fact)
    else if (id === "forget") onForget(fact)
    else if (id.startsWith("move:")) {
      const scope = id.slice("move:".length)
      onPatch(fact, { scope }, { label: `${t("memory.movedTo")} ${ownerName(scope, owners)}`, undo: { scope: fact.scope } })
    }
  }
  return (
    <div className="mem-actions">
      {justLearned(fact, now) && (
        <Button variant="ghost" size="sm" onPress={() => onForget(fact)}>
          {t("memory.undo")}
        </Button>
      )}
      <IconButton
        icon={Pin}
        aria-pressed={pinned}
        label={pinned ? t("memory.unpin") : t("knowledge.essential")}
        onPress={() => onPatch(fact, { essential: !pinned })}
      />
      <Menu trigger={<IconButton icon={More} label={t("common.more")} />} items={entries} onAction={act} />
    </div>
  )
}
