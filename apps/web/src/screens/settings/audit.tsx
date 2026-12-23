// Settings › Audit log (GPUI audit.rs): every change to providers, projects, agents, connectors and every approval or undo,
// newest first by day, with who did it and the fields before -> after. Filters by kind, words and days run on the server
// (one page of 50 and the total); each change opens to everything recorded.
import { formatTime, t } from "@zorel/i18n"
import { Button, DatePicker, IconButton, Note, SearchField, Select, SettingsGroup, Collapse, cx , SettingsSkeleton } from "@zorel/ui"
import { ArrowRight, Check, ChevronRight, Folder, Key, Agent, Plug, Shield, Undo, Close } from "@zorel/icons"
import { type ReactNode, useEffect, useState } from "react"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { KINDS, fieldName, groupByDay, look, pager, sentence, shown, span, type AuditGlyph, type AuditKind } from "./audit-rules"
import { Hint, SetStack } from "./parts"
import { Failed } from "../../components/loaded"
import type { AuditEntry } from "./types"

const GLYPHS = { agent: Agent, project: Folder, connector: Plug, undo: Undo, approval: Shield, key: Key } satisfies Record<AuditGlyph, unknown>
const todayKey = () => new Date().toLocaleDateString("sv") // YYYY-MM-DD in this computer's calendar

export default function Audit() {
  const [kind, setKind] = useState<AuditKind>("all")
  const [words, setWords] = useState("")
  const [asked, setAsked] = useState("")
  const [first, setFirst] = useState("")
  const [last, setLast] = useState("")
  const [page, setPage] = useState(0)
  const today = todayKey()

  // Words are asked for once typing pauses (the server filters).
  useEffect(() => {
    const timer = setTimeout(() => {
      setAsked(words)
      setPage(0)
    }, 300)
    return () => clearTimeout(timer)
  }, [words])

  const days = first && last ? { first: first <= last ? first : last, last: first <= last ? last : first } : null
  const bounds = span(days)
  const { state, reload } = useResource(() => engine.settings.audit({ kind, q: asked, ...bounds, page }), [])
  // Any filter moved: ask again (the resource keeps the old page while it loads).
  const key = `${kind}|${asked}|${bounds.from}|${bounds.to}|${page}`
  useEffect(reload, [key, reload])

  const filtered = kind !== "all" || asked.trim() !== "" || days !== null
  const clear = () => {
    setKind("all")
    setWords("")
    setAsked("")
    setFirst("")
    setLast("")
    setPage(0)
  }

  const shownNow = state.kind === "ready" && state.data.entries.length > 0 ? state.data : null
  const count = shownNow ? (({ first, last }) => t("audit.range", { first, last, total: shownNow.total }))(pager(shownNow.total, shownNow.pageSize, shownNow.page, shownNow.entries.length)) : null

  return (
    <SetStack>
      {/* One toolbar: what to match on the first line (kind, words), the days and the result count on the second. */}
      <div className="flex flex-col gap-2 [&_.zr-field-label]:sr-only">
        <div className="flex flex-wrap items-center gap-2">
          <Select label={t("audit.kind")} value={kind} options={KINDS.map((k) => ({ id: k, label: t(`audit.kinds.${k}`) }))} onChange={(k) => { setKind(k as AuditKind); setPage(0) }} size="sm" />
          <SearchField label={t("audit.search")} value={words} onChange={setWords} size="sm" fill className="min-w-50 flex-1" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* The range is one unit: when the row wraps, the two days move together, never apart. */}
          <div className="flex items-center gap-2">
            <DatePicker size="sm" label={t("dateRange.from")} max={today} value={first} onChange={(day) => { setFirst(day); if (!last) setLast(day); setPage(0) }} />
            <ArrowRight size={16} className="text-fg-muted" aria-hidden />
            <DatePicker size="sm" label={t("dateRange.to")} max={today} min={first || undefined} value={last} onChange={(day) => { setLast(day); if (!first) setFirst(day); setPage(0) }} />
          </div>
          <div className="ml-auto flex items-center gap-3">
            {count && <Hint className="tabular-nums">{count}</Hint>}
            {filtered && <Button variant="ghost" size="sm" onPress={clear}>{t("audit.clearFilters")}</Button>}
          </div>
        </div>
      </div>
      {state.kind === "loading" && <SettingsSkeleton groups={[3, 2]} label={t("common.loading")} />}
      {state.kind === "failed" && <Failed detail={state.message} onRetry={reload} />}
      {state.kind === "ready" && <Entries data={state.data} filtered={filtered} page={page} setPage={setPage} />}
    </SetStack>
  )
}

