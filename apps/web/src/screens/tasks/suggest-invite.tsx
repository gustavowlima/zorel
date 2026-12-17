// Suggestions are off until the person answers: Today asks once, where their result would show. Either answer ends the asking
// (Settings › Suggestions changes it later).
import { t } from "@zorel/i18n"
import { Sun } from "@zorel/icons"
import { Banner } from "@zorel/ui"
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
  return <Banner card icon={Sun} title={t("suggest.title")} action={t("suggest.enable")} onAction={() => answer(true)} dismissLabel={t("suggest.skip")} onDismiss={() => answer(false)}>{t("suggest.lede")}</Banner>
}
