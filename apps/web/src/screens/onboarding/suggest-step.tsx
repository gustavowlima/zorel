// Suggestions (spec 030): a small "Tasks > Today" over the card that says what it reads, when and who sees it.
import { t } from "@zorel/i18n"
import { Calendar, Success, Clock, Mail, Plug, Shield } from "@zorel/icons"
import { Head } from "./hello-step"
import { cx } from "@zorel/ui"
import { BODY, CardRows, Hero, MOCK, MockChip, Row, Tile } from "./rows"

export function SuggestStep() {
  const line = (icon: React.ReactNode, text: string, action: string, primary: boolean) => (
    <div className="flex items-center gap-2 px-3 py-1.5 [&_svg]:text-fg-muted">{icon}<span className="min-w-0 flex-1">{text}</span><MockChip primary={primary}>{action}</MockChip></div>
  )
  return (
    <>
      <Hero>
        <div className={cx(MOCK, "h-auto bg-surface text-small")} aria-hidden>
          <div className="flex justify-between border-b border-border px-3 py-1 text-fg-secondary"><b>{t("suggest.mock.head")}</b><span>{t("suggest.mock.meta")}</span></div>
          {line(<Mail size={16} />, t("suggest.mock.a"), t("suggest.mock.start"), true)}
          {line(<Calendar size={16} />, t("suggest.mock.b"), t("suggest.mock.hide"), false)}
          {line(<Success size={16} />, t("suggest.mock.c"), t("suggest.mock.hide"), false)}
        </div>
      </Hero>
      <Head title={t("suggest.title")} lede={t("suggest.lede")} />
      <div className={BODY}>
        <CardRows>
          <Row tile={<Tile><Plug size={16} /></Tile>} title={t("suggest.reads.title")} hint={t("suggest.reads.hint")} />
          <Row tile={<Tile><Clock size={16} /></Tile>} title={t("suggest.when.title")} hint={t("suggest.when.hint")} />
          <Row tile={<Tile><Shield size={16} /></Tile>} title={t("suggest.only.title")} hint={t("suggest.only.hint")} />
        </CardRows>
      </div>
    </>
  )
}
