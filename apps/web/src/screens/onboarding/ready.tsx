// The screen after the first run: the new agent arriving, what to know in three lines, and the two ways on.
import type { Agent } from "@zorel/client"
import { t } from "@zorel/i18n"
import { AgentFace, Button } from "@zorel/ui"
import { AtSign, Inbox, Search } from "lucide-react"
import { useShortcutLabel } from "../../shell/shortcuts"
import { Head } from "./hello-step"
import { CardRows } from "./rows"

/** "Call it with @duda in any chat": how a name is called in a message. */
export const handleOf = (name: string): string => name.toLowerCase().split(/\s+/).filter(Boolean).join("-")

export function Ready({ agent, person, position, onStart, onMore }: { agent: Pick<Agent, "name" | "color">; person: string; position: number; onStart: () => void; onMore: () => void }) {
  const keycap = useShortcutLabel()
  const handle = handleOf(agent.name)
  const tag = `@${handle}`
  const [before = "", after = ""] = t("firstRun.readyTipMention", { handle }).split(tag)
  const title = person === "" ? t("firstRun.readyHeadlineAnon", { name: agent.name }) : t("firstRun.readyHeadline", { name: agent.name, person })
  const line = (icon: React.ReactNode, content: React.ReactNode) => <div className="zr-onb-row"><span className="zr-onb-tile" aria-hidden>{icon}</span><span className="zr-onb-ready-line">{content}</span></div>
  return (
    <div className="zr-onb-ready">
      <div className="zr-onb-hero">
        <span className="zr-onb-arrival" aria-hidden>
          <i /><i />
          <AgentFace name={agent.name} color={agent.color} position={position} size={84} />
        </span>
      </div>
      <Head title={title} lede={t("firstRun.readyLedeNamed")} />
      <div className="zr-onb-body">
        <CardRows>
          {line(<AtSign size={16} />, <>{before}<code className="zr-onb-chip">{tag}</code>{after}</>)}
          {line(<Inbox size={16} />, t("firstRun.readyTipApprovals"))}
          {line(<Search size={16} />, <><kbd className="zr-onb-chip">{keycap("palette")}</kbd>{t("firstRun.readyTipSearch")}</>)}
        </CardRows>
      </div>
      <footer className="zr-onb-footer">
        <Button variant="ghost" size="sm" onPress={onMore}>{t("firstRun.readyMore")}</Button>
        <span className="zr-onb-grow" />
        <Button variant="primary" size="sm" onPress={onStart}>{t("firstRun.readyStart")}</Button>
      </footer>
    </div>
  )
}
