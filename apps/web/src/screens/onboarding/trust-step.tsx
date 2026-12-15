// Trust: how much the agent may do without asking, as three answers to choose from (←/→ move the level).
import { t } from "@zorel/i18n"
import { AgentFace, HUES, cx } from "@zorel/ui"
import { Shield } from "@zorel/icons"
import { Head } from "./hello-step"
import { CAPTION, Hero, NOTE } from "./rows"
import { DEFAULT_TRUST, TRUSTS, trustAfterKey, type Template, type Trust } from "./rules"

/** An answer to choose: washed, and outlined in blue when it is the one chosen (its radio fills with the same state). */
const OPTION = "group flex cursor-default items-start gap-3 rounded-block border border-transparent bg-hover px-3.5 py-2 text-left text-inherit [font:inherit] hover:bg-select aria-checked:border-accent aria-checked:bg-accent-soft"

export function TrustStep({ template, level, onLevel }: { template: Template | null; level: Trust; onLevel: (level: Trust) => void }) {
  return (
    <>
      <Hero>
        {template && (
          <span className="relative inline-flex">
            <AgentFace name={template.name} color={HUES[template.tone]} size={44} />
            <span className="absolute -right-2.5 -bottom-2.5 inline-flex size-6.5 items-center justify-center rounded-full border-2 border-frame bg-accent text-on-accent" aria-hidden><Shield size={16} /></span>
          </span>
        )}
      </Hero>
      <Head title={t("firstRun.trustTitle", { name: template?.name ?? "" })} lede={t("firstRun.trustLede")} />
      <div className="mt-9 w-full max-w-130">
        <div
          role="radiogroup"
          aria-label={t("firstRun.trustName")}
          className="flex flex-col gap-2"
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
              // biome-ignore lint/a11y/useSemanticElements: a custom radio card (a button with its own layout inside a radiogroup); a native radio input cannot hold this content.
              <button key={option} type="button" role="radio" aria-checked={chosen} tabIndex={chosen ? 0 : -1} className={OPTION} onClick={() => onLevel(option)}>
                <span className="mt-0.5 size-4.5 flex-none rounded-full border-2 border-fg-muted group-aria-checked:border-6 group-aria-checked:border-accent group-aria-checked:bg-on-accent" aria-hidden />
                <span>
                  <span className="font-medium">{option === DEFAULT_TRUST ? `${title} · ${t("firstRun.trustRecommended")}` : title}</span>
                  <span className={cx(CAPTION, "block")}>{t(`firstRun.trustPick.${option}.hint`)}</span>
                </span>
              </button>
            )
          })}
        </div>
        <p className={NOTE}><Shield size={16} aria-hidden />{t("firstRun.trustNote")}</p>
      </div>
    </>
  )
}
