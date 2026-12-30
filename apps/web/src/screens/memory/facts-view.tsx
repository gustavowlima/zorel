// Memory › Facts (spec 036; the port of facts.rs, the owner-approved prototype of 2026-11-17): the tabs All and About you
// with an owner filter on All, the search, one muted line of who sees what is listed, a strip when facts are not
// confirmed in 60 days (Review asks about one at a time: Still true, Edit, Forget), Teach (adds a fact to the owner in
// view) and the facts in groups, each with where it came from and what can be done with it. What leaves the list leaves
// a receipt with Undo.
import { t } from "@zorel/i18n"
import { Button, Dialog, DialogActions, EmptyState, ListGroup, Menu, Page, Segmented, usePhone } from "@zorel/ui"
import { PageControls } from "../../shell/top-bar"
import { ChevronDown, Clock, Plus, Trash } from "@zorel/icons"
import { useMemo, useRef, useState } from "react"
import { VirtualRows } from "../../components/virtual-rows"
import { ROWS } from "../agents/rows"
import { useFactActions } from "./actions"
import { useMemoryData } from "./data"
import { FactEditor, FactRow, OriginLine, type FactHandlers } from "./fact-row"
import { m } from "./messages"
import { buildGroups, isFact, isStale, kept, ownerFilter, ownerName, ownersOf, STALE_DAYS, teachHint, teachScope, whoSees } from "./rules"
import type { Memory } from "./types"

/** A fact row's height before it is measured. */
const FACT_ROW_PX = 72
/** The longest sentence the engine keeps (`NewMemory.text`). */
const TEACH_MAX = 4000

