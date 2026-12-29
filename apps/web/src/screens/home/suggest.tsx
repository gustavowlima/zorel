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
import { chatTitle } from "../../shell/labels"
import { paths } from "../../shell/navigation"
import { askFirst } from "./resume"

/** A suggestion either fills the box (`text`) or goes somewhere (`to`). */
export interface Idea { id: string; label: string; icon: ReactNode; detail?: string; text?: string; to?: string }

const GENERAL = [
  { key: "home.start.summarize", prompt: "home.suggestions.summaryPrompt", icon: DocumentIcon },
  { key: "home.start.message", prompt: "home.suggestions.messagePrompt", icon: Mail },
  { key: "home.start.research", prompt: "home.suggestions.researchPrompt", icon: Search }
] as const

export interface Facts {
  /** The agents to offer: not the one that already answers. */
  agents: readonly Agent[]
  chats: readonly Chat[]
  meeting?: { title: string; start: number }
  brief?: Today
  failed?: Chat | undefined
  latest?: Chat | undefined
  artifact?: ArtifactMeta
}

export function suggestionsFor({ agents, chats, meeting, brief, artifact, failed, latest }: Facts): Idea[] {
  const ideas: Idea[] = []
  if (failed) ideas.push({ id: "failed", label: t("home.suggestions.failedChat"), detail: chatTitle(failed), icon: <Clock size={16} aria-hidden />, to: paths.chat(failed.id) })
  if (meeting) {
    const when = new Intl.DateTimeFormat(locale(), { weekday: "long", hour: "numeric", minute: "2-digit" }).format(meeting.start)
    ideas.push({ id: "meeting", label: t("home.start.agenda", { title: meeting.title }), detail: when, icon: <Calendar size={20} aria-hidden />, text: t("home.start.agendaText", { title: meeting.title, when }) })
  }
  if (brief && brief.needs.length + brief.found.length > 0) ideas.push({ id: "changed", label: t("home.suggestions.changed"), icon: <Clock size={16} aria-hidden />, text: t("home.suggestions.changedText") })
  if (artifact) ideas.push({ id: "artifact", label: t("home.suggestions.improve", { title: shownOf(artifact) }), icon: <DocumentIcon size={16} aria-hidden />, text: t("home.suggestions.improveText", { title: shownOf(artifact) }) })
  for (const a of askFirst(agents, chats, 1)) ideas.push({ id: `ask-${a.id}`, label: t("home.start.askAgent", { name: a.name }), icon: <AgentFace name={a.name} color={a.color} position={0} size={16} />, text: `@${a.name} ` })
  if (!ideas.length && latest) ideas.push({ id: "resume", label: t("home.suggestions.resumeChat", { title: chatTitle(latest) }), icon: <Clock size={16} aria-hidden />, to: paths.chat(latest.id) })
  if (ideas.length) return ideas
  for (const { key, prompt, icon: Icon } of GENERAL) {
    ideas.push({ id: key, label: t(key), icon: <Icon size={16} aria-hidden />, detail: t(prompt), text: t(prompt) })
  }
  return ideas
}
