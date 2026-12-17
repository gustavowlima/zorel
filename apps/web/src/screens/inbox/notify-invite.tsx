// A browser lets a page ask for notices only from a press: the inbox, where what waits for the person is, offers it until they
// answer. The app doesn't need it (its shell asks the system by itself), and has no permission left to ask here.
import { t } from "@zorel/i18n"
import { Bell } from "@zorel/icons"
import { Banner } from "@zorel/ui"
import { useState } from "react"
import { read, write } from "../../platform/local-store"
import { defineMessages } from "../../state/messages"

const m = defineMessages({
  en: { title: "Know when you are needed", ask: "Get a notice on this computer when an agent needs you." },
  "pt-BR": { title: "Saiba quando precisam de você", ask: "Receba um aviso neste computador quando um agente precisar de você." }
})

const KEY = "zorel.notifyInviteHidden"
const canAsk = () => typeof Notification !== "undefined" && Notification.permission === "default" && read(KEY) !== "1"

export function NotifyInvite() {
  const [asking, setAsking] = useState(canAsk)
  if (!asking) return null
  const allow = () => Notification.requestPermission().then(() => setAsking(canAsk())).catch((error) => console.error("notification:", error))
  const dismiss = () => {
    write(KEY, "1")
    setAsking(false)
  }
  return <Banner card icon={Bell} title={m("title")} action={t("firstRun.permAllow")} onAction={() => void allow()} dismissLabel={t("suggest.skip")} onDismiss={dismiss}>{m("ask")}</Banner>
}
