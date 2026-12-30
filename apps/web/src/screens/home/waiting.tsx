// What waits on the person: one card, a row per request with its one button. The first leads (amber edge, the view's blue button).
import { formatAge, t } from "@zorel/i18n"
import { AgentFace, buttonStyles, cx } from "@zorel/ui"
import { ChevronRight, ShieldAlert } from "@zorel/icons"
import { useNavigate } from "react-router"
import { paths } from "../../shell/navigation"
import { agentName } from "../../shell/labels"
import { approvalTitle, workChat, type ReviewItem } from "../../shell/rules"
import { useShell } from "../../shell/store"
import type { Routine } from "../../shell/types"
import { m } from "./messages"
import { Section, TitleLink } from "./section"

/** How many requests show here; the rest are in the inbox. */
const NEEDS_MAX = 4

const ROW = "group relative flex min-h-18 w-full cursor-default items-center gap-3.5 border-0 bg-transparent px-5 py-3.5 text-left text-inherit [font:inherit] transition-colors duration-(--dur-fast) hover:bg-hover active:bg-select motion-reduce:transition-none phone:grid phone:grid-cols-[32px_minmax(0,1fr)_16px] phone:gap-y-2.5 phone:px-0 phone:py-3"
const LEAD = "bg-raised before:absolute before:top-4.5 before:bottom-4.5 before:left-0 before:w-0.5 before:rounded-r-full before:bg-warning phone:-mx-3 phone:w-[calc(100%+var(--spacing)*6)] phone:rounded-card phone:px-3"
/** A card of rows with a hairline between them; on a phone the rows sit on the page. */
export const CARD = "flex flex-col overflow-hidden rounded-card border border-border bg-surface *:relative *:not-first:after:absolute *:not-first:after:inset-x-5 *:not-first:after:top-0 *:not-first:after:h-px *:not-first:after:bg-border phone:overflow-visible phone:border-0 phone:bg-transparent phone:*:after:hidden"

export function Waiting({ items, routines, lead }: { items: readonly ReviewItem[]; routines: readonly Routine[]; /** Whether the first row may carry the view's one blue button. */ lead: boolean }) {
  const { agents } = useShell()
  const navigate = useNavigate()
  return (
    <Section title={t("home.needsYou")} count={items.length} aside={<TitleLink onPress={() => navigate(paths.inbox)}>{m("seeInbox")}</TitleLink>}>
      <div className={CARD}>
        {items.slice(0, NEEDS_MAX).map((item, i) => {
          const agentId = item.kind === "card" ? item.approval.agentId : item.kind === "yours" ? item.task.agentId : undefined
          const index = agents.findIndex((g) => g.id === agentId)
          const name = agentId === undefined ? undefined : agentName(agents, agentId)
          const view =
            item.kind === "check"
              ? {
                  title: routines.find((r) => r.id === item.step.routineId)?.name ?? t("flows.run.title"),
                  kind: t("flows.uncertain.title"),
                  action: t("flows.uncertain.open"),
                  to: `/routines/${item.step.routineId}/runs/${item.step.runId}`
                }
              : item.kind === "yours"
                ? { title: item.task.title, kind: m("forReview"), action: t("home.reviewAction"), to: paths.chat(workChat(item.task)) }
                : {
                    title: approvalTitle(item.approval, name!),
                    kind: m(item.approval.kind === "question" ? "question" : "request"),
                    action: item.approval.kind === "question" ? t("home.answerAction") : m("seeRequest"),
                    to: `${paths.inbox}?approval=${encodeURIComponent(item.key)}`
                  }
          const first = i === 0
          return (
            <button key={item.key} type="button" className={cx(ROW, first && LEAD)} onClick={() => navigate(view.to)}>
              {name === undefined ? <ShieldAlert size={20} aria-hidden className="mx-1.5 shrink-0 text-warning" /> : <AgentFace name={name} color={agents[index]?.color} position={Math.max(index, 0)} size={32} />}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium phone:line-clamp-2 phone:whitespace-normal">{view.title}</span>
                <span className="truncate text-small text-fg-muted">{[name, view.kind, formatAge(item.at)].filter(Boolean).join(" · ")}</span>
              </span>
              <span data-variant={first && lead ? "primary" : "secondary"} className={cx(buttonStyles({ variant: first && lead ? "primary" : "secondary" }), "min-w-24 shrink-0", first ? "phone:col-start-2 phone:h-11 phone:justify-self-start" : "phone:sr-only", first && lead && "group-hover:bg-primary-hover")}>
                {view.action}
              </span>
              {!first && <ChevronRight size={16} aria-hidden className="hidden shrink-0 text-fg-muted phone:block" />}
            </button>
          )
        })}
      </div>
    </Section>
  )
}
