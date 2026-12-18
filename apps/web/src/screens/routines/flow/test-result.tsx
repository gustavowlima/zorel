// A test's answer, under its button: what a trigger would find now, or what a step gave (a write is never sent).
import { Button } from "@zorel/ui"
import { formatTime, t } from "@zorel/i18n"
import { tk } from "../i18n"
import { CODE, Hint, Problem, Stack } from "../parts"
import type { Tested } from "./use-flow-editor"

export function TestResult({ result }: { result: Tested | undefined }) {
  if (!result) return null
  if (result.kind === "running") return <p className="text-fg-muted" role="status">{t("common.loading")}</p>
  if (result.kind === "failed") return <Problem role="alert">{t("flows.panel.testFailed")}</Problem>
  if (result.kind === "step") {
    return (
      <Stack role="status">
        {result.error && <Problem>{result.error}</Problem>}
        {result.dry && <Hint>{t("flows.panel.dry")}</Hint>}
        {result.output && <pre className={CODE}>{result.output}</pre>}
      </Stack>
    )
  }
  const now = Date.now()
  return (
    <Stack role="status">
      {result.times.length > 0 && <ul className="m-0 list-none p-0">{result.times.map((at) => <li key={at}>{formatTime(at, now)}</li>)}</ul>}
      {result.items.map((item, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: result items have no id and previews can repeat
        <p key={i} className="m-0"><strong>{tk(`flows.verdict.${item.verdict}`)}</strong> {item.preview}</p>
      ))}
      {result.items.length === 0 && result.times.length === 0 && <p className="text-fg-muted">{result.note ?? t("flows.panel.nothingFound")}</p>}
      {result.items.length > 0 && result.note && <p className="text-fg-muted">{result.note}</p>}
      {result.first && <Hint>{t("flows.panel.firstLook")}</Hint>}
    </Stack>
  )
}

export function TestButton({ label, running, onPress }: { label: string; running: boolean; onPress: () => void }) {
  return <div><Button variant="secondary" size="sm" isDisabled={running} onPress={onPress}>{label}</Button></div>
}
