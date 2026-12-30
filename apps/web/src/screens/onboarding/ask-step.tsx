// The one question that makes the first agent: what to hand off, in the person's own words or one of the ready answers (which
// only write the field). The poster shows what comes of it as the words change.
import { t } from "@zorel/i18n"
import { Calendar, Code, CommentIcon, Pencil, Search, Table, type ZIcon } from "@zorel/icons"
import { FIELD, Head } from "./chrome"
import { m } from "./messages"
import { SUGGESTIONS } from "./rules"

const ICON: Record<(typeof SUGGESTIONS)[number], ZIcon> = { support: CommentIcon, week: Calendar, research: Search, writing: Pencil, numbers: Table, code: Code }

export function AskStep({ person, wish, onWish }: { person: string; wish: string; onWish: (wish: string) => void }) {
  return (
    <>
      <Head title={person === "" ? t("firstRun.askTitleAnon") : t("firstRun.askTitle", { name: person })} lede={m("askLede")} />
      <div className="grid grid-cols-2 gap-2">
        {SUGGESTIONS.map((key) => {
          const text = t(`firstRun.suggestions.${key}`)
          const Icon = ICON[key]
          return (
            <button key={key} type="button" aria-pressed={wish === text} onClick={() => onWish(text)} className="flex min-h-12 cursor-default items-center gap-2.5 rounded-item border border-border bg-surface px-3 py-2.5 text-left text-body-sm phone:text-small leading-tight font-medium text-fg outline-none transition-[border-color,background-color,scale] duration-(--dur-fast) hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus active:scale-[0.98] aria-pressed:border-accent aria-pressed:bg-accent-soft min-[960px]:flex-col min-[960px]:items-start min-[960px]:gap-2">
              <Icon size={20} className="shrink-0 text-accent-text" aria-hidden />{text}
            </button>
          )
        })}
      </div>
      {/* biome-ignore lint/a11y/noAutofocus: typing right away is the point of the screen; on a phone the keyboard would cover the options, so only a computer starts here. */}
      <input className={FIELD} aria-label={t("firstRun.askName")} placeholder={t("firstRun.askPlaceholder")} value={wish} onChange={(e) => onWish(e.target.value)} autoFocus={window.matchMedia?.("(pointer: fine)").matches} />
    </>
  )
}
