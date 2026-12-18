// What the Usage page and an agent's Usage tab both load and measure: the rows, the most expensive replies, the accounts and the
// lists their names come from; the page's narrow flag; the label of a range.
import type { Agent, ModelInfo, Project, ProviderAccount, UsageSample } from "@zorel/client"
import { t } from "@zorel/i18n"
import { useEffect, useState } from "react"
import { engine } from "../../engine"
import type { TopTurn } from "./model"
import { startOf, type Range, type UsageRow } from "./rules"

/** Below this content width the hero stacks and the tables drop their secondary columns (the GPUI client's PAGE_W). */
export const NARROW_W = 760

export interface UsageData {
  rows: UsageRow[]
  top: TopTurn[]
  history: UsageSample[]
  accounts: ProviderAccount[]
  agents: Agent[]
  models: ModelInfo[]
  projects: Project[]
}

/** A list the page can do without: a failure is logged and the list reads as empty (the days are what the page is for). */
const optional = <T,>(name: string, load: Promise<readonly T[]>): Promise<readonly T[]> =>
  load.catch((error: unknown) => {
    console.error(`usage: ${name}`, error)
    return []
  })

export async function loadUsage(range: Range): Promise<UsageData> {
  const since = startOf(range, Date.now())
  const [rows, top, history, accounts, agents, models, projects] = await Promise.all([
    engine.usage.days(),
    optional("top", engine.usage.top(since)),
    optional("history", engine.usage.history()),
    optional("accounts", engine.usage.accounts()),
    optional("agents", engine.usage.agents()),
    optional("models", engine.usage.models()),
    optional("projects", engine.usage.projects())
  ])
  return { rows: [...rows], top: [...top], history: [...history], accounts: [...accounts], agents: [...agents], models: [...models], projects: [...projects] }
}

/** Whether the page's own column is narrower than NARROW_W (unmeasured, as in a test, it reads as wide). */
export function useNarrow(ref: React.RefObject<HTMLElement | null>): boolean {
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const node = ref.current
    if (!node || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0
      if (width > 0) setNarrow(width < NARROW_W)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [ref])
  return narrow
}

export const rangeLabel = (range: Range): string => (range === "month" ? t("usage.thisMonth") : t("usage.rangeDays", { count: Number(range) }))
