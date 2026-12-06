// Settings › Audit log (GPUI audit.rs): every change to providers, projects, agents, connectors and every approval or undo,
// newest first by day, with who did it and the fields before -> after. Filters by kind, words and days run on the server
// (one page of 50 and the total); each change opens to everything recorded.
import { formatTime, t } from "@zorel/i18n"
import { Button, DatePicker, IconButton, Note, SearchField, Select, SettingsGroup, Collapse } from "@zorel/ui"
import { ArrowRight, Check, ChevronRight, Folder, KeyRound, Orbit, Plug, Shield, Undo2, X } from "lucide-react"
import { useEffect, useState } from "react"
import { engine } from "../../engine.ts"
import { useResource } from "../../state/resource.ts"
import { KINDS, fieldName, groupByDay, look, pager, sentence, shown, span, type AuditGlyph, type AuditKind } from "./audit-rules.ts"
import { Failed, Loading } from "../../components/loaded"
import type { AuditEntry } from "./types.ts"

const GLYPHS = { agent: Orbit, project: Folder, connector: Plug, undo: Undo2, approval: Shield, key: KeyRound } satisfies Record<AuditGlyph, unknown>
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

  return (
    <div className="zr-set-stack">
      <div className="zr-audit-filters">
        <Select label={t("audit.kind")} value={kind} options={KINDS.map((k) => ({ id: k, label: t(`audit.kinds.${k}`) }))} onChange={(k) => { setKind(k as AuditKind); setPage(0) }} size="sm" />
        <SearchField label={t("audit.search")} value={words} onChange={setWords} size="sm" className="zr-audit-search" />
        {/* The range is one unit: when the row wraps, the two days move together, never apart. */}
        <div className="zr-audit-dates">
          <DatePicker size="sm" label={t("dateRange.from")} max={today} value={first} onChange={(day) => { setFirst(day); if (!last) setLast(day); setPage(0) }} />
          <DatePicker size="sm" label={t("dateRange.to")} max={today} min={first || undefined} value={last} onChange={(day) => { setLast(day); if (!first) setFirst(day); setPage(0) }} />
        </div>
        {filtered && <Button variant="ghost" size="sm" onPress={clear}>{t("audit.clearFilters")}</Button>}
      </div>
      {state.kind === "loading" && <Loading />}
      {state.kind === "failed" && <Failed detail={state.message} onRetry={reload} />}
      {state.kind === "ready" && <Entries data={state.data} filtered={filtered} page={page} setPage={setPage} />}
    </div>
  )
}

function Entries({ data, filtered, page, setPage }: { data: { entries: readonly AuditEntry[]; total: number; page: number; pageSize: number }; filtered: boolean; page: number; setPage: (p: number) => void }) {
  // The agents' names for "by Duda": read once for the page.
  const agents = useResource(() => engine.agents.list(), ["agents"])
  const agentName = (id: string) => (agents.state.kind === "ready" ? agents.state.data.find((a) => a.id === id)?.name : undefined)
  if (data.entries.length === 0) return <Note>{filtered ? t("audit.noMatch") : t("audit.empty")}</Note>
  const { pages, first, last } = pager(data.total, data.pageSize, data.page, data.entries.length)
  return (
    <>
      <p className="zr-set-hint">{t("audit.range", { first, last, total: data.total })}</p>
      {groupByDay(data.entries, Date.now()).map((g) => (
        <SettingsGroup key={g.day} title={g.day}>
          {g.entries.map((e) => <AuditRow key={e.id} entry={e} agentName={agentName} />)}
        </SettingsGroup>
      ))}
      {data.total > data.pageSize && (
        <div className="zr-audit-pager">
          <Button variant="secondary" size="sm" isDisabled={page === 0} onPress={() => setPage(page - 1)}>{t("audit.newer")}</Button>
          <span className="zr-set-hint">{t("audit.pageOf", { page: data.page + 1, pages })}</span>
          <Button variant="secondary" size="sm" isDisabled={page + 1 >= pages} onPress={() => setPage(page + 1)}>{t("audit.older")}</Button>
        </div>
      )}
    </>
  )
}

const OUTCOME = { success: Check, denied: X, failure: X } as const

function AuditRow({ entry: e, agentName }: { entry: AuditEntry; agentName: (id: string) => string | undefined }) {
  const [open, setOpen] = useState(false)
  const { glyph, tone } = look(e)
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
    <div className="zr-set-row zr-audit-row">
      <span className={`zr-audit-glyph zr-audit-${tone}`}><Glyph size={16} aria-hidden /></span>
      <div className="zr-set-body">
        <div className="zr-set-name">{sentence(e)}</div>
        <div className="zr-set-hint">{meta}</div>
        <Collapse open={open}>
          <dl className="zr-audit-details" id={id}>
            {e.changes.length === 0 ? (
              <><dt>{t("audit.target")}</dt><dd>{e.target.type} · {e.target.id}</dd></>
            ) : (
              e.changes.map((c) => (
                <div key={c.field}>
                  <dt>{fieldName(c.field)}</dt>
                  <dd>
                    {shown(c.before) !== "—" && <><s>{shown(c.before)}</s> <ArrowRight size={12} aria-hidden /> </>}
                    {shown(c.after)}
                  </dd>
                </div>
              ))
            )}
          </dl>
        </Collapse>
      </div>
      <span className="zr-audit-outcome" data-outcome={e.outcome}><Outcome size={13} strokeWidth={2.4} aria-hidden /> {t(`audit.outcomes.${e.outcome}`)}</span>
      <span className="zr-audit-chev" data-open={open || undefined}>
        <IconButton icon={ChevronRight} label={t("audit.details")} aria-expanded={open} aria-controls={id} onPress={() => setOpen(!open)} />
      </span>
    </div>
  )
}
