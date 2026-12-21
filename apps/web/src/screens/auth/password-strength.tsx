import { cx, passwordStrength, type StrengthLevel } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { MIN_PASSWORD } from "./forms"

// Status tokens only: danger, warning, a step between warning and success, success.
const TONE: Record<StrengthLevel, string> = {
  0: "var(--color-danger)",
  1: "var(--color-warning)",
  2: "color-mix(in oklab, var(--color-warning) 50%, var(--color-success))",
  3: "var(--color-success)"
}

/** A meter under a NEW password: four steps, a word and one thing to improve. Guidance only; the server decides what is accepted. */
export function PasswordStrength({ password, related }: { password: string; related?: ReadonlyArray<string | undefined> }) {
  const { level, hint } = passwordStrength(password, related)
  const label = level === undefined ? "" : t(`auth.ui.strength.${level}`)
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-3">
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
              className="zr-strength-step h-1.5 rounded-full bg-border"
              style={level !== undefined && i <= level ? { background: TONE[level] } : undefined}
            />
          ))}
        </div>
        <span className={cx("min-w-16 text-right text-caption font-medium", level === undefined ? "text-fg-dim" : "text-fg")}>{label}</span>
      </div>
      {/* Said once per change of level: the text only changes then. */}
      <span className="zr-visually-hidden absolute -m-px size-px overflow-hidden [clip:rect(0_0_0_0)]" aria-live="polite">{label}</span>
      <p className="m-0 min-h-4 text-caption text-fg-muted">{hint ? t(`auth.ui.strength.${hint}`, { min: MIN_PASSWORD }) : level === undefined ? t("auth.hint.password", { min: MIN_PASSWORD }) : ""}</p>
    </div>
  )
}
