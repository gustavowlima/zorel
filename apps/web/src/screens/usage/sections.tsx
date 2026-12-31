// The page's blocks (each a titled section): subscriptions (what is left and until when), by agent, by model, by project,
// the most expensive replies. Every bar is the shared ProgressMeter.
import type { ProviderAccount } from "@zorel/client"
import { formatAge, formatCompact, formatDuration, formatPercent, t } from "@zorel/i18n"
import { AgentFace, Button, ListGroup, ProgressMeter, cx } from "@zorel/ui"
import { ChevronRight } from "@zorel/icons"
import type { ReactNode } from "react"
import { LogoTile } from "../../components/logo-tile"
import { m } from "./messages"
import { agentColor, agentLabel, agentPosition, agentRows, type Lookup, type Metric, type TopTurn, modelColor, showMetric, metricValue, type AgentRow } from "./model"
import { time } from "./format"
import { company, type Group, groupBy, modelName, owner, providerLabel, ranked, share, splitModel, subscriptionsInOrder, windowLabel, windowsOf, tokensOf , type UsageRow } from "./rules"

/** A provider's logo beside what it did. */
const Logo = ({ provider }: { provider: string }) => <LogoTile kind="providers" name={providerLabel(company(provider))} ids={[provider]} className="inline-flex size-8 flex-none items-center justify-center rounded-item bg-control text-small font-semibold text-fg" />

// ---------- by agent ----------

/**
 * One card, a row per agent of the range: its face, name, harness, model and replies; its bar against its token budget
 * with the pace's light tone behind ("On pace, closes at 12% of its limit", or in amber "hits the limit on 21 Nov"); an
 * agent without a limit shows its share of the range, in cost or tokens as the page shows. A row filters the page to that agent; pressed again, every agent.
 */
export function ByAgent({ rows, all, metric, now, lookup, chosen, onPick }: { rows: readonly UsageRow[]; all: readonly UsageRow[]; metric: Metric; now: number; lookup: Lookup; chosen: string | null; onPick: (id: string | null) => void }) {
  const list = agentRows(rows, all, metric, now, lookup)
  return (
    <ListGroup title={t("usage.agents")} count={list.length} note={t(list.some((row) => row.limit !== null) ? "usage.agentsHint" : "usage.agentsNoLimitHint")}>
      <div className="zr-usage-list">
        {list.map((row) => <AgentLine key={row.key} row={row} lookup={lookup} chosen={row.pick !== null && row.pick === chosen} onPick={onPick} />)}
      </div>
    </ListGroup>
  )
}

function AgentLine({ row, lookup, chosen, onPick }: { row: AgentRow; lookup: Lookup; chosen: boolean; onPick: (id: string | null) => void }) {
  const face = row.agent ? <AgentFace name={row.agent.name} color={row.agent.color} position={agentPosition(lookup.agents, row.agent.id)} size={32} /> : <span className="zr-usage-nobody" aria-hidden />
  const body = (
    <>
      <span className="zr-usage-agent-head">
        {face}
        <span className="zr-usage-agent-name">
          <span className="zr-usage-strong">{row.label}</span>
          <span className={cx("zr-usage-small", row.warn ? "zr-usage-warn" : "zr-usage-muted")}>{row.sub}</span>
        </span>
        <span className="zr-usage-agent-figure">
          <span className="zr-usage-semibold">{row.figure}</span>
          <span className="zr-usage-small zr-usage-muted">{row.small}</span>
        </span>
      </span>
      {row.meter.kind === "limit" ? <ProgressMeter kind="limit" used={row.meter.used} pace={row.meter.pace} /> : <ProgressMeter kind="share" share={row.meter.share} />}
    </>
  )
  // A removed agent or replies with none have no page to filter to: the row only reads.
  // biome-ignore lint/a11y/useAriaPropsSupportedByRole: keeps the same accessible name as the pickable (button) variant of this row.
  if (row.pick === null) return <div className="zr-usage-agent" aria-label={row.label}>{body}</div>
  const id = row.pick
  return (
    <button type="button" className="zr-usage-agent zr-usage-agent-pick" aria-pressed={chosen} aria-label={row.label} data-chosen={chosen || undefined} onClick={() => onPick(chosen ? null : id)}>
      {body}
    </button>
  )
}

// ---------- subscriptions ----------

/** The percent's tone: dim at nothing, the text while calm, the warning or danger past the meter's marks. */
export function percentTone(used: number, crosses: boolean): "dim" | "text" | "warning" | "danger" {
  if (used <= 0) return "dim"
  if (used >= 0.8) return "danger"
  if (used >= 0.6 || crosses) return "warning"
  return "text"
}

/**
 * Every subscription, signed-out ones too: a row per account with its provider's logo, its name and identity, then each limit
 * window with its bar, how much is left and when it renews (or when it runs out at this pace). A row opens the account's
 * sheet. Manage opens Providers.
 */
