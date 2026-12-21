// The Do zero draft (spec 042): one explicit call to POST /api/agents/draft per Fill in / Redo. Stateless on the server:
// the previous reply and the person's own fields (`locked`) go with each call. Stop drops the reply on its way (the
// client has no abort; a later reply of a stopped call is ignored).
import { useRef, useState } from "react"
import type { DraftedAgent, DraftLocked } from "@zorel/client"
import { draftFailureMessage } from "../../../state/model-failure"
import { engine } from "../../../engine"

export type DraftPhase = "idle" | "drafting" | "error"

export function useDraft(onReply: (agents: readonly DraftedAgent[]) => void) {
  const [phase, setPhase] = useState<DraftPhase>("idle")
  const [errorMessage, setErrorMessage] = useState("")
  const [previous, setPrevious] = useState<DraftedAgent[]>([])
  const call = useRef(0)

  const run = (input: { request: string; model: string; projectId: string | null; locked: DraftLocked | undefined }) => {
    const mine = ++call.current
    setErrorMessage("")
    setPhase("drafting")
    engine.agents
      .draft({
        request: input.request,
        model: input.model,
        projectId: input.projectId,
        ...(previous.length > 0 ? { previous: previous.map(({ effort: _effort, ...agent }) => agent) } : {}),
        ...(input.locked ? { locked: input.locked } : {})
      })
      .then(
        ({ agents }) => {
          if (mine !== call.current) return
          const first = agents[0]
          if (!first) return setPhase("error")
          setPrevious([...agents])
          setPhase("idle")
          onReply(agents)
        },
        (error: unknown) => {
          if (mine !== call.current) return
          setErrorMessage(draftFailureMessage(error, ""))
          setPhase("error")
        }
      )
  }
  const stop = () => {
    call.current++
    setPhase("idle")
  }
  const reset = () => { stop(); setPrevious([]) }
  return { phase, errorMessage, reset, drafted: previous.length > 0, run, stop }
}
