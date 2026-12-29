// The first week with no routines: one example that opens the editor filled in. Nothing is created from here.
import { t } from "@zorel/i18n"
import { Button } from "@zorel/ui"
import { useState } from "react"
import { useNavigate } from "react-router"
import { read, write } from "../../platform/local-store"
import { Surface } from "./parts"

const DISMISSED = "zorel.routines.starterDismissed"

/** Monday (cron weekday 1) at 09:00. */
export const STARTER_PATH = "/routines/new?starter=monday&day=1&minutes=540"

export function Starter() {
  const go = useNavigate()
  const [dismissed, setDismissed] = useState(() => read(DISMISSED) === "1")
  if (dismissed) return null
  return (
    <Surface as="aside" aria-labelledby="routine-starter" className="flex flex-none flex-wrap items-center gap-3 p-4">
      <div className="flex min-w-60 flex-1 flex-col gap-1">
        <h2 id="routine-starter" className="m-0 text-body font-semibold">{t("routines.starterTitle")}</h2>
        <p className="m-0 text-small text-fg-secondary">{t("routines.starterBody")}</p>
      </div>
      <Button variant="secondary" onPress={() => go(STARTER_PATH)}>{t("routines.starterUse")}</Button>
      <Button variant="ghost" onPress={() => { write(DISMISSED, "1"); setDismissed(true) }}>{t("routines.starterDismiss")}</Button>
    </Surface>
  )
}
