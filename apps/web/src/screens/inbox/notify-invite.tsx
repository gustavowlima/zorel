// A browser lets a page ask for notices only from a press: the inbox, where what waits for the person is, offers it until they
// answer. The app doesn't need it (its shell asks the system by itself), and has no permission left to ask here.
import { t } from "@zorel/i18n"
import { Bell } from "@zorel/icons"
import { Banner } from "@zorel/ui"
import { useState } from "react"
import { read, write } from "../../platform/local-store"
import { defineMessages } from "../../state/messages"
import { shell } from "../settings/shell"

const m = defineMessages({
  en: { title: "Know when you are needed", ask: "Get a notice on this device when an agent needs you, even with Zorel closed." },
  "pt-BR": { title: "Saiba quando precisam de você", ask: "Receba um aviso neste aparelho quando um agente precisar de você, mesmo com o Zorel fechado." }
})

const KEY = "zorel.notifyInviteHidden"
const canAsk = () => typeof Notification !== "undefined" && Notification.permission === "default" && read(KEY) !== "1"

export function NotifyInvite() {
  const [asking, setAsking] = useState(canAsk)
  if (!asking) return null
  const allow = () => shell.setNotifyPrefs({ enabled: true, sound: false }).catch((error) => console.error("notification:", error)).then(() => setAsking(canAsk()))
  const dismiss = () => {
    write(KEY, "1")
    setAsking(false)
  }
  return <Banner card className="not-phone:my-3" icon={Bell} title={m("title")} action={t("firstRun.permAllow")} onAction={() => void allow()} dismissLabel={t("suggest.skip")} onDismiss={dismiss}>{m("ask")}</Banner>
}
