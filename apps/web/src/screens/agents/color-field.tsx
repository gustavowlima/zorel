// An agent's colour (saved at once): the shared picker with its words from the catalog. Its face, chips, mentions and
// chart series follow it.
import { t } from "@zorel/i18n"
import { agentHue, ColorPick, hueKey } from "@zorel/ui"
import { colorLabels } from "../../components/color-labels"
import { Setting } from "./setting"

export function ColorField({ color, position, onPick }: { color: string | null | undefined; position: number; onPick: (key: string) => void }) {
  return (
    <Setting className="min-w-0 grow basis-70 p-0">
      <Setting.Text>
        <Setting.Title>{t("agent.color")}</Setting.Title>
        <Setting.Hint className="text-balance">{t("agent.colorHint")}</Setting.Hint>
      </Setting.Text>
      <ColorPick value={hueKey(agentHue(color, position))} onChange={onPick} labels={colorLabels()} />
    </Setting>
  )
}
