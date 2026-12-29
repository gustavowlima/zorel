// Where the New agent modal opens (spec 042): on any screen, in place, from `?newAgent=` on the current address. The value is
// the place it was opened from ("project:<id>", "chat:<id>") or "1" (no place). Closing takes the parameter away.
import { useRef } from "react"
import { useSearchParams } from "react-router"
import { chatTitle } from "../../../shell/labels"
import { useShell } from "../../../shell/store"
import { NewAgentDialog, type Place } from "./new-agent-dialog"
import { offerRequest, takeRequest, type AgentRequest } from "./request"

const PARAM = "newAgent"
type PlaceRef = { kind: Place["kind"]; id: string }

const placeValue = (place?: PlaceRef | null) => (place ? `${place.kind}:${place.id}` : "1")

/** The address that opens the modal on the Agents page (palette, onboarding). */
export const newAgentHref = (place?: PlaceRef | null) => `/agents?${PARAM}=${encodeURIComponent(placeValue(place))}`

/** Opens the modal over the current screen; `request` when it was opened for a task already written. */
export function useOpenNewAgent() {
  const [params, setParams] = useSearchParams()
  return (place?: PlaceRef | null, request?: AgentRequest) => {
    offerRequest(request ?? null)
    const next = new URLSearchParams(params)
    next.set(PARAM, placeValue(place))
    setParams(next)
  }
}

export function NewAgentHost() {
  const [params, setParams] = useSearchParams()
  const { chats, projects, reloadProjects } = useShell()
  const request = useRef<AgentRequest | null>(null)
  const current = params.get(PARAM)
  // The dialog stays mounted after the parameter goes, so its exit animation plays; each opening is a fresh dialog (its own key).
  const last = useRef<string | null>(null)
  const wasOpen = useRef(false)
  const opening = useRef(0)
  if (current !== null && !wasOpen.current) {
    opening.current += 1
    request.current = takeRequest()
  }
  wasOpen.current = current !== null
  if (current !== null) last.current = current
  const raw = last.current
  if (raw === null) return null
  const [kind, id = ""] = raw.split(/:(.*)/s)
  const chat = kind === "chat" ? chats.find((c) => c.id === id) : undefined
  const project = kind === "project" ? projects.find((p) => p.id === id) : undefined
  const place: Place | null = chat ? { kind: "chat", id, name: `# ${chatTitle(chat)}` } : project ? { kind: "project", id, name: project.name } : null
  const close = () => {
    const next = new URLSearchParams(params)
    next.delete(PARAM)
    setParams(next, { replace: true })
  }
  const asked = request.current
  // Back to the screen that asked, with who was made picked. Nothing is sent from here.
  const back = asked && ((agentIds: readonly string[]) => {
    const next = new URLSearchParams(params)
    next.delete(PARAM)
    if (agentIds.length > 0) next.set("agent", agentIds.join(","))
    setParams(next, { replace: true })
    reloadProjects()
    asked.onDone(agentIds)
  })
  return <NewAgentDialog key={opening.current} isOpen={current !== null} place={place} onClose={close} {...(asked && back ? { request: { ...asked, onDone: back } } : {})} />
}