export function Subscriptions({ accounts, now, onOpen, onManage }: { accounts: readonly ProviderAccount[]; now: number; onOpen: (id: string) => void; onManage: () => void }) {
  const subs = subscriptionsInOrder(accounts)
  if (subs.length === 0) return null
  return (
    <ListGroup title={t("usage.subscriptions")} count={subs.length} action={<Button variant="ghost" size="sm" onPress={onManage}>{t("usage.manage")}</Button>}>
      <div className="zr-usage-list">{subs.map((a) => <AccountLine key={a.id} account={a} now={now} onOpen={onOpen} />)}</div>
    </ListGroup>
  )
}

/** One account: "Limited until …" when rate-limited, "No reading yet" before its first reading, else a line per window. */
function AccountLine({ account, now, onOpen }: { account: ProviderAccount; now: number; onOpen: (id: string) => void }) {
  const windows = windowsOf(account, now)
  return (
    <button type="button" className="zr-usage-account" aria-label={account.label} onClick={() => onOpen(account.id)}>
      <Logo provider={account.provider} />
      <span className="zr-usage-account-name">
        <span className="zr-usage-medium">{account.label}</span>
        <span className="zr-usage-small zr-usage-muted">{account.identity ?? providerLabel(company(account.provider))}</span>
      </span>
      <span className="zr-usage-windows">
        {account.limitedUntil !== null && <span className="zr-usage-small zr-usage-warn">{t("failover.limitedUntil", { time: time(account.limitedUntil, now) })}</span>}
        {windows.length === 0 && account.limitedUntil === null && <span className="zr-usage-small zr-usage-muted">{t("usage.noReading")}</span>}
        {windows.map((w) => {
          const runsOut = w.pace.runsOutAt
          const left = formatPercent(Math.max(0, 1 - w.pace.used))
          return (
            <span key={w.id} className="zr-usage-window">
              <span className="zr-usage-window-name">{windowLabel(w.id)}</span>
              <ProgressMeter className="zr-usage-window-bar" kind="limit" used={w.pace.used} crosses={runsOut !== null} label={`${windowLabel(w.id)} ${formatPercent(w.pace.used)}`} />
              <span className={cx("zr-usage-left", "zr-usage-percent-" + percentTone(w.pace.used, runsOut !== null))}>{t("usage.left", { share: left })}</span>
              <span className={cx("zr-usage-resets", runsOut !== null ? "zr-usage-warn" : "zr-usage-muted")}>
                {runsOut !== null ? t("usage.runsOut", { time: time(runsOut, now) }) : w.resetsAt !== null ? t("usage.resets", { time: time(w.resetsAt, now) }) : ""}
              </span>
            </span>
          )
        })}
      </span>
      <ChevronRight size={16} aria-hidden className="zr-usage-chevron" />
    </button>
  )
}

// ---------- by model and by project ----------

