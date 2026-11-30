// How each kind of step looks and reads (apps/desktop routines/flow/kinds.rs), shared by the editor and a run's trace.
// Each kind reads at a glance by its colour: the trigger keeps the blue (where it starts), an "Ask me" the warning (the
// one step that waits for you), the end stays quiet; the steps between take the chart series.
import { t } from "@zorel/i18n"
import { CircleStop, Funnel, MessageSquare, ShieldCheck, Split, Wrench, Zap, type LucideIcon } from "lucide-react"
import { weekdayAbbr } from "../dates"
import { tk } from "../i18n"
import type { Kind, Node } from "./model"
import { text } from "./model"
import { weekly } from "../week"

const LOOK: Record<Kind, { icon: LucideIcon; color: string }> = {
  trigger: { icon: Zap, color: "var(--color-accent)" },
  tool: { icon: Wrench, color: "var(--color-series-3)" },
  agent: { icon: MessageSquare, color: "var(--color-series-7)" }, // a model call is a speech bubble, never an AI glyph
  check: { icon: Funnel, color: "var(--color-series-5)" },
  condition: { icon: Split, color: "var(--color-series-2)" },
  approval: { icon: ShieldCheck, color: "var(--color-warning)" },
  end: { icon: CircleStop, color: "var(--color-text-dim)" }
}

export const kindIcon = (kind: Kind): LucideIcon => LOOK[kind].icon

/** The kind's tile: its icon on a soft wash of its colour. */
export function KindTile({ kind, size = 36 }: { kind: Kind; size?: number }) {
  const { icon: Icon, color } = LOOK[kind]
  return (
    <span className="rt-tile" style={{ width: size, height: size, ["--tile" as string]: color }} aria-hidden>
      <Icon size={Math.round(size * 0.5)} strokeWidth={1.7} />
    </span>
  )
}

/** What starts a routine, in the trigger's menu's order. */
export const ON = ["manual", "schedule", "once", "monthly", "dayStart", "watch", "message", "webhook"] as const

const firstLine = (s: string) => Array.from(s.trim().split("\n")[0] ?? "").slice(0, 80).join("")

/** A step's name: its own label, else what it does. */
export function title(n: Node): string {
  if (n.label?.trim()) return n.label
  if (n.kind === "trigger") return tk(`flows.trigger.${text(n, "on")}`)
  if (n.kind === "tool" && text(n, "tool")) return text(n, "tool")
  return tk(`flows.kind.${n.kind}`)
}

/** "Mon–Fri · 09:00", "Every day · 18:30", "Mon, Wed · 08:00". */
function scheduleWords(cron: string): string | undefined {
  const w = weekly(cron)
  if (!w) return undefined
  const key = w.days.join(",")
  const which =
    key === "0,1,2,3,4,5,6" ? t("newRoutine.everyDay") : key === "1,2,3,4,5" ? t("newRoutine.weekdays") : [...w.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map(weekdayAbbr).join(", ")
  return `${which} · ${String(w.h).padStart(2, "0")}:${String(w.m).padStart(2, "0")}`
}

/** One line about a step (what's still missing reads as the invitation to fill it). */
export function detail(n: Node, servers: ReadonlyArray<{ id: string; name: string }>): string {
  const server = (id: string) => servers.find((s) => s.id === id)?.name ?? t("flows.noConnector")
  const or = (value: string, emptyKey: string) => (value === "" ? tk(emptyKey) : value)
  switch (n.kind) {
    case "trigger": {
      const on = text(n, "on")
      if (on === "schedule") return scheduleWords(text(n, "cron")) ?? text(n, "cron")
      if (on === "once") return or(`${text(n, "date")} ${text(n, "time")}`.trim(), "flows.missing.date")
      if (on === "monthly") return typeof n.config.day === "number" ? t("flows.monthlyAt", { day: n.config.day, time: text(n, "time") }) : t("flows.missing.day")
      if (on === "watch" || on === "message") {
        const every = typeof n.config.every === "number" ? n.config.every : 5
        return `${server(text(n, "serverId"))} · ${or(text(n, "tool"), "flows.pickTool")} · ${t("flows.every", { count: every })}`
      }
      return tk(`flows.triggerHint.${on}`)
    }
    case "tool":
      return text(n, "tool") === "" ? t("flows.pickTool") : server(text(n, "serverId"))
    case "agent":
      return or(firstLine(text(n, "prompt")), "flows.empty.agent")
    case "check":
      return or(firstLine(text(n, "onlyWhen")), "flows.empty.check")
    case "condition":
      return text(n, "rule") === "ask" ? or(firstLine(text(n, "arg")), "flows.empty.condition") : tk(`flows.rule.${text(n, "rule")}`)
    case "approval":
      return or(firstLine(text(n, "summary")), "flows.empty.approval")
    case "end":
      return t("flows.endHint")
  }
}

const MISSING: Record<string, string> = {
  serverId: "flows.missing.tool",
  tool: "flows.missing.tool",
  prompt: "flows.missing.prompt",
  cron: "flows.missing.cron",
  onlyWhen: "flows.missing.onlyWhen",
  input: "flows.missing.input",
  arg: "flows.missing.arg",
  summary: "flows.missing.summary",
  date: "flows.missing.date",
  day: "flows.missing.day",
  time: "flows.missing.time"
}

/** What a required field left empty means, in words (the model names the field). */
export const missing = (field: string): string | undefined => (MISSING[field] ? tk(MISSING[field]) : undefined)
