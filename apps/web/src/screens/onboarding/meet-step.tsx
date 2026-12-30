// Meet the agent (its name and colour), then how much it does on its own, both drawn on the poster as they change. All of it is already answered; the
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
      <div className="flex flex-col gap-6">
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
    </>
  )
}

/** How much it may do without asking. The poster lists what that means. */
export function TrustStep({ name, value, onChange }: { name: string; value: Trust; onChange: (trust: Trust) => void }) {
  return (
    <>
      <Head title={m("trustTitle", { name })} lede={m("trustLede")} />
      <div className="flex flex-col gap-5">
        <Segmented label={m("autonomy")} className="h-12! w-full *:min-w-0 *:flex-auto *:justify-center *:px-2!" options={TRUSTS.map((id) => ({ id, label: t(`firstRun.trust.${id}`) }))} value={value} onChange={(id) => onChange(id as Trust)} />
        <p className="m-0 min-h-[3lh] text-body leading-body text-pretty text-fg-muted" aria-live="polite">{t(`access.${value}Hint`)}</p>
      </div>
    </>
  )
}
