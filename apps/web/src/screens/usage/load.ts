// What the Usage page and an agent's Usage tab both load and measure: the rows, the most expensive replies, the accounts and the
// lists their names come from; the page's narrow flag; the label of a range.
import type { Agent, ModelInfo, Project, ProviderAccount, UsageSample } from "@zorel/client"
import { t } from "@zorel/i18n"
import { usePhone } from "@zorel/ui"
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
  /** Whether an AI can answer now (a signed-in account, a key or a local model). null: a list failed, so it isn't known. */
  connected: boolean | null
}

/** A list the page can do without: a failure is logged and the list reads as empty (the days are what the page is for). */
const optional = <T,>(name: string, load: Promise<readonly T[]>): Promise<readonly T[]> =>
  load.catch((error: unknown) => {
    console.error(`usage: ${name}`, error)
    return []
  })

/** Like `optional`, but a failure stays apart from an empty list. */
const known = <T,>(name: string, load: Promise<readonly T[]>): Promise<readonly T[] | null> =>
  load.catch((error: unknown) => {
    console.error(`usage: ${name}`, error)
    return null
  })

export async function loadUsage(range: Range): Promise<UsageData> {
  const since = startOf(range, Date.now())
  const [rows, top, history, accounts, agents, models, projects] = await Promise.all([
    engine.usage.days(),
    optional("top", engine.usage.top(since)),
    optional("history", engine.usage.history()),
    known("accounts", engine.usage.accounts()),
    optional("agents", engine.usage.agents()),
    known("models", engine.usage.models()),
    optional("projects", engine.usage.projects())
  ])
  // Any signed-in account (at its limit too, of any provider) or any model that can answer (a key, a local one).
  const connected = accounts && models ? accounts.some((a) => a.loggedIn) || models.some((m) => m.available) : null
  return { rows: [...rows], top: [...top], history: [...history], accounts: [...(accounts ?? [])], agents: [...agents], models: [...(models ?? [])], projects: [...projects], connected }
}

/** Whether the page's own column is narrower than NARROW_W: a phone always, so nothing jumps after the first frame (unmeasured, as in a test, it reads as wide). */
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
  return usePhone() || narrow
}

export const rangeLabel = (range: Range): string => (range === "month" ? t("usage.thisMonth") : t("usage.rangeDays", { count: Number(range) }))
