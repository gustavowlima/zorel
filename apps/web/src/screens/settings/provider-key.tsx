// Settings › Providers › a provider's API key: kept in the system keychain by the engine; add, replace or remove it.
import { t } from "@zorel/i18n"
import { Button, ConfirmDialog, Note, SettingRow, SettingsGroup , SkeletonRows } from "@zorel/ui"
import { ExternalLink } from "@zorel/icons"
import { useState } from "react"
import { engine } from "../../engine"
import { Failed } from "../../components/loaded"
import { SetStack, logFailure } from "./parts"
import type { Provider, ProviderState } from "./provider-data"
import { shell } from "./shell"
import type { ProviderData } from "./use-provider-data"

export function KeySection({ provider, keyName, state, data }: { provider: Provider; keyName: string; state: ProviderState; data: ProviderData }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [clearing, setClearing] = useState(false)
  const name = t(`providers.names.${provider.id}`)
  const info = state.key
  const subscription = provider.account !== null

  const save = async (next: string) => {
    setError(null)
    try {
      await engine.settings.setKey(keyName, next)
      setEditing(false)
      setValue("")
    } catch (e) {
      console.error("providers: save key", e)
      setError(t("keys.saveFailed"))
    }
    data.keys.reload()
    data.models.reload() // the models follow the keys
  }

  return (
    <SetStack tight>
      <SettingsGroup
        title={t("providers.apiKey")}
        action={provider.keyUrl ? <Button variant="ghost" size="sm" onPress={() => shell.openExternal(provider.keyUrl!).catch(logFailure("providers: get key"))}><ExternalLink size={16} aria-hidden />{t("providers.getKey")}</Button> : undefined}
      >
        {data.keys.state.kind === "failed" ? (
          <Failed onRetry={data.keys.reload} text={t("providers.loadFailed")} />
        ) : data.keys.state.kind === "loading" ? (
          <SkeletonRows label={t("common.loading")} />
        ) : (
          <>
            <SettingRow
              title={subscription ? t("providers.keyInstead", { name }) : t("providers.pasteKey", { name })}
              hint={info?.fromEnv ? t("keys.fromEnv") : info?.set ? t("providers.keySaved") : t("providers.noKey")}
              control={
                <>
                  {/* A key set in the server's environment cannot be replaced here. */}
                  {!info?.fromEnv && (
                    <Button variant="secondary" size="sm" onPress={() => setEditing(true)}>{info?.set ? t("providers.replaceKey") : t("providers.addKey")}</Button>
                  )}
                  {info?.set && !info.fromEnv && <Button variant="ghost" size="sm" onPress={() => setClearing(true)}>{t("common.remove")}</Button>}
                </>
              }
            />
            {editing && (
              <div className="flex flex-col gap-2 py-3">
                <label className="zr-field-label" htmlFor={`key-${keyName}`}>{t("providers.pasteKey", { name })}</label>
                {/* biome-ignore lint/a11y/noAutofocus: the field only mounts after the user chose to paste a key, so focus follows that intent */}
                <input id={`key-${keyName}`} autoFocus className="zr-input" type="password" autoComplete="off" spellCheck={false} placeholder={t("keys.paste")} value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && value.trim() && void save(value.trim())} />
                <div className="flex flex-none items-center gap-2">
                  <Button variant="ghost" size="sm" onPress={() => { setEditing(false); setValue("") }}>{t("common.cancel")}</Button>
                  <Button variant="primary" size="sm" isDisabled={value.trim() === ""} onPress={() => void save(value.trim())}>{t("common.save")}</Button>
                </div>
              </div>
            )}
          </>
        )}
      </SettingsGroup>
      {error && <Note tone="danger">{error}</Note>}
      <ConfirmDialog isOpen={clearing} title={t("keys.clearTitle", { name })} body={t("keys.clearBody")} action={t("keys.clear")} cancel={t("common.cancel")} onCancel={() => setClearing(false)} onConfirm={() => { setClearing(false); void save("") }} />
    </SetStack>
  )
}