export function FactsView({ tab, onTab, query }: { tab: string; onTab: (tab: string) => void; query: string }) {
  const { memories, loading, failed, reload, owners } = useMemoryData()
  const actions = useFactActions(reload)
  const [review, setReview] = useState(false)
  const [reviewed, setReviewed] = useState<string[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Memory | null>(null)
  const now = Date.now()
  const phone = usePhone()

  const facts = useMemo(() => memories.filter(isFact), [memories])
  const groups = useMemo(() => buildGroups(facts, tab, query, now, owners), [facts, tab, query, now, owners])
  const stale = facts.filter((fact) => isStale(fact, now))
  const forgotten = facts.filter((fact) => fact.state === "forgotten").length
  const onForgotten = tab === "forgotten"

  const openTab = (next: string) => {
    onTab(next)
    setReview(false)
  }

  const handlers: FactHandlers = {
    onEdit: (fact) => setEditing(fact.id),
    onSaveEdit: (fact, text) => {
      setEditing(null)
      if (text !== "" && text !== fact.text) void actions.patch(fact, { text })
    },
    onCancelEdit: () => setEditing(null),
    onPatch: (fact, body, receipt) => void actions.patch(fact, body, receipt),
    onForget: (fact) => void actions.forget(fact),
    onDelete: setDeleting
  }

  if (loading) return <FactsSkeleton />

  // The card of Review: the first stale fact not yet answered in this review.
  const left = stale.filter((fact) => !reviewed.includes(fact.id))
  const reviewing = review ? left[0] : undefined
  const answer = (fact: Memory, body: Record<string, unknown>, receipt?: { label: string; undo: Record<string, unknown> }) => {
    setReviewed((ids) => [...ids, fact.id])
    void actions.patch(fact, body, receipt)
  }

  const empty = (() => {
    if (groups.length > 0) return null
    if (query.trim() !== "") return { title: t("memory.noMatch", { query: query.trim() }), hint: null }
    if (onForgotten) return { title: t("memory.noneForgotten"), hint: t("memory.forgottenHint") }
    return { title: facts.length === 0 ? t("memory.empty") : t("memory.noneHere"), hint: t("memory.emptyHint") }
  })()

  return (
    <Page list className="mem-page">
      <div className="mem-head">
        <OwnerControls tab={tab} facts={facts} onPick={openTab} />
        {stale.length > 0 && !reviewing && !onForgotten && (
          <div className="mem-card mem-strip-warn">
            <span className="mem-warn-icon">
              <Clock size={16} aria-hidden />
            </span>
            <div className="mem-grow">
              <div className="mem-strong">{t("memory.waiting", { count: stale.length })}</div>
              <div className="mem-meta">{t("memory.staleHint", { days: STALE_DAYS })}</div>
            </div>
            <Button size="sm" onPress={() => { setReview(true); setReviewed([]) }}>
              {t("memory.review")}
            </Button>
          </div>
        )}
        {reviewing && (
          <ReviewCard
            fact={reviewing}
            at={reviewed.length + 1}
            count={reviewed.length + left.length}
            editing={editing === reviewing.id}
            onLeave={() => setReview(false)}
            onStill={() => answer(reviewing, { state: "active" })}
            onForget={() => answer(reviewing, { state: "forgotten" }, { label: t("memory.forgot"), undo: { state: "active" } })}
            onEdit={() => setEditing(reviewing.id)}
            onSaveEdit={(text) => {
              setEditing(null)
              if (text !== "" && text !== reviewing.text) void actions.patch(reviewing, { text })
            }}
            onCancelEdit={() => setEditing(null)}
          />
        )}
        {/* The example is for the first use only: nothing kept yet, not a search or a failed read. */}
        {!onForgotten && !reviewing && <Teach key={teachScope(tab)} tab={tab} onTeach={actions.teach} firstUse={facts.length === 0 && query.trim() === "" && !failed} />}
      </div>

      {failed && (
        <div className="mem-retry" role="alert">
          <span>{t("common.loadFailed")}</span>
          <Button size="sm" onPress={reload}>
            {t("common.retry")}
          </Button>
        </div>
      )}

      {/* A read that failed with nothing kept would read "Nothing kept yet" as if the read had worked. */}
      {empty && !(failed && facts.length === 0) && (
        <div id="memory-empty-state">
          <EmptyState scene="memory" title={empty.title} {...(empty.hint ? { hint: empty.hint } : {})} />
        </div>
      )}

      {groups.map((group) => (
        <div key={group.key} data-testid={`group-${group.key}`}>
          <ListGroup
            title={group.title}
            note={group.hint}
            action={group.more && (
              <Button variant="ghost" size="sm" className="-mr-3 text-small font-normal text-fg-muted touch:h-11" onPress={() => openTab(group.more!.scope)}>
                {t("memory.seeAll", { count: group.more.count })}
              </Button>
            )}
          >
            {/* The strip has no room for the hint on a phone. */}
            {phone && group.hint && <p className="mem-meta m-0">{group.hint}</p>}
            {/* A long group (the forgotten, one owner's) mounts only the rows in view. */}
            <VirtualRows
              list
              className={ROWS}
              items={group.facts}
              getKey={(fact) => fact.id}
              estimate={FACT_ROW_PX}
              render={(fact) => (
                <FactRow
                  fact={fact}
                  memories={memories}
                  owners={owners}
                  now={now}
                  showScope={onForgotten}
                  editing={editing === fact.id && reviewing?.id !== fact.id}
                  failed={actions.failed?.id === fact.id ? actions.failed.note : null}
                  {...handlers}
                />
              )}
            />
          </ListGroup>
        </div>
      ))}

      {onForgotten && groups.length > 0 && <p className="mem-meta mem-foot">{t("memory.forgottenHint")}</p>}
      {!onForgotten && forgotten > 0 && (
        <Button variant="ghost" size="sm" className="mem-foot-link" onPress={() => openTab("forgotten")}>
          <Trash size={16} aria-hidden />
          {t("memory.forgotten.link", { count: forgotten })}
        </Button>
      )}

      {actions.receipt && (
        <div className="mem-receipt" role="status" aria-label={m("receiptLabel")}>
          <span className="mem-receipt-text">
            {actions.receipt.label} · {actions.receipt.text}
          </span>
          <Button size="sm" onPress={() => void actions.undo()}>
            {t("memory.undo")}
          </Button>
        </div>
      )}

      <Dialog title={t("memory.deleteTitle")} isOpen={deleting !== null} onClose={() => setDeleting(null)}>
        <p className="mem-meta">{t("memory.deleteBody")}</p>
        <DialogActions>
          <Button onPress={() => setDeleting(null)}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="danger"
            onPress={() => {
              const gone = deleting
              setDeleting(null)
              if (gone) void actions.remove(gone.id)
            }}
          >
            {t("memory.deleteForGood")}
          </Button>
        </DialogActions>
      </Dialog>
    </Page>
  )
}

function FactsSkeleton() {
  return (
    <Page className="mem-page" role="status" aria-label={t("common.loading")}>
      {[0, 1, 2, 3, 4].map((row) => (
        <div key={row} className="mem-skeleton" />
      ))}
    </Page>
  )
}

/** Whose facts are shown, over the list or the map: everyone's or yours, and one project's or agent's. The list and the map share it. */
export function OwnerControls({ tab, facts, onPick }: { tab: string; facts: readonly Memory[]; onPick: (tab: string) => void }) {
  const onForgotten = tab === "forgotten"
  const phone = usePhone()
  const controls = (
    <>
      <Segmented
        label={t("memory.title")}
        options={[
          { id: "all", label: t("memory.tab.all"), count: kept(facts, "all") },
          { id: "user", label: t("memory.tab.personal"), count: kept(facts, "user") }
        ]}
        value={tab === "all" || tab === "user" ? tab : onForgotten ? null : "all"}
        onChange={onPick}
      />
      {!onForgotten && tab !== "user" && <OwnerFilter tab={tab} facts={facts} onPick={onPick} />}
    </>
  )
  // A phone's bar has no room for them: they stand over the list.
  return phone ? <div className="flex flex-wrap items-center justify-between gap-2">{controls}</div> : <PageControls>{controls}</PageControls>
}

/** The owner filter (on All): a menu of All, then Projects and Agents with each owner that holds facts and its count. */
function OwnerFilter({ tab, facts, onPick }: { tab: string; facts: readonly Memory[]; onPick: (tab: string) => void }) {
  const { owners } = useMemoryData()
  const filter = ownerFilter(tab)
  const sections = [
    { heading: t("nav.projects"), prefix: "project:" },
    { heading: t("nav.agents"), prefix: "agent:" }
  ].map((section) => ({ ...section, scopes: ownersOf(facts).filter((scope) => scope.startsWith(section.prefix)) }))
  return (
    <Menu
      trigger={
        <Button variant="secondary" className="mem-owner-filter" aria-label={t("memory.owners")}>
          {filter ? ownerName(filter, owners) : t("memory.owners")}
          <ChevronDown size={16} aria-hidden />
        </Button>
      }
      items={[
        { id: "all", label: t("memory.everyone"), checked: filter === null },
        ...sections.filter((section) => section.scopes.length > 0).flatMap((section) => [
          { type: "section" as const, label: section.heading },
          ...section.scopes.map((scope) => ({ id: scope, label: ownerName(scope, owners), checked: filter === scope, trailing: kept(facts, scope) }))
        ])
      ]}
      onAction={onPick}
    />
  )
}

function ReviewCard(props: {
  fact: Memory
  at: number
  count: number
  editing: boolean
  onLeave: () => void
  onStill: () => void
  onForget: () => void
  onEdit: () => void
  onSaveEdit: (text: string) => void
  onCancelEdit: () => void
}) {
  const { memories, owners } = useMemoryData()
  const { fact, editing } = props
  return (
    <div className="mem-card mem-review" data-testid="review-card">
      <div className="mem-review-head">
        <span className="mem-warn">{t("memory.reviewAt", { at: props.at, count: props.count })}</span>
        <Button variant="ghost" size="sm" onPress={props.onLeave}>
          {t("memory.leaveReview")}
        </Button>
      </div>
      {editing ? (
        <FactEditor initial={fact.text} label={t("common.edit")} onSave={props.onSaveEdit} onCancel={props.onCancelEdit} />
      ) : (
        <div className="mem-lead" data-testid={`review-fact-${fact.id}`}>
          {fact.text}
        </div>
      )}
      <OriginLine fact={fact} memories={memories} owners={owners} showScope={false} editing={editing} />
      {!editing && (
        <div className="mem-row">
          <Button variant="primary" size="sm" onPress={props.onStill}>
            {t("memory.stillTrue")}
          </Button>
          <Button size="sm" onPress={props.onEdit}>
            {t("common.edit")}
          </Button>
          <Button variant="danger" size="sm" onPress={props.onForget}>
            {t("knowledge.forget")}
          </Button>
        </div>
      )}
    </div>
  )
}

// Teach: one line with a + before it; its button turns primary once there is something to teach. Enter teaches.
function Teach({ tab, onTeach, firstUse }: { tab: string; onTeach: (scope: string, text: string) => Promise<string | null>; firstUse: boolean }) {
  const { owners } = useMemoryData()
  const [text, setText] = useState("")
  const input = useRef<HTMLInputElement>(null)
  const [refused, setRefused] = useState<string | null>(null)
  const ready = text.trim() !== ""
  const submit = async () => {
    if (!ready) return
    const why = await onTeach(teachScope(tab), text.trim())
    setRefused(why)
    if (why === null) setText("")
  }
  return (
    <div className="mem-teach-wrap">
      <form
        className="mem-teach"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Plus size={16} aria-hidden />
        <input ref={input} className="mem-teach-input" maxLength={TEACH_MAX} aria-label={t("memory.teachLabel")} placeholder={teachHint(tab, owners)} value={text} onChange={(event) => setText(event.target.value)} />
        <Button type="submit" size="sm" variant={ready ? "primary" : "secondary"} isDisabled={!ready}>
          {t("memory.teachAction")}
        </Button>
      </form>
      <div className="mem-meta" id="memory-audience">
        <span>{m("savedTo", { owner: ownerName(teachScope(tab), owners) })}</span>
        <span>{whoSees(teachScope(tab), owners)}</span>
      </div>
      {/* Only fills the field, and only an empty one: saving is still the person's Teach. */}
      {firstUse && text === "" && (
        <Button
          variant="link"
          size="sm"
          onPress={() => {
            setText(m("example"))
            input.current?.focus()
          }}
        >
          {m("useExample", { example: m("example") })}
        </Button>
      )}
      {refused && (
        <div className="mem-note" role="alert">
          {refused}
        </div>
      )}
    </div>
  )
}
