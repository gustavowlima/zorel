import { passwordStrength, type StrengthLevel } from "@zorel/ui/auth"
import { t } from "@zorel/i18n"
import { MIN_PASSWORD } from "./forms"

const TONE: Record<StrengthLevel, string> = {
  0: "light-dark(#a82420, var(--color-danger))",
  1: "light-dark(#9a4810, var(--color-warning))",
  2: "light-dark(#806000, var(--color-warning-yellow))",
  3: "light-dark(#217344, var(--color-success))"
}

/** A meter under a NEW password: four steps, a word and one thing to improve. Guidance only; the server decides what is accepted. */
export function PasswordStrength({ password, related, hintId }: { password: string; related?: ReadonlyArray<string | undefined>; hintId?: string }) {
  const { level, hint } = passwordStrength(password, related)
  const label = level === undefined ? "" : t(`auth.ui.strength.${level}`)
  const advice = hint ? t(`auth.ui.strength.${hint}`, { min: MIN_PASSWORD }) : level === undefined ? t("auth.hint.password", { min: MIN_PASSWORD }) : ""
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-(--leading-small) items-center gap-3">
        {/* biome-ignore lint/a11y/useSemanticElements: a native <meter> cannot hold the four steps we draw */}
        <div
          role="meter"
          aria-label={t("auth.ui.strength.label")}
          aria-valuemin={0}
          aria-valuemax={4}
          aria-valuenow={level === undefined ? 0 : level + 1}
          aria-valuetext={label || undefined}
          className="grid flex-1 grid-cols-4 gap-1"
        >
          {[0, 1, 2, 3].map((i) => (
            <span
              key={i}
              data-testid="strength-step"
              data-on={level !== undefined && i <= level ? "" : undefined}
              className="zr-strength-step h-1.5 rounded-full bg-control"
              style={level !== undefined && i <= level ? { backgroundColor: TONE[level] } : undefined}
            />
          ))}
        </div>
        <span className="min-w-16 text-right text-small leading-small font-medium text-fg">{label}</span>
      </div>
      {/* Said once per change of level: the text only changes then. */}
      <span className="zr-visually-hidden absolute -m-px size-px overflow-hidden [clip:rect(0_0_0_0)]" aria-live="polite">{label}</span>
      <p id={hintId} className="m-0 min-h-(--leading-small) text-small leading-small text-fg-muted">{advice}</p>
    </div>
  )
}
