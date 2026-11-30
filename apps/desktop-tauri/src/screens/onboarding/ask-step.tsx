// First agent: the agent the words make assembles in the hero (its face, name, role), with what it will do under the field,
// as the words are typed.
import { t } from "@zorel/i18n"
import { AgentFace, HUES } from "@zorel/ui"
import { Check } from "lucide-react"
import { Head } from "./hello-step"
import { SUGGESTIONS, type Template } from "./rules"

export function AskStep({ wish, onWish, template, onEnter }: { wish: string; onWish: (v: string) => void; template: Template | null; onEnter: () => void }) {
  return (
    <>
      <div className="zr-onb-hero zr-onb-hero-col">
        {template && <AgentFace color={HUES[template.tone]} size={84} />}
        {template && (
          <div className="zr-onb-who" key={template.key}>
            <div className="zr-onb-who-name">{template.name}</div>
            <div className="zr-onb-small zr-onb-muted">{t(`firstRun.agents.${template.key}.role` as "firstRun.agents.code.role")}</div>
          </div>
        )}
      </div>
      <Head title={t("firstRun.askTitleAnon")} lede={t("firstRun.askLede")} />
      <div className="zr-onb-body">
        <input className="zr-onb-field" aria-label={t("firstRun.askName")} placeholder={t("firstRun.askPlaceholder")} value={wish} onChange={(e) => onWish(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onEnter() } }} autoFocus />
        <div className="zr-onb-pills">
          {SUGGESTIONS.slice(0, 3).map((key) => {
            const label = t(`firstRun.suggestions.${key}`)
            return <button key={key} type="button" className="zr-onb-pill" aria-pressed={wish === label} onClick={() => onWish(label)}>{label}</button>
          })}
        </div>
        <div className="zr-onb-card zr-onb-does">
          {template ? (
            <div key={template.key} className="zr-onb-does-body">
              <div className="zr-onb-small zr-onb-muted zr-onb-medium">{t("firstRun.askDoes", { name: template.name })}</div>
              {[1, 2, 3].map((n) => <div key={n} className="zr-onb-does-line"><Check size={14} aria-hidden className="zr-onb-success" />{t(`firstRun.agents.${template.key}.does${n}` as "firstRun.agents.code.does1")}</div>)}
            </div>
          ) : (
            <span className="zr-onb-muted">{t("firstRun.askEmpty")}</span>
          )}
        </div>
      </div>
    </>
  )
}
