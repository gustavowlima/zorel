// What a screen hands the New agent modal when it opens it for a task already written (Home): the text to draft from, and
// the way back with the agents made. Kept in memory only, never in the address.
export interface AgentRequest {
  text: string
  hasFiles: boolean
  /** Where the modal opens; by default the draft when there is text, else the catalog. */
  start?: "browse" | "scratch"
  onDone: (agentIds: readonly string[]) => void
}

let pending: AgentRequest | null = null

/** Set on every opening (null when there is none), so a later opening never picks up an old request. */
export const offerRequest = (request: AgentRequest | null) => {
  pending = request
}
export const takeRequest = () => {
  const taken = pending
  pending = null
  return taken
}
