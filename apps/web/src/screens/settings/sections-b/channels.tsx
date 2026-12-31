// Settings › Channels (ported from apps/desktop/src/screens/settings/channels.rs): talk to Zorel from Telegram through your own
// bot. The token goes to the system keychain (the engine keeps it); pairing is a one-time code sent to the bot as /pair CODE;
// only paired accounts get through; the teammate picked here answers there (unset: the one used last).
import { t } from "@zorel/i18n"
import { Button, Field, Select, SettingsGroup, Note, SettingRow, cx } from "@zorel/ui"
import { useState } from "react"
import { engine } from "../../../engine"
import { useResource } from "../../../state/resource"
import { isTeammate } from "../../agents/rules"
import { Loaded } from "../../../components/loaded"
import { MONO } from "../parts"
import { WhatsAppGroup } from "./whatsapp"
import { BADGE, Column, useConfirm } from "./ui"
import { agentOptions } from "../../../components/agent-options"

export default function Channels() {
  const status = useResource(engine.settingsB.telegram)
  const agents = useResource(engine.agents.list, ["agents"])
  const [token, setToken] = useState("")
  const [failed, setFailed] = useState(false)
  const [ask, confirm] = useConfirm()
  const { reload } = status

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

  return (
    <Column>
      <Loaded resource={status.state} reload={reload}>
        {(s) => {
          const teammates = (agents.state.kind === "ready" ? agents.state.data : []).filter(isTeammate) // picking one puts it in Telegram (spec 041)
          return (
            <>
              <SettingsGroup title={t("channels.telegram")} hint={t("channels.telegramIntro")}>
                {s.fromEnv ? (
                  <SettingRow title={t("channels.tokenFromEnv")} hint="TELEGRAM_BOT_TOKEN" />
                ) : s.tokenSet ? (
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
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      const value = token.trim()
                      if (value === "") return
                      setToken("")
                      void change(() => engine.settingsB.setTelegramToken(value))
                    }}
                  >
                    <SettingRow
                      title={t("channels.token")}
                      hint={`${t("channels.tokenHint")} @BotFather`}
                      control={
                        <>
                          <Field type="password" label={t("channels.token")} hideLabel placeholder={t("channels.paste")} value={token} onChange={setToken} />
                          <Button type="submit" variant="primary" size="sm" isDisabled={token.trim() === ""} data-testid="telegram-save">{t("common.save")}</Button>
                        </>
                      }
                    />
                  </form>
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
              {failed && <Note tone="danger">{t("channels.saveFailed")}</Note>}
            </>
          )
        }}
      </Loaded>
      <WhatsAppGroup />
      {confirm}
    </Column>
  )
}
