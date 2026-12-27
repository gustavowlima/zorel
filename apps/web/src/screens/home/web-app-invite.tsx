// On a phone or tablet: first the offer to install Zorel from the browser, then, open from its icon, the offer of notices.
import { t } from "@zorel/i18n"
import { Smartphone } from "@zorel/icons"
import { Banner } from "@zorel/ui"
import { useState, useSyncExternalStore } from "react"
import { platform } from "../../platform"
import { read, write } from "../../platform/local-store"
import { install, installWay, isInstalled, onInstallOffer } from "../../platform/web-app"
import { defineMessages } from "../../state/messages"
import { NotifyInvite } from "../inbox/notify-invite"

const m = defineMessages({
  en: {
    title: "Use Zorel as an app",
    why: "It opens from its own icon, full screen, and can tell you when an agent needs you.",
    share: "Tap Share (it may be under •••), then Add to Home Screen. You get full screen and notices from your agents.",
    install: "Install"
  },
  "pt-BR": {
    title: "Use o Zorel como app",
    why: "Ele abre pelo próprio ícone, em tela cheia, e pode avisar quando um agente precisar de você.",
    share: "Toque em Compartilhar (pode estar em •••) e em Adicionar à Tela de Início. Você ganha tela cheia e avisos dos agentes.",
    install: "Instalar"
  }
})

const KEY = "zorel.installInviteHidden"

export function WebAppInvite() {
  const way = useSyncExternalStore(onInstallOffer, installWay)
  const [hidden, setHidden] = useState(() => read(KEY) === "1")
  if (platform.kind !== "web") return null
  if (isInstalled()) return <NotifyInvite />
  if (!way || hidden) return null
  const dismiss = () => {
    write(KEY, "1")
    setHidden(true)
  }
  return (
    <Banner card icon={Smartphone} title={m("title")} {...(way === "ask" && { action: m("install"), onAction: () => void install() })} dismissLabel={t("suggest.skip")} onDismiss={dismiss}>
      {m(way === "ask" ? "why" : "share")}
    </Banner>
  )
}
