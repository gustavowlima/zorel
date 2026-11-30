// Suggestions (spec 030): a small "Tasks > Today" over the card that says what it reads, when and who sees it.
import { t } from "@zorel/i18n"
import { Calendar, CircleCheck, Clock, Mail, Plug, Shield } from "lucide-react"
import { Head } from "./hello-step"
import { CardRows, Row, Tile } from "./rows"

export function SuggestStep() {
  const line = (icon: React.ReactNode, text: string, action: string, primary: boolean) => (
    <div className="zr-onb-mock-row">{icon}<span className="zr-onb-grow">{text}</span><i className={primary ? "zr-onb-mock-primary" : undefined}>{action}</i></div>
  )
  return (
    <>
      <div className="zr-onb-hero">
        <div className="zr-onb-mock zr-onb-mock-list" aria-hidden>
          <div className="zr-onb-mock-bar"><b>{t("suggest.mock.head")}</b><span>{t("suggest.mock.meta")}</span></div>
          {line(<Mail size={13} />, t("suggest.mock.a"), t("suggest.mock.start"), true)}
          {line(<Calendar size={13} />, t("suggest.mock.b"), t("suggest.mock.hide"), false)}
          {line(<CircleCheck size={13} />, t("suggest.mock.c"), t("suggest.mock.hide"), false)}
        </div>
      </div>
      <Head title={t("suggest.title")} lede={t("suggest.lede")} />
      <div className="zr-onb-body">
        <CardRows>
          <Row tile={<Tile><Plug size={16} /></Tile>} title={t("suggest.reads.title")} hint={t("suggest.reads.hint")} />
          <Row tile={<Tile><Clock size={16} /></Tile>} title={t("suggest.when.title")} hint={t("suggest.when.hint")} />
          <Row tile={<Tile><Shield size={16} /></Tile>} title={t("suggest.only.title")} hint={t("suggest.only.hint")} />
        </CardRows>
      </div>
    </>
  )
}
