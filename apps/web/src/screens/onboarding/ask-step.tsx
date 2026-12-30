// The one question that makes the first agent: what to hand off, in the person's own words or one of the ready answers (which
// only write the field). The poster shows what comes of it as the words change.
import { t } from "@zorel/i18n"
import { Calendar, Code, CommentIcon, Pencil, Search, Table, type ZIcon } from "@zorel/icons"
import { Button } from "@zorel/ui"
import { useState } from "react"
import { FIELD, Head } from "./chrome"
import { m } from "./messages"
import { SUGGESTIONS } from "./rules"

const ICON: Record<(typeof SUGGESTIONS)[number], ZIcon> = { support: CommentIcon, week: Calendar, research: Search, writing: Pencil, numbers: Table, code: Code }

export function AskStep({ person, wish, onWish }: { person: string; wish: string; onWish: (wish: string) => void }) {
  const ready = SUGGESTIONS.map((key) => ({ key, text: t(`firstRun.suggestions.${key}`), Icon: ICON[key] }))
  // The options or the field, never both: the field opens for whoever wants their own words.
  const [own, setOwn] = useState(wish !== "" && !ready.some((r) => r.text === wish))
  return (
    <>
      <Head title={person === "" ? t("firstRun.askTitleAnon") : t("firstRun.askTitle", { name: person })} lede={m("askLede")} />
      {own ? (
        // biome-ignore lint/a11y/noAutofocus: the person just asked to write.
        <input className={FIELD} aria-label={t("firstRun.askName")} placeholder={t("firstRun.askPlaceholder")} value={wish} onChange={(e) => onWish(e.target.value)} autoFocus />
      ) : (
        <div className="-mx-3 flex flex-col gap-1">
          {ready.map(({ key, text, Icon }) => (
            <button key={key} type="button" aria-pressed={wish === text} onClick={() => onWish(text)} className="flex h-11 cursor-default items-center gap-4 rounded-item px-3 text-left text-body text-fg outline-none transition-colors duration-(--dur-fast) hover:bg-hover focus-visible:outline-2 focus-visible:outline-border-focus aria-pressed:bg-accent-soft aria-pressed:font-medium">
              <Icon size={20} className="shrink-0 text-accent-text" aria-hidden />{text}
            </button>
          ))}
          <Button variant="link" className="h-11 self-start px-3! text-fg-muted" onPress={() => setOwn(true)}>{m("ownWords")}</Button>
        </div>
      )}
      {own && <Button variant="link" className="-mt-4 self-start px-0! text-fg-muted touch:min-h-11" onPress={() => setOwn(false)}>{m("seeOptions")}</Button>}
    </>
  )
}
