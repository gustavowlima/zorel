// What stays over every step: the step pill, the Skip corner, the footer (Back, the step's moves, Continue) and the footnote.
import { t, type MessageKey } from "@zorel/i18n"
import { Button } from "@zorel/ui"
import { STEPS, enterHint, footnote, primary, secondary, type Move, type Step } from "./rules"

const STAGE: Record<Step, MessageKey> = { hello: "firstRun.stage.welcome", scan: "firstRun.stage.ais", ask: "firstRun.stage.agent", trust: "firstRun.stage.trust", perms: "firstRun.stage.permissions", suggest: "firstRun.stage.suggestions" }

/** The step pill at the top: where you are, by name and by a capsule per step (the current one long), the "ready" screen one past the last. */
export function Island({ at, ready = false }: { at: number; ready?: boolean }) {
  const title = ready ? t("firstRun.stage.ready") : t(STAGE[STEPS[at]!])
  return (
    <div className="zr-onb-island" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length + 1} aria-valuenow={at + 1} aria-label={t("firstRun.progress", { n: at + 1, total: STEPS.length + 1 })}>
      <span className={`zr-onb-island-title${ready ? " zr-onb-success" : ""}`}>{title}</span>
      <span className="zr-onb-dots" aria-hidden>
        {Array.from({ length: STEPS.length + 1 }, (_, i) => <i key={i} className={i === at ? "zr-onb-dot-now" : i < at ? "zr-onb-dot-done" : undefined} />)}
      </span>
    </div>
  )
}

export function Footer({ step, busy, canContinue, onBack, onMove }: { step: Step; busy: boolean; canContinue: boolean; onBack: () => void; onMove: (move: Move) => void }) {
  const second = secondary(step)
  const main = primary(step)
  return (
    <>
      <footer className="zr-onb-footer">
        {step !== "hello" && <Button variant="ghost" size="sm" isDisabled={busy} onPress={onBack}>{t("firstRun.back")}</Button>}
        <span className="zr-onb-grow" />
        {enterHint(step) && <span className="zr-onb-hint">{t("firstRun.orPress")} <kbd>↵</kbd></span>}
        {second && <Button variant="ghost" size="sm" id={second.id} isDisabled={busy} onPress={() => onMove(second.move)}>{t(second.label)}</Button>}
        <Button variant="primary" size="sm" id="onboarding-continue" isDisabled={busy || !canContinue} onPress={() => onMove(main.move)}>{t(main.label)}</Button>
      </footer>
      {footnote(step) && <p className="zr-onb-footnote">{t(footnote(step)!)}</p>}
    </>
  )
}
