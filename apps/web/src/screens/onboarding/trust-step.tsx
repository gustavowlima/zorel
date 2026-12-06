// Trust: how much the agent may do without asking, as three answers to choose from (←/→ move the level).
import { t } from "@zorel/i18n"
import { AgentFace, HUES } from "@zorel/ui"
import { Shield } from "lucide-react"
import { Head } from "./hello-step"
import { DEFAULT_TRUST, TRUSTS, trustAfterKey, type Template, type Trust } from "./rules"

export function TrustStep({ template, level, onLevel }: { template: Template | null; level: Trust; onLevel: (level: Trust) => void }) {
  return (
    <>
      <div className="zr-onb-hero">
        {template && (
          <span className="zr-onb-trust-face">
            <AgentFace name={template.name} color={HUES[template.tone]} size={44} />
            <span className="zr-onb-badge" aria-hidden><Shield size={13} /></span>
          </span>
        )}
      </div>
      <Head title={t("firstRun.trustTitle", { name: template?.name ?? "" })} lede={t("firstRun.trustLede")} />
      <div className="zr-onb-body">
        <div
          role="radiogroup"
          aria-label={t("firstRun.trustName")}
          className="zr-onb-options"
          onKeyDown={(e) => {
            const next = trustAfterKey(level, e.key)
            if (next !== level) {
              e.preventDefault()
              e.stopPropagation()
              onLevel(next)
            }
          }}
        >
          {TRUSTS.map((option) => {
            const chosen = option === level
            const title = t(`firstRun.trustPick.${option}.title`)
            return (
              <button key={option} type="button" role="radio" aria-checked={chosen} tabIndex={chosen ? 0 : -1} className="zr-onb-option" onClick={() => onLevel(option)}>
                <span className="zr-onb-radio" aria-hidden />
                <span>
                  <span className="zr-onb-medium">{option === DEFAULT_TRUST ? `${title} · ${t("firstRun.trustRecommended")}` : title}</span>
                  <span className="zr-onb-small zr-onb-muted zr-onb-block">{t(`firstRun.trustPick.${option}.hint`)}</span>
                </span>
              </button>
            )
          })}
        </div>
        <p className="zr-onb-note"><Shield size={14} aria-hidden />{t("firstRun.trustNote")}</p>
      </div>
    </>
  )
}
