// Meet the agent, under its face: its name, its colour and how much it does on its own. All of it is already answered; the
// person only changes what they want to.
import { t } from "@zorel/i18n"
import { HUES, Select, cx, hueColor } from "@zorel/ui"
import { FIELD, Head } from "./chrome"
import { m } from "./messages"
import { TRUSTS, type Template, type Trust } from "./rules"

/** What the person set over the template's own; empty and null keep the template's. */
export interface Overrides {
  name: string
  hue: number | null
  trust: Trust
}

export function MeetStep({ template, value, onChange }: { template: Template; value: Overrides; onChange: (change: Partial<Overrides>) => void }) {
  const hue = value.hue ?? template.tone
  return (
    <>
      <Head title={m("meetTitle")} lede={t(`firstRun.agents.${template.key}.role` as "firstRun.agents.code.role")} />
      <div className="flex flex-col items-center gap-4">
        <input className={cx(FIELD, "placeholder:text-fg! focus:placeholder:text-fg-dim!")} aria-label={m("agentName")} placeholder={template.name} maxLength={40} value={value.name} onChange={(e) => onChange({ name: e.target.value })} />
        <fieldset className="m-0 flex border-0 p-0 phone:grid phone:grid-cols-4">
          <legend className="sr-only">{m("color")}</legend>
          {HUES.slice(0, 8).map((h, i) => (
            <label key={h} className="grid size-9 touch:size-11 place-items-center rounded-full has-checked:inset-ring-2 has-checked:inset-ring-fg has-focus-visible:bg-control">
              <input type="radio" name="agent-hue" className="sr-only" aria-label={m("colorOf", { n: i + 1 })} checked={hue === i} onChange={() => onChange({ hue: i })} />
              <span className="size-5 rounded-full" style={{ background: hueColor(h) }} aria-hidden />
            </label>
          ))}
        </fieldset>
      </div>
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="text-small leading-small text-fg-muted" aria-hidden>{m("autonomy")}</span>
        <Select label={m("autonomy")} options={TRUSTS.map((id) => ({ id, label: t(`access.${id}`) }))} value={value.trust} onChange={(id) => onChange({ trust: id as Trust })} />
        <span className="text-small leading-small text-balance text-fg-muted">{t(`access.${value.trust}Hint`)}</span>
      </div>
    </>
  )
}
