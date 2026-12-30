// The one question that makes the first agent: what to hand off, in the person's own words or one of the ready answers (which
// only write the field). The agent itself is drawn above as the words come.
import { t } from "@zorel/i18n"
import { Button } from "@zorel/ui"
import { FIELD, Head } from "./chrome"
import { m } from "./messages"
import { SUGGESTIONS } from "./rules"

export function AskStep({ person, wish, onWish }: { person: string; wish: string; onWish: (wish: string) => void }) {
  return (
    <>
      <Head title={person === "" ? t("firstRun.askTitleAnon") : t("firstRun.askTitle", { name: person })} lede={m("askLede")} />
      {/* biome-ignore lint/a11y/noAutofocus: the step has one field; focusing it on arrival is the point of the screen. */}
      <input className={FIELD} aria-label={t("firstRun.askName")} placeholder={t("firstRun.askPlaceholder")} value={wish} onChange={(e) => onWish(e.target.value)} autoFocus />
      <div className="flex flex-wrap justify-center gap-2">
        {SUGGESTIONS.map((key) => {
          const text = t(`firstRun.suggestions.${key}`)
          return <Button key={key} size="sm" aria-pressed={wish === text} className="aria-pressed:bg-control-active aria-pressed:text-fg touch:min-h-11" onPress={() => onWish(text)}>{text}</Button>
        })}
      </div>
    </>
  )
}
