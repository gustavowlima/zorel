// The suggestions under the box: each comes from what is happening or what the person did (a meeting soon, something
// waiting, news from the routines, the artifact touched last, the agent used last). A person with no history yet gets
// the general ideas, so the first run is never empty.
import { locale, t } from "@zorel/i18n"
import { Calendar, DocumentIcon, Clock, ListCheck, Mail, Search } from "@zorel/icons"
import type { ArtifactMeta } from "@zorel/client"
import { AgentFace, Button } from "@zorel/ui"
import type { ReactNode } from "react"
import { shownOf } from "../../artifacts/shared/shown-title"
import { agentName } from "../../shell/labels"
import { paths } from "../../shell/navigation"
import { approvalTitle } from "../../shell/rules"
import type { Agent, Approval, Chat, Today } from "../../shell/types"
import { Section } from "./section"
import { askFirst } from "./resume"

/** A suggestion either fills the box (`text`) or goes somewhere (`to`). */
export interface Idea { id: string; label: string; icon: ReactNode; text?: string; to?: string }

const GENERAL = [
  { key: "home.start.summarize", icon: DocumentIcon },
  { key: "home.start.message", icon: Mail },
  { key: "home.start.research", icon: Search }
] as const

const MAX = 5

export interface Facts {
  agents: readonly Agent[]
  chats: readonly Chat[]
  meeting?: { title: string; start: number }
  approvals: readonly Approval[]
  brief?: Today
  artifact?: ArtifactMeta
}

export function suggestionsFor({ agents, chats, meeting, approvals, brief, artifact }: Facts): Idea[] {
  const ideas: Idea[] = []
  if (meeting) {
    const when = new Intl.DateTimeFormat(locale(), { weekday: "long", hour: "numeric", minute: "2-digit" }).format(meeting.start)
    ideas.push({ id: "meeting", label: t("home.start.agenda", { title: meeting.title }), icon: <Calendar size={16} aria-hidden />, text: t("home.start.agendaText", { title: meeting.title, when }) })
  }
  const waiting = approvals[0]
  if (waiting) ideas.push({ id: "waiting", label: t("home.suggestions.review", { title: approvalTitle(waiting, agentName(agents, waiting.agentId)) }), icon: <ListCheck size={16} aria-hidden />, to: paths.inbox })
  if (brief && brief.needs.length + brief.found.length > 0) ideas.push({ id: "changed", label: t("home.suggestions.changed"), icon: <Clock size={16} aria-hidden />, text: t("home.suggestions.changedText") })
  if (artifact) ideas.push({ id: "artifact", label: t("home.suggestions.improve", { title: shownOf(artifact) }), icon: <DocumentIcon size={16} aria-hidden />, text: t("home.suggestions.improveText", { title: shownOf(artifact) }) })
  for (const a of askFirst(agents, chats, 1)) ideas.push({ id: `ask-${a.id}`, label: t("home.start.askAgent", { name: a.name }), icon: <AgentFace name={a.name} color={a.color} position={0} size={16} />, text: `@${a.name} ` })
  if (ideas.length === 0) return GENERAL.map(({ key, icon: Icon }) => ({ id: key, label: t(key), icon: <Icon size={16} aria-hidden />, text: t(key) }))
  return ideas.slice(0, MAX)
}

export function Suggestions({ ideas, onIdea }: { ideas: readonly Idea[]; onIdea: (idea: Idea) => void }) {
  return (
    <Section title={t("home.suggestions.title")}>
      <div className="flex flex-wrap gap-2">
        {ideas.map((idea) => (
          <Button key={idea.id} size="xs" onPress={() => onIdea(idea)}>
            {idea.icon} {idea.label}
          </Button>
        ))}
      </div>
    </Section>
  )
}
