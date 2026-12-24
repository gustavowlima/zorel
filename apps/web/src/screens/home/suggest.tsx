// The suggestions under the box and its pickers: each comes from what is happening or what the person did (a meeting soon,
// news from the routines, the artifact touched last, the agent used last). A person with no history yet gets
// the general ideas, so the first run is never empty.
import { locale, t } from "@zorel/i18n"
import { Calendar, DocumentIcon, Clock, Mail, Search } from "@zorel/icons"
import type { ArtifactMeta } from "@zorel/client"
import { AgentFace } from "@zorel/ui"
import type { ReactNode } from "react"
import { shownOf } from "../../artifacts/shared/shown-title"
import type { Agent, Chat, Today } from "../../shell/types"
import { m } from "./messages"
import { askFirst } from "./resume"

/** A suggestion: what it does (`label`), what to say or expect (`detail`) and the words it puts in the box (`text`). */
export interface Idea { id: string; label: string; detail?: string; icon: ReactNode; text: string }

const GENERAL = [
  { key: "home.start.summarize", detail: "summarizeHint", text: "summarizeText", icon: DocumentIcon },
  { key: "home.start.message", detail: "messageHint", text: "messageText", icon: Mail },
  { key: "home.start.research", detail: "researchHint", text: "researchText", icon: Search }
] as const

const MAX = 5

export interface Facts {
  /** The agents to offer: not the one that already answers. */
  agents: readonly Agent[]
  chats: readonly Chat[]
  meeting?: { title: string; start: number }
  brief?: Today
  artifact?: ArtifactMeta
}

export function suggestionsFor({ agents, chats, meeting, brief, artifact }: Facts): Idea[] {
  const ideas: Idea[] = []
  if (meeting) {
    const when = new Intl.DateTimeFormat(locale(), { weekday: "long", hour: "numeric", minute: "2-digit" }).format(meeting.start)
    ideas.push({ id: "meeting", label: t("home.start.agenda", { title: meeting.title }), detail: when, icon: <Calendar size={20} aria-hidden />, text: t("home.start.agendaText", { title: meeting.title, when }) })
  }
  if (brief && brief.needs.length + brief.found.length > 0) ideas.push({ id: "changed", label: t("home.suggestions.changed"), icon: <Clock size={20} aria-hidden />, text: t("home.suggestions.changedText") })
  if (artifact) ideas.push({ id: "artifact", label: t("home.suggestions.improve", { title: shownOf(artifact) }), icon: <DocumentIcon size={20} aria-hidden />, text: t("home.suggestions.improveText", { title: shownOf(artifact) }) })
  for (const a of askFirst(agents, chats, 1)) ideas.push({ id: `ask-${a.id}`, label: t("home.start.askAgent", { name: a.name }), detail: a.title || undefined, icon: <AgentFace name={a.name} color={a.color} position={0} size={28} />, text: `@${a.name} ` })
  if (ideas.length === 0) return GENERAL.map(({ key, detail, text, icon: Icon }) => ({ id: key, label: t(key), detail: m(detail), icon: <Icon size={20} aria-hidden />, text: m(text) }))
  return ideas.slice(0, MAX)
}
