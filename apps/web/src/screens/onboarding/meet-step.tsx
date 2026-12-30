// Meet the agent: its name, its colour and how much it does on its own, drawn on the poster as they change. All of it is already answered; the
// person only changes what they want to.
import { t } from "@zorel/i18n"
import { HUES, Segmented, cx, hueColor } from "@zorel/ui"
import { FIELD, Head } from "./chrome"
import { m } from "./messages"
import { TRUSTS, type Template, type Trust } from "./rules"

/** What the person set over the template's own; empty and null keep the template's. */
export interface Overrides {
  name: string
  hue: number | null
  trust: Trust
}

export function MeetStep({ name, template, value, onChange }: { name: string; template: Template; value: Overrides; onChange: (change: Partial<Overrides>) => void }) {
  const hue = value.hue ?? template.tone
  return (
    <>
      <Head title={m("meetTitle", { name })} lede={m("meetLede")} />
      <div className="flex flex-col gap-2.5">
        <span className="text-body-sm font-medium" aria-hidden>{m("look")}</span>
        <input className={cx(FIELD, "placeholder:text-fg! focus:placeholder:text-fg-dim!")} aria-label={m("agentName")} placeholder={template.name} maxLength={40} value={value.name} onChange={(e) => onChange({ name: e.target.value })} />
        <fieldset className="m-0 -ml-2 flex border-0 p-0 phone:ml-0 phone:justify-between">
          <legend className="sr-only">{m("color")}</legend>
          {HUES.slice(0, 8).map((h, i) => (
            <label key={h} className="grid size-9 touch:size-10 place-items-center rounded-full has-checked:inset-ring-2 has-checked:inset-ring-fg has-focus-visible:bg-control">
              <input type="radio" name="agent-hue" className="sr-only" aria-label={m("colorOf", { n: i + 1 })} checked={hue === i} onChange={() => onChange({ hue: i })} />
              <span className="size-5 rounded-full" style={{ background: hueColor(h) }} aria-hidden />
            </label>
          ))}
        </fieldset>
      </div>
      <div className="flex flex-col gap-2.5">
        <span className="text-body-sm font-medium" aria-hidden>{m("autonomy")}</span>
        <Segmented label={m("autonomy")} className="w-full gap-0! rounded-control border border-border bg-field *:min-w-0 *:flex-1 *:justify-center *:px-1! *:text-small! touch:h-11!" options={TRUSTS.map((id) => ({ id, label: t(`firstRun.trust.${id}`) }))} value={value.trust} onChange={(id) => onChange({ trust: id as Trust })} />
        <p className="m-0 min-h-[3lh] text-small leading-small text-pretty text-fg-muted" aria-live="polite">{t(`access.${value.trust}Hint`)}</p>
      </div>
    </>
  )
}
