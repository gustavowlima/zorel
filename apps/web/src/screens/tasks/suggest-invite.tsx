// Suggestions are off until the person answers: Today asks once, quietly, under the tasks. Either answer ends the asking
// (Settings › Suggestions changes it later).
import { t } from "@zorel/i18n"
import { Close } from "@zorel/icons"
import { Button, IconButton } from "@zorel/ui"
import { useEffect, useState } from "react"
import { engine } from "../../engine"

export function SuggestInvite() {
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    engine.settings.suggestions().then((s) => setAsking(s.enabled === null)).catch((error) => console.error("suggestions setting:", error))
  }, [])
  const answer = (enabled: boolean) => {
    setAsking(false)
    engine.settings.setSuggestions(enabled).catch((error) => {
      console.error("suggestions setting:", error)
      setAsking(true)
    })
  }
  if (!asking) return null
  return (
    <section className="flex flex-none items-center gap-3 border-t border-border pt-3" aria-label={t("suggest.title")}>
      <p className="m-0 min-w-0 flex-1 text-small text-pretty text-fg-muted">
        <span className="text-fg-secondary">{t("suggest.title")}.</span> {t("suggest.lede")}
      </p>
      <Button variant="link" size="sm" onPress={() => answer(true)}>
        {t("suggest.enable")}
      </Button>
      <IconButton icon={Close} label={t("suggest.skip")} className="text-fg-muted" onPress={() => answer(false)} />
    </section>
  )
}
