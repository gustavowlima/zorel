// The conversations agents answer, in the column beside the rail (on a phone, a page): the number, a search, what waits, the rows.
import type { WhatsAppNumber } from "@zorel/client"
import { formatAge, t } from "@zorel/i18n"
import { ChevronDown, Lock, Plus, Search } from "@zorel/icons"
import { Button, EmptyState, IconButton, Menu, SearchField, Segmented, cx } from "@zorel/ui"
import { useState } from "react"
import { useNavigate } from "react-router"
import { paths } from "../../shell/navigation"
import { useShell } from "../../shell/store"
import { ChannelMark, ContactFace, Face, Ticks } from "./bubble"
import { m } from "./messages"
import { channelOf, type Filter, lineOf, nameOf, phoneText, shownOf, type Talk } from "./rules"

const ALL = "all"

interface ListProps {
  numbers: readonly WhatsAppNumber[]
  /** The connection shown; null: all of them. */
  number: WhatsAppNumber | null
  onNumber: (id: string | null) => void
  talks: readonly Talk[]
  open: string | undefined
  onBring: () => void
  /** On a phone the bar has the title and the button. */
  head: boolean
}

export function DeskList({ numbers, number, onNumber, talks, open, onBring, head }: ListProps) {
  const { agents, approvals } = useShell()
  const navigate = useNavigate()
  const [filter, setFilter] = useState<Filter>("all")
  const [query, setQuery] = useState("")
  const { rows, given, waiting, unread, waits } = shownOf(talks, new Set(approvals.map((a) => a.chatId)), filter, query)
  const several = numbers.length > 1
  const shown = number ? channelOf(number) : several ? m("everyConnection") : channelOf(numbers[0]!)
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {head && (
        <div className="flex min-h-8.5 items-center justify-between pl-2.5">
          <h2 className="m-0 text-body leading-body font-semibold">{t("nav.desk")}</h2>
          <IconButton icon={Plus} label={m("bring")} onPress={onBring} />
        </div>
      )}
      <Menu
        trigger={<Button variant="ghost" size="sm" className="self-start" aria-label={`${m("connection")}: ${shown}`}>{(number || !several) && <ChannelMark size={16} />}<span className="max-w-44 truncate">{shown}</span><ChevronDown size={14} aria-hidden /></Button>}
        items={[...(several ? [{ id: ALL, label: m("everyConnection"), checked: number === null }] : []), ...numbers.map((n) => ({ id: n.id, label: channelOf(n), hint: n.phone ? phoneText(n.phone) : undefined, checked: !several || n.id === number?.id })), { type: "separator" as const }, { id: "manage", label: m("manage") }]}
        onAction={(id) => (id === "manage" ? navigate(paths.channels) : onNumber(id === ALL ? null : id))}
      />
      {given > 0 && (
        <>
          <SearchField size="sm" fill label={m("search")} placeholder={t("common.search")} value={query} onChange={setQuery} />
          <Segmented
            label={m("filter")}
            className="*:flex-1 *:justify-center *:px-2"
            value={filter}
            onChange={(id) => setFilter(id as Filter)}
            options={[{ id: "all", label: m("all") }, { id: "waiting", label: m("waiting"), ...(waiting > 0 && { count: waiting }) }, { id: "unread", label: m("unread"), ...(unread > 0 && { count: unread }) }]}
          />
        </>
      )}
      <nav aria-label={t("nav.desk")} className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {given === 0 && <EmptyState scene="chat" compact className="my-auto" title={m("noneTitle")} hint={m("noneHint")} action={<Button size="sm" variant="primary" onPress={onBring}>{m("bring")}</Button>} />}
        {given > 0 && rows.length === 0 && <p className="m-0 flex items-center gap-2 px-2.5 py-2 text-small text-fg-muted"><Search size={14} aria-hidden />{m("noMatch")}</p>}
        {rows.map(({ conversation: c, number: n }) => (
          <Row key={c.id} conversation={c} by={several && number === null ? n.name : undefined} active={c.id === open} waits={waits(c)} face={<Face agents={agents} id={c.agentId} size={18} />} onPress={() => navigate(paths.desk(c.id))} />
        ))}
      </nav>
      {given > 0 && (
        <button type="button" onClick={onBring} className="flex cursor-default items-center gap-2.5 rounded-row border-0 bg-transparent px-2.5 py-2 text-left hover:bg-hover">
          <Lock size={16} aria-hidden className="flex-none text-fg-dim" />
          <span className="flex min-w-0 flex-col">
            <span className="text-body-sm leading-small text-fg">{m("bring")}</span>
            <span className="text-small leading-small text-fg-muted">{m("bringHint")}</span>
          </span>
        </button>
      )}
    </div>
  )
}

/** `by`: the connection, when the list mixes several. */
function Row({ conversation: c, by, active, waits, face, onPress }: Pick<Talk, "conversation"> & { by: string | undefined; active: boolean; waits: boolean; face: React.ReactNode; onPress: () => void }) {
  const name = nameOf(c)
  const last = c.last
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      onClick={onPress}
      className={cx("flex w-full flex-none cursor-default items-center gap-2.5 rounded-row border-0 bg-transparent px-2.5 py-2 text-left transition-colors duration-(--dur-fast) hover:bg-hover motion-reduce:transition-none phone:py-3", active && "bg-select hover:bg-select")}
    >
      <ContactFace conversation={c} size={36} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline gap-2">
          <span className={cx("min-w-0 flex-1 truncate text-body-sm leading-small text-fg", c.unread > 0 ? "font-semibold" : "font-medium")}>{name}</span>
          {c.lastAt !== null && <span className="flex-none text-label leading-label text-fg-dim tabular-nums">{formatAge(c.lastAt)}</span>}
        </span>
        <span className="flex items-center gap-1.5 text-small leading-small text-fg-muted">
          {last && <Ticks state={last.state} />}
          <span className="min-w-0 flex-1 truncate">{last && (last.from === "contact" || last.from === "agent" ? lineOf(last) : `${m("you")}: ${lineOf(last)}`)}</span>
          {waits && <span className="flex-none rounded-tag bg-warning-soft px-1.5 text-label leading-label text-warning">{m("waiting")}</span>}
          {c.unread > 0 && !waits && <span className="min-w-4.5 flex-none rounded-full bg-primary px-1 text-center text-label leading-4.5 font-semibold text-on-primary tabular-nums">{c.unread}</span>}
          {face}
        </span>
        {by && <span className="truncate text-label leading-label text-fg-dim">{by}</span>}
      </span>
    </button>
  )
}
