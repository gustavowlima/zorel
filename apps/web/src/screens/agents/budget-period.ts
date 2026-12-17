// The words a token budget's period goes by in the screens (a leaf file: the chat and usage models read it without pulling in the agents' rules).
import type { BudgetPeriod } from "@zorel/client"
import type { MessageKey } from "@zorel/i18n"

export const PERIOD_LABEL: Record<BudgetPeriod, MessageKey> = { day: "period.day", week: "period.week", month: "period.month" }
export const PERIOD_WORD: Record<BudgetPeriod, MessageKey> = { day: "periodWord.day", week: "periodWord.week", month: "periodWord.month" }
