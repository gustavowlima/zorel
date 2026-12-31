// What the Usage icon of the rail shows under the pointer: each signed-in account and what is left of its limits. The press still
// opens Usage, which has the rest.
import { t } from "@zorel/i18n"
import { defineMessages } from "../state/messages"
import { Detail, plansAt, useUsageRows } from "./usage-row"

const m = defineMessages({ en: { none: "No account connected" }, "pt-BR": { none: "Nenhuma conta conectada" } })

export function UsagePreview() {
  const { rows, ready } = useUsageRows()
  const now = Date.now()
  return (
    <div className="flex flex-col gap-1 p-2.5">
      <span className="p-1.5 pb-0.5 font-semibold text-fg">{t("nav.usage")}</span>
      {rows.map(({ account, windows }) => <Detail key={account.id} account={account} plans={plansAt(windows, now)} />)}
      {rows.length === 0 && <span className="px-1.5 pb-1.5 text-small text-fg-muted">{ready ? m("none") : t("common.loading")}</span>}
    </div>
  )
}
