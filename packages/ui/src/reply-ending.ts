// How a reply ended, from its error: stopped, cancelled, restarted, a limit (warning), or a failure (danger). Text only, so the
// computer and the phone say it the same way. The budget's message names the agent's period; when the agent is not known
// (`period` undefined) it names none.
import type { Agent } from "@zorel/contracts"
import { type MessageKey, t } from "@zorel/i18n"

type BudgetPeriod = Agent["budgetPeriod"]
export const PERIOD_WORD: Record<BudgetPeriod, MessageKey> = { day: "periodWord.day", week: "periodWord.week", month: "periodWord.month" }

export function ending(error: string | null | undefined, period: BudgetPeriod | undefined): { tone: "warning" | "danger"; text: string; signedOut?: boolean } | undefined {
  if (!error) return undefined
  const codes: Record<string, () => string> = {
    cancelled: () => t("chat.cancelled"),
    server_restarted: () => t("chat.serverRestarted"),
    reply_limit: () => t("chat.replyLimit"),
    budget_limit: () => (period ? t("chat.budgetLimit", { period: t(PERIOD_WORD[period]) }) : t("chat.budgetLimitNoPeriod"))
  }
  const known = codes[error]
  if (known) return { tone: "warning", text: known() }
  if (error === "interrupted" || error.startsWith("interrompido")) return { tone: "warning", text: t("chat.interrupted") }
  // The program's own words for "no one is signed in" name a command that only exists in it.
  const signedOut = /^Not logged in\b/.test(error) ? "Claude" : /^Sign in to Zorel's (\w+)/.exec(error)?.[1]
  if (signedOut) return { tone: "danger", text: t("chat.signedOut", { program: signedOut }), signedOut: true }
  // The provider's own program (claude, codex…) is missing where Zorel runs.
  const program = /^(\S+) (?:isn't|is not) installed or (?:isn't |is not |not )on the PATH/.exec(error)?.[1]
  return { tone: "danger", text: program ? t("chat.programMissing", { program }) : error }
}
