// The screen after the first run: the new agent arriving, what to know in three lines, and the two ways on.
import type { Agent } from "@zorel/client"
import { t } from "@zorel/i18n"
import { AgentFace, Button } from "@zorel/ui"
import { Mention, Inbox, Search } from "@zorel/icons"
import { useShortcutLabel } from "../../shell/shortcuts"
import { Head } from "./hello-step"
import { FooterBar } from "./chrome"
import { BODY, CHIP, CardRows, Hero, RowFrame, Tile } from "./rows"

/** "Call it with @duda in any chat": how a name is called in a message. */
export const handleOf = (name: string): string => name.toLowerCase().split(/\s+/).filter(Boolean).join("-")

export function Ready({ agent, person, position, onStart, onMore }: { agent: Pick<Agent, "name" | "color">; person: string; position: number; onStart: () => void; onMore: () => void }) {
  const keycap = useShortcutLabel()
  const handle = handleOf(agent.name)
  const tag = `@${handle}`
  const [before = "", after = ""] = t("firstRun.readyTipMention", { handle }).split(tag)
  const title = person === "" ? t("firstRun.readyHeadlineAnon", { name: agent.name }) : t("firstRun.readyHeadline", { name: agent.name, person })
  const line = (icon: React.ReactNode, content: React.ReactNode) => <RowFrame><Tile>{icon}</Tile><span className="flex flex-wrap items-center gap-1.5 text-fg-secondary">{content}</span></RowFrame>
  return (
    <div className="relative z-2 flex w-full flex-col items-center px-6 pt-24 pb-35">
      <Hero>
        <span className="relative inline-flex size-40 items-center justify-center rounded-full border border-border-strong" aria-hidden>
          <i className="zr-onb-ripple absolute inset-10 rounded-full border border-accent-line" /><i className="zr-onb-ripple absolute inset-10 rounded-full border border-accent-line" style={{ animationDelay: "1200ms" }} />
          <AgentFace name={agent.name} color={agent.color} position={position} size={84} />
        </span>
      </Hero>
      <Head title={title} lede={t("firstRun.readyLedeNamed")} />
      <div className={BODY}>
        <CardRows>
          {line(<Mention size={16} />, <>{before}<code className={CHIP}>{tag}</code>{after}</>)}
          {line(<Inbox size={16} />, t("firstRun.readyTipApprovals"))}
          {line(<Search size={16} />, <><kbd className={CHIP}>{keycap("palette")}</kbd>{t("firstRun.readyTipSearch")}</>)}
        </CardRows>
      </div>
      <FooterBar>
        <Button variant="ghost" size="sm" onPress={onMore}>{t("firstRun.readyMore")}</Button>
        <span className="min-w-0 flex-1" />
        <Button variant="primary" size="sm" onPress={onStart}>{t("firstRun.readyStart")}</Button>
      </FooterBar>
    </div>
  )
}
