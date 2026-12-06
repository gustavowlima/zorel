// First agent: pick one of the ready-made agents (its card fills the editor) or describe one, then adjust its name and
// colour. The face, name and role above follow the editor as it changes. "Only Zorel" leaves without an agent.
import { t } from "@zorel/i18n"
import { AgentFace, Button, HUES } from "@zorel/ui"
import { Check } from "lucide-react"
import { defineMessages } from "../../state/messages"
import { Head } from "./hello-step"
import { TEMPLATES, type Template } from "./rules"

const m = defineMessages({
  en: { title: "Your first agent", lede: "Pick a ready-made one or describe your own. You can change everything later.", ready: "Ready-made", own: "Or describe your own", name: "Name", color: "Colour", colorOf: "Colour {n}", onlyZorel: "Skip, I'll talk to Zorel for now" },
  "pt-BR": { title: "Seu primeiro agente", lede: "Escolha um pronto ou descreva o seu. Dá para mudar tudo depois.", ready: "Prontos", own: "Ou descreva o seu", name: "Nome", color: "Cor", colorOf: "Cor {n}", onlyZorel: "Pular, vou falar só com o Zorel por enquanto" }
})

/** What the person chose: a ready-made card (or none), their own words, and the name and hue they set (empty / null: the template's). */
export interface FirstAgent {
  picked: string | null
  wish: string
  name: string
  hue: number | null
}

export function AskStep({ value, onChange, template, onEnter, onOnlyZorel }: { value: FirstAgent; onChange: (v: FirstAgent) => void; template: Template | null; onEnter: () => void; onOnlyZorel: () => void }) {
  const set = (change: Partial<FirstAgent>) => onChange({ ...value, ...change })
  const hue = value.hue ?? template?.tone ?? null
  const name = value.name.trim() || template?.name || ""
  const enter = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault()
      onEnter()
    }
  }
  return (
    <>
      <div className="zr-onb-hero zr-onb-hero-col">
        {template && hue !== null && <AgentFace name={name} color={HUES[hue]} size={52} />}
        {template && (
          <div className="zr-onb-who" key={template.key}>
            <div className="zr-onb-who-name">{name}</div>
            <div className="zr-onb-small zr-onb-muted">{t(`firstRun.agents.${template.key}.role` as "firstRun.agents.code.role")}</div>
          </div>
        )}
      </div>
      <Head title={m("title")} lede={m("lede")} />
      <div className="zr-onb-body">
        <div className="zr-onb-small zr-onb-muted zr-onb-medium">{m("ready")}</div>
        <div className="zr-onb-cards" role="radiogroup" aria-label={m("ready")}>
          {TEMPLATES.map((tpl) => (
            <button
              key={tpl.key}
              type="button"
              role="radio"
              aria-checked={value.picked === tpl.key}
              className="zr-onb-agent-card"
              onClick={() => onChange({ picked: tpl.key, wish: "", name: "", hue: null })}
            >
              <AgentFace name={tpl.name} color={HUES[tpl.tone]} size={28} />
              <span className="zr-onb-agent-card-name">{tpl.name}</span>
              <span className="zr-onb-small zr-onb-muted">{t(`firstRun.agents.${tpl.key}.role` as "firstRun.agents.code.role")}</span>
            </button>
          ))}
        </div>

        <div className="zr-onb-small zr-onb-muted zr-onb-medium zr-onb-gap">{m("own")}</div>
        <input className="zr-onb-field" aria-label={t("firstRun.askName")} placeholder={t("firstRun.askPlaceholder")} value={value.wish} onChange={(e) => set({ wish: e.target.value, picked: null })} onKeyDown={enter} />

        {template && (
          <div className="zr-onb-editor">
            <label className="zr-onb-editor-name">
              <span className="zr-onb-small zr-onb-muted">{m("name")}</span>
              <input className="zr-input" data-size="sm" value={value.name} placeholder={template.name} onChange={(e) => set({ name: e.target.value })} onKeyDown={enter} />
            </label>
            <div className="zr-onb-swatches" role="radiogroup" aria-label={m("color")}>
              {HUES.slice(0, 8).map((h, i) => (
                <button key={h} type="button" role="radio" aria-checked={hue === i} aria-label={m("colorOf", { n: i + 1 })} className="zr-onb-swatch" onClick={() => set({ hue: i })}>
                  <AgentFace name={name} color={h} size={22} />
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="zr-onb-card zr-onb-does">
          {template ? (
            <div key={template.key} className="zr-onb-does-body">
              <div className="zr-onb-small zr-onb-muted zr-onb-medium">{t("firstRun.askDoes", { name })}</div>
              {[1, 2, 3].map((n) => <div key={n} className="zr-onb-does-line"><Check size={14} aria-hidden className="zr-onb-success" />{t(`firstRun.agents.${template.key}.does${n}` as "firstRun.agents.code.does1")}</div>)}
            </div>
          ) : (
            <span className="zr-onb-muted">{t("firstRun.askEmpty")}</span>
          )}
        </div>
        <div className="zr-onb-links"><Button variant="ghost" size="sm" onPress={onOnlyZorel}>{m("onlyZorel")}</Button></div>
      </div>
    </>
  )
}