/** One row per model or project: its share of the range as a bar, then its replies, average time, tokens and cost. Narrow, the share and the page's metric stay. */
function Breakdown({ title, head, groups, metric, narrow, lead, color, sub }: { title: string; head: string; groups: Group[]; metric: Metric; narrow: boolean; lead?: (group: Group) => ReactNode; color?: (group: Group) => string; sub?: (group: Group) => string }) {
  const total = groups.reduce((sum, g) => sum + g.value, 0)
  const cost = (g: Group) => (g.cost === null ? "—" : showMetric("cost", g.cost))
  return (
    <ListGroup title={title} count={groups.length}>
      <div className="zr-usage-list">
        <table className="zr-usage-table">
          <thead>
            <tr>
              <th scope="col" className="zr-usage-col-name">{head}</th>
              <th scope="col" className="zr-usage-col-share">{m("share")}</th>
              {!narrow && <th scope="col" className="zr-usage-num">{t("usage.replies")}</th>}
              {!narrow && <th scope="col" className="zr-usage-num">{t("usage.avgTime")}</th>}
              {(!narrow || metric === "tokens") && <th scope="col" className="zr-usage-num">{t("usage.tokens")}</th>}
              {(!narrow || metric === "cost") && <th scope="col" className="zr-usage-num">{t("usage.metricCost")}</th>}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const part = share(g.value, total)
              const fill = color?.(g)
              return (
                <tr key={g.key || "none"}>
                  <td className="zr-usage-col-name">
                    <span className="flex min-w-0 items-center gap-3">
                      {lead?.(g)}
                      <span className="flex min-w-0 flex-col"><span className="truncate font-medium">{g.label}</span>{sub && <span className="zr-usage-small zr-usage-muted truncate">{sub(g)}</span>}</span>
                    </span>
                  </td>
                  <td className="zr-usage-col-share"><span className="flex items-center gap-3"><ProgressMeter kind="share" share={part} label={`${g.label}: ${formatPercent(part)}`} {...(fill && { color: fill })} /><span className="w-9 flex-none text-right text-fg-muted">{formatPercent(part)}</span></span></td>
                  {!narrow && <td className="zr-usage-num">{formatCompact(g.turns)}</td>}
                  {!narrow && <td className="zr-usage-num">{formatDuration(g.durationMs / Math.max(g.turns, 1))}</td>}
                  {(!narrow || metric === "tokens") && <td className={cx("zr-usage-num", metric === "tokens" && "font-medium")}>{showMetric("tokens", g.tokens)}</td>}
                  {(!narrow || metric === "cost") && <td className={cx("zr-usage-num", metric === "cost" && "font-medium")}>{cost(g)}</td>}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </ListGroup>
  )
}

/** By model, each in the colour it has in the day chart, under its provider's logo. */
export function ByModel({ rows, metric, lookup, narrow }: { rows: readonly UsageRow[]; metric: Metric; lookup: Lookup; narrow: boolean }) {
  const groups = ranked(groupBy(rows, (r) => [r.model, modelName(r.model, lookup.models)], (r) => metricValue(metric, r)))
  return <Breakdown title={t("usage.models")} head={m("model")} groups={groups} metric={metric} narrow={narrow} lead={(g) => <Logo provider={splitModel(g.key)[0]} />} color={(g) => modelColor(lookup, g.key)} sub={(g) => providerLabel(splitModel(g.key)[0])} />
}

/** By project ("No project" for the loose chats, "Removed" once a project is gone). */
export function ByProject({ rows, metric, lookup, narrow }: { rows: readonly UsageRow[]; metric: Metric; lookup: Lookup; narrow: boolean }) {
  const groups = ranked(
    groupBy(rows, (r) => [r.projectId ?? "", owner(r.projectId, lookup.projects.find((p) => p.id === r.projectId)?.name, t("usage.looseChats"), t("usage.removed"))], (r) => metricValue(metric, r))
  )
  return <Breakdown title={t("usage.projects")} head={m("project")} groups={groups} metric={metric} narrow={narrow} />
}

// ---------- the most expensive replies ----------

/** The most expensive replies in the range (the engine's top ten), as a table: the reply (its chat), the agent, the model, its tokens, its cost and when; narrow, the agent, model and tokens columns go. A row opens its chat. */
export function TopTurns({ turns, now, narrow, lookup, onOpen }: { turns: readonly TopTurn[]; now: number; narrow: boolean; lookup: Lookup; onOpen: (chatId: string) => void }) {
  return (
    <ListGroup title={t("usage.topTurns")} note={t("usage.topTurnsHint")}>
      {turns.length === 0 ? (
        <p className="zr-usage-muted m-0 px-5 py-4 phone:px-4">{t("usage.noTopTurns")}</p>
      ) : (
        <div className="zr-usage-list">
        <table className="zr-usage-table">
          <thead>
            <tr>
              <th scope="col" className="zr-usage-col-reply">{t("usage.colReply")}</th>
              {!narrow && <th scope="col">{t("usage.byAgent")}</th>}
              {!narrow && <th scope="col">{t("usage.byModel")}</th>}
              {!narrow && <th scope="col" className="zr-usage-num">{t("usage.tokens")}</th>}
              <th scope="col" className="zr-usage-num">{t("usage.metricCost")}</th>
              <th scope="col" className="zr-usage-num">{t("usage.colWhen")}</th>
            </tr>
          </thead>
          <tbody>
            {turns.map((turn) => {
              const agent = agentLabel(lookup.agents, turn.agentId)
              const model = modelName(turn.model, lookup.models)
              const age = formatAge(turn.at, now)
              const size = showMetric("tokens", tokensOf(turn))
              return (
                <tr key={turn.turnId} className="zr-usage-turn" onClick={() => onOpen(turn.chatId)}>
                  <td className="zr-usage-col-reply">
                    {/* Its accessible name: agent, model, age and its size in tokens. */}
                    <button type="button" className="zr-usage-turn-link" aria-label={`${turn.chatTitle} · ${agent} · ${model} · ${age} · ${size}`} onClick={(e) => { e.stopPropagation(); onOpen(turn.chatId) }}>{turn.chatTitle}</button>
                  </td>
                  {!narrow && <td><span className="zr-usage-agent-cell"><span className="zr-usage-dot" style={{ background: agentColor(lookup.agents, turn.agentId) }} aria-hidden />{agent}</span></td>}
                  {!narrow && <td>{model}</td>}
                  {!narrow && <td className="zr-usage-num">{size}</td>}
                  <td className="zr-usage-num zr-usage-medium">{showMetric("cost", turn.cost)}</td>
                  <td className="zr-usage-num zr-usage-muted">{age}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        </div>
      )}
    </ListGroup>
  )
}

