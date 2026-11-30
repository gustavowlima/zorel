// A test's answer, under its button: what a trigger would find now, or what a step gave (a write is never sent).
import { Button } from "@zorel/ui"
import { formatTime, t } from "@zorel/i18n"
import { tk } from "../i18n"
import type { Tested } from "./use-flow-editor"

export function TestResult({ result }: { result: Tested | undefined }) {
  if (!result) return null
  if (result.kind === "running") return <p className="rt-muted" role="status">{t("common.loading")}</p>
  if (result.kind === "failed") return <p role="alert" className="rt-danger">{t("flows.panel.testFailed")}</p>
  if (result.kind === "step") {
    return (
      <div className="rt-stack" role="status">
        {result.error && <p className="rt-danger">{result.error}</p>}
        {result.dry && <p className="rt-hint">{t("flows.panel.dry")}</p>}
        {result.output && <pre className="rt-code">{result.output}</pre>}
      </div>
    )
  }
  const now = Date.now()
  return (
    <div className="rt-stack" role="status">
      {result.times.length > 0 && <ul className="rt-plain">{result.times.map((at) => <li key={at}>{formatTime(at, now)}</li>)}</ul>}
      {result.items.map((item, i) => (
        <p key={i} className="rt-test-item"><strong>{tk(`flows.verdict.${item.verdict}`)}</strong> {item.preview}</p>
      ))}
      {result.items.length === 0 && result.times.length === 0 && <p className="rt-muted">{result.note ?? t("flows.panel.nothingFound")}</p>}
      {result.items.length > 0 && result.note && <p className="rt-muted">{result.note}</p>}
      {result.first && <p className="rt-hint">{t("flows.panel.firstLook")}</p>}
    </div>
  )
}

export function TestButton({ label, running, onPress }: { label: string; running: boolean; onPress: () => void }) {
  return <div><Button variant="secondary" size="sm" isDisabled={running} onPress={onPress}>{label}</Button></div>
}
