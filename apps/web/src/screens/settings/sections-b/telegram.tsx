// Telegram among the connectors: talk to Zorel through your own bot. The key goes to the system keychain (the engine keeps it); pairing is
// a one-time code sent to the bot as /pair CODE; only paired accounts get through; the teammate picked here answers there (unset: the one
// used last).
import { t } from "@zorel/i18n"
import { Button, Note, Select, SettingRow, SettingsGroup, cx } from "@zorel/ui"
import { type ReactNode, useState } from "react"
import { agentOptions } from "../../../components/agent-options"
import { engine } from "../../../engine"
import { useResource } from "../../../state/resource"
import { isTeammate } from "../../agents/rules"
import { MONO } from "../parts"
import { TokenDialog } from "./connector-dialogs"
import { TELEGRAM } from "./rules/connectors"
import { BADGE, useConfirm } from "./ui"

/** A connector Zorel runs itself: whether it can be offered here, whether it is on, its way in, and what it draws. */
export interface OwnConnector {
  /** Undefined until the server says. */
  offered: boolean | undefined
  connected: boolean
  connect: () => void
  /** Its group on the page, once connected. */
  group: ReactNode
  overlays: ReactNode
}

export function useTelegram(): OwnConnector {
  const { state, reload } = useResource(engine.settingsB.telegram)
  const agents = useResource(engine.agents.list, ["agents"])
  const [adding, setAdding] = useState(false)
  const [failed, setFailed] = useState(false)
  const [ask, confirm] = useConfirm()

  /** A Telegram change; the engine answers with the status now, and the list is read again either way. */
  const change = (run: () => Promise<unknown>) =>
    run().then(
      () => (setFailed(false), reload()),
      (e: unknown) => {
        console.error("telegram", e)
        setFailed(true)
        reload()
      }
    )
  const s = state.kind === "ready" ? state.data : undefined
  const teammates = (agents.state.kind === "ready" ? agents.state.data : []).filter(isTeammate) // picking one puts it in Telegram (spec 041)
  return {
    offered: state.kind === "loading" ? undefined : s !== undefined,
    connected: s !== undefined && (s.tokenSet || s.fromEnv),
    connect: () => setAdding(true),
    group: s && (s.tokenSet || s.fromEnv) && (
      <SettingsGroup title={TELEGRAM.name} hint={t("channels.telegramIntro")}>
        {s.fromEnv ? (
          <SettingRow title={t("channels.tokenFromEnv")} hint="TELEGRAM_BOT_TOKEN" />
        ) : (
          <SettingRow
            title={t("channels.tokenSaved")}
            hint={t("channels.tokenSavedHint")}
            control={
              <Button
                variant="ghost"
                size="sm"
                data-testid="telegram-remove"
                onPress={() => ask({ title: t("channels.removeTitle"), body: t("channels.removeBody"), action: t("channels.remove"), onConfirm: () => void change(() => engine.settingsB.setTelegramToken("")) })}
              >
                {t("channels.remove")}
              </Button>
            }
          />
        )}
        {s.tokenSet && (
          <SettingRow
            title={t("channels.paired", { count: s.users })}
            hint={s.pairing ? t("channels.pairWith", { code: s.pairing.code }) : t("channels.pairHint")}
            control={
              <>
                {s.pairing ? (
                  <code className={cx(BADGE, MONO)}>{`/pair ${s.pairing.code}`}</code>
                ) : (
                  <Button size="sm" data-testid="telegram-pair" onPress={() => void change(engine.settingsB.telegramPair)}>{t("channels.pair")}</Button>
                )}
                {s.users > 0 && (
                  <Button
                    size="sm"
                    data-testid="telegram-unpair"
                    onPress={() => ask({ title: t("channels.unpairTitle"), body: t("channels.unpairBody"), action: t("channels.unpair"), onConfirm: () => void change(engine.settingsB.telegramUnpair) })}
                  >
                    {t("channels.unpair")}
                  </Button>
                )}
              </>
            }
          />
        )}
        {s.tokenSet && s.agentId !== null && (
          <SettingRow
            title={t("channels.agent")}
            hint={s.chosen ? t("channels.agentHint") : t("channels.agentDefault")}
            control={<Select label={t("channels.agent")} options={agentOptions(teammates)} value={s.agentId} onChange={(id) => void change(() => engine.settingsB.setTelegramAgent(id))} />}
          />
        )}
      </SettingsGroup>
    ),
    overlays: (
      <>
        {failed && <Note tone="danger">{t("channels.saveFailed")}</Note>}
        {adding && (
          <TokenDialog
            entry={TELEGRAM}
            why={`${t("channels.telegramIntro")} ${t("channels.tokenHint")} @BotFather.`}
            onClose={() => setAdding(false)}
            onConnect={(token) => (setAdding(false), void change(() => engine.settingsB.setTelegramToken(token)))}
          />
        )}
        {confirm}
      </>
    )
  }
}
