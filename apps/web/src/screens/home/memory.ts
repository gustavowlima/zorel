// The message written on Home and not sent yet, by project, so leaving the screen (to connect an AI, say) doesn't lose it.
// Memory only: it dies with the page, and signing in as someone else or switching workspace loads a new page.
import type { Draft } from "../chat/composer"

interface Retry {
  chatId: string
  clientId: string
  config: string
  attachments: string[]
}

const kept = new Map<string | null, { draft: Draft; retry?: Retry }>()
const same = (a: Draft, b: Draft) => a.text.trim() === b.text.trim() && a.files.length === b.files.length && a.files.every((file, i) => file === b.files[i])
export const isEmpty = (draft: Draft) => draft.text === "" && draft.files.length === 0
export const recall = (project: string | null): Draft => kept.get(project)?.draft ?? { text: "", files: [] }
export const remember = (project: string | null, draft: Draft) => {
  if (isEmpty(draft)) kept.delete(project)
  else {
    const saved = kept.get(project)
    if (saved && same(saved.draft, draft)) saved.draft = draft
    else kept.set(project, { draft })
  }
}
export const retryFor = (project: string | null, draft: Draft, config: string) => {
  const saved = kept.get(project)
  return saved?.retry?.config === config && same(saved.draft, draft) ? saved.retry : undefined
}
export const forgetChat = (id: string) => {
  for (const saved of kept.values()) if (saved.retry?.chatId === id) delete saved.retry
}
export const forgetAll = () => kept.clear()

/** The box on screen, by project: a failed send reaches it even when Home was left and opened again meanwhile. */
type Receive = (draft: Draft, reason: string) => void
const shown = new Map<string | null, Receive>()
export const onRecover = (project: string | null, receive: Receive) => {
  shown.set(project, receive)
  return () => {
    shown.delete(project)
  }
}
/** A request that wasn't sent goes back to its project, ahead of anything written there since. */
export const recover = (project: string | null, draft: Draft, reason: string, retry?: Retry) => {
  const since = recall(project)
  const back = { text: [draft.text, since.text].filter(Boolean).join("\n\n"), files: [...draft.files, ...since.files] }
  kept.set(project, retry && isEmpty(since) ? { draft: back, retry } : { draft: back })
  shown.get(project)?.(back, reason)
}
