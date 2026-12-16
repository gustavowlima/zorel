// First agent: pick one of the ready-made agents (its card fills the editor) or describe one, then adjust its name and
// colour. The face, name and role above follow the editor as it changes. "Only Zorel" leaves without an agent.
import { t } from "@zorel/i18n"
import { AgentFace, Button, HUES, cx } from "@zorel/ui"
import { Check, Plus } from "@zorel/icons"
import { defineMessages } from "../../state/messages"
import { Head } from "./hello-step"
import { BODY, CAPTION, Hero, ONB_CARD, ONB_FIELD_CALM } from "./rows"
import { TEMPLATES, type Template } from "./rules"

const m = defineMessages({
  en: { title: "Your first agent", lede: "Pick a ready-made one or describe your own. You can change everything later.", ready: "Ready-made", own: "Or describe your own", name: "Name", color: "Colour", colorOf: "Colour {n}", onlyZorel: "Skip, I'll talk to Zorel for now", pickOne: "Pick one below" },
  "pt-BR": { title: "Seu primeiro agente", lede: "Escolha um pronto ou descreva o seu. Dá para mudar tudo depois.", ready: "Prontos", own: "Ou descreva o seu", name: "Nome", color: "Cor", colorOf: "Cor {n}", onlyZorel: "Pular, vou falar só com o Zorel por enquanto", pickOne: "Escolha um abaixo" }
})

/** A ready-made agent's card: the picked one wears the blue ring. */
const AGENT_CARD = "flex flex-col items-start gap-1 rounded-card border-0 bg-surface p-3 text-left font-[inherit] text-fg inset-ring-1 inset-ring-border transition-[background-color,transform] duration-(--dur-fast) hover:bg-select active:scale-98 aria-checked:inset-ring-accent aria-checked:ring-3 aria-checked:ring-accent-soft"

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
      <Hero column>
        {template && hue !== null && <AgentFace name={name} color={HUES[hue]} size={52} />}
        {!template && (
          <>
            <span className="inline-flex size-13 items-center justify-center rounded-full border border-dashed border-border-strong text-fg-dim" aria-hidden><Plus size={20} /></span>
            <div className={CAPTION}>{m("pickOne")}</div>
          </>
        )}
        {template && (
          <div className="zr-onb-rise text-center" key={template.key}>
            <div className="text-title font-semibold">{name}</div>
            <div className={CAPTION}>{t(`firstRun.agents.${template.key}.role` as "firstRun.agents.code.role")}</div>
          </div>
        )}
      </Hero>
      <Head title={m("title")} lede={m("lede")} />
      <div className={BODY}>
        <div className={cx(CAPTION, "font-medium")}>{m("ready")}</div>
        <div className="mt-2 grid grid-cols-3 gap-2 max-[560px]:grid-cols-2" role="radiogroup" aria-label={m("ready")}>
          {TEMPLATES.map((tpl) => (
            // biome-ignore lint/a11y/useSemanticElements: a custom radio card (a button with its own layout inside a radiogroup); a native radio input cannot hold this content.
            <button
              key={tpl.key}
              type="button"
              role="radio"
              aria-checked={value.picked === tpl.key}
              className={AGENT_CARD}
              onClick={() => onChange({ picked: tpl.key, wish: "", name: "", hue: null })}
            >
              <AgentFace name={tpl.name} color={HUES[tpl.tone]} size={28} />
              <span className="font-medium">{tpl.name}</span>
              <span className={CAPTION}>{t(`firstRun.agents.${tpl.key}.role` as "firstRun.agents.code.role")}</span>
            </button>
          ))}
        </div>

        <div className={cx(CAPTION, "mt-4 mb-2 font-medium")}>{m("own")}</div>
        <input className={ONB_FIELD_CALM} aria-label={t("firstRun.askName")} placeholder={t("firstRun.askPlaceholder")} value={value.wish} onChange={(e) => set({ wish: e.target.value, picked: null })} onKeyDown={enter} />

        {template && (
          <div className="mt-3 flex flex-wrap items-end gap-4">
            <label className="flex flex-[1_1_11.25rem] flex-col gap-1">
              <span className={CAPTION}>{m("name")}</span>
              <input className="zr-input" data-size="sm" value={value.name} placeholder={template.name} onChange={(e) => set({ name: e.target.value })} onKeyDown={enter} />
            </label>
            <div className="flex gap-1" role="radiogroup" aria-label={m("color")}>
              {HUES.slice(0, 8).map((h, i) => (
                // biome-ignore lint/a11y/useSemanticElements: a custom radio swatch (a button holding the face preview); a native radio input cannot hold it.
                <button key={h} type="button" role="radio" aria-checked={hue === i} aria-label={m("colorOf", { n: i + 1 })} className="grid size-8 cursor-default place-items-center rounded-full border-0 bg-transparent p-0 aria-checked:inset-ring-2 aria-checked:inset-ring-accent" onClick={() => set({ hue: i })}>
                  <AgentFace name={name} color={h} size={22} />
                </button>
              ))}
            </div>
          </div>
        )}

        <div className={cx(ONB_CARD, "mt-4.5 px-4.5 py-3.5")}>
          {template ? (
            <div key={template.key} className="zr-onb-rise flex flex-col gap-1.5">
              <div className={cx(CAPTION, "font-medium")}>{t("firstRun.askDoes", { name })}</div>
              {[1, 2, 3].map((n) => <div key={n} className="flex items-center gap-2.5 text-fg-secondary"><Check size={16} aria-hidden className="text-success" />{t(`firstRun.agents.${template.key}.does${n}` as "firstRun.agents.code.does1")}</div>)}
            </div>
          ) : (
            <span className="text-fg-muted">{t("firstRun.askEmpty")}</span>
          )}
        </div>
        <div className="mt-2.5 flex justify-center gap-1"><Button variant="ghost" size="sm" onPress={onOnlyZorel}>{m("onlyZorel")}</Button></div>
      </div>
    </>
  )
}
