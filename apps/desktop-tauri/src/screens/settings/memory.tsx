// Settings › General › Memory (GPUI memory.rs): the model that learns from the chats. Automatic is each chat's provider's
// small model; a chosen one learns for every chat, and "Use automatic" goes back. The model row always shows.
import { t } from "@zorel/i18n"
import { Button, Select, SettingRow, SettingsGroup } from "@zorel/ui"
import { engine } from "../../engine.ts"
import { useResource } from "../../state/resource.ts"
import { providerLabel } from "./labels.ts"
import type { ModelInfo, Preferences } from "./types.ts"

/** The model a person gets when they choose one (the web's default; "Use automatic" clears it). */
const DEFAULT_MEMORY_CHOICE = "claude-cli/haiku"

const modelLabel = (m: Pick<ModelInfo, "id" | "provider" | "name">) => `${providerLabel(m.provider)} · ${m.name ?? m.id.split("/").slice(1).join("/")}`

/** The models to pick from: the available ones, and the chosen one even when it is not. */
function memoryOptions(models: readonly ModelInfo[], chosen: string): Array<{ id: string; label: string }> {
  const list = models.filter((m) => m.available || m.id === chosen).map((m) => ({ id: m.id, label: modelLabel(m) }))
  return list.some((o) => o.id === chosen) ? list : [{ id: chosen, label: chosen }, ...list]
}

export function MemoryGroup({ model, put }: { model: string; put: (change: () => Promise<Preferences>) => Promise<boolean> }) {
  const models = useResource(() => engine.settings.models(), [])
  const chosen = model !== ""
  const choose = (next: string) => void put(() => engine.settings.setMemoryModel(next))
  return (
    <SettingsGroup title={t("settings.modelsTitle")} hint={t("settings.memoryHint")}>
      <SettingRow
        title={t("settings.memoryModel")}
        hint={chosen ? t("settings.memoryModelChosen") : t("settings.memoryModelAuto")}
        control={
          chosen ? (
            <>
              <Select label={t("settings.memoryModel")} value={model} options={memoryOptions(models.state.kind === "ready" ? models.state.data : [], model)} onChange={choose} />
              <Button variant="ghost" size="sm" onPress={() => choose("")}>{t("settings.memoryModelUseAuto")}</Button>
            </>
          ) : (
            <Button variant="secondary" size="sm" onPress={() => choose(DEFAULT_MEMORY_CHOICE)}>{t("settings.memoryModelChoose")}</Button>
          )
        }
      />
    </SettingsGroup>
  )
}