function Entries({ data, filtered, page, setPage }: { data: { entries: readonly AuditEntry[]; total: number; page: number; pageSize: number }; filtered: boolean; page: number; setPage: (p: number) => void }) {
  // The agents' names for "by Duda": read once for the page.
  const agents = useResource(() => engine.agents.list(), ["agents"])
  const agentName = (id: string) => (agents.state.kind === "ready" ? agents.state.data.find((a) => a.id === id)?.name : undefined)
  if (data.entries.length === 0) return <Note>{filtered ? t("audit.noMatch") : t("audit.empty")}</Note>
  const { pages } = pager(data.total, data.pageSize, data.page, data.entries.length)
  return (
    <>
      {groupByDay(data.entries, Date.now()).map((g) => (
        <SettingsGroup key={g.day} title={g.day}>
          {g.entries.map((e) => <AuditRow key={e.id} entry={e} agentName={agentName} />)}
        </SettingsGroup>
      ))}
      {data.total > data.pageSize && (
        <div className="flex items-center justify-end gap-2">
          <Button variant="secondary" size="sm" isDisabled={page === 0} onPress={() => setPage(page - 1)}>{t("audit.newer")}</Button>
          <Hint>{t("audit.pageOf", { page: data.page + 1, pages })}</Hint>
          <Button variant="secondary" size="sm" isDisabled={page + 1 >= pages} onPress={() => setPage(page + 1)}>{t("audit.older")}</Button>
        </div>
      )}
    </>
  )
}

const OUTCOME = { success: Check, denied: Close, failure: Close } as const
const OUTCOME_TONE = { success: "text-success", denied: "text-warning", failure: "text-danger" } as const

/** One line of an entry's details: the field, then what it became. */
function Detail({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex gap-4">
      <dt className="w-28 flex-none text-fg-muted">{name}</dt>
      <dd className="m-0 min-w-0 flex-1">{children}</dd>
    </div>
  )
}

function AuditRow({ entry: e, agentName }: { entry: AuditEntry; agentName: (id: string) => string | undefined }) {
  const [open, setOpen] = useState(false)
  const { glyph } = look(e)
  const Glyph = GLYPHS[glyph]
  const Outcome = OUTCOME[e.outcome]
  const who =
    e.actor.type === "user"
      ? t("audit.byYou")
      : e.actor.type === "agent"
        ? t("audit.by", { name: agentName(e.actor.id) ?? t("audit.removedAgent") })
        : t("audit.by", { name: t("app.name") })
  const meta = [who, formatTime(e.at), e.reason].filter(Boolean).join(" · ")
  const id = `audit-${e.id}`

  return (
    <div className="flex min-h-16 items-start gap-3 py-3 *:not-[.flex-1]:mt-1.5">
      <span className="flex size-7 flex-none items-center justify-center rounded-full bg-hover text-fg-secondary"><Glyph size={16} aria-hidden /></span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="font-medium">{sentence(e)}</div>
        <Hint>{meta}</Hint>
        <Collapse open={open}>
          <dl className="m-0 mt-2.5 flex flex-col gap-1.5 rounded-item bg-hover px-3.5 py-3 text-small" id={id}>
            {e.changes.length === 0 ? (
              <Detail name={t("audit.target")}>{e.target.type} · {e.target.id}</Detail>
            ) : (
              e.changes.map((c) => (
                <Detail key={c.field} name={fieldName(c.field)}>
                  {shown(c.before) !== "—" && <><s className="text-danger">{shown(c.before)}</s> <ArrowRight size={16} aria-hidden /> </>}
                  {shown(c.after)}
                </Detail>
              ))
            )}
          </dl>
        </Collapse>
      </div>
      <span className={cx("inline-flex min-h-7 flex-none items-center gap-1.5 text-small font-medium", OUTCOME_TONE[e.outcome])} data-outcome={e.outcome}><Outcome size={13} aria-hidden /> {t(`audit.outcomes.${e.outcome}`)}</span>
      <span className="inline-flex flex-none text-fg-muted [&[data-open]_svg]:rotate-90 [&_svg]:transition-transform [&_svg]:duration-(--dur-fast) motion-reduce:[&_svg]:transition-none" data-open={open || undefined}>
        <IconButton icon={ChevronRight} label={t("audit.details")} aria-expanded={open} aria-controls={id} onPress={() => setOpen(!open)} />
      </span>
    </div>
  )
}
