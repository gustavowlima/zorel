// Deciding a request from this phone: approving asks its lock first, then it goes signed (pending.tsx). What went wrong comes back
// in words; `gone`: someone else decided it or it expired.
import type { AgentOverride, Approval } from "@zorel/contracts/events"
import { t } from "@zorel/i18n"
import { useState } from "react"
import { confirmIdentity } from "./biometric"
import { useLink } from "./link"
import { usePending } from "./pending"
import { agentName } from "./view"

const PROBLEM = { lock: "mobile.pending.lockFailed", noLock: "mobile.pending.noLock", offline: "mobile.pending.offline", gone: "mobile.pending.gone" } as const

export function useDecision(a: Approval, onDone?: () => void) {
  const { agents, report } = useLink()
  const { decide, toast } = usePending()
  const [busy, setBusy] = useState<"approved" | "denied" | undefined>(undefined)
  const [problem, setProblem] = useState<keyof typeof PROBLEM | undefined>(undefined)
  const name = agentName(agents, a.agentId)
  const send = async (outcome: "approved" | "denied", overrides?: ReadonlyArray<AgentOverride>) => {
    setBusy(outcome)
    setProblem(undefined)
    try {
      if (outcome === "approved") {
        const confirmed = await confirmIdentity(t("mobile.pending.confirmPrompt", { name }), t("mobile.cancel")).catch(() => "failed" as const)
        if (confirmed !== "ok") return setProblem(confirmed === "none" ? "noLock" : "lock")
      }
      if ((await decide(a, outcome, { overrides })) === "gone") return setProblem("gone")
      onDone?.()
      toast(t(outcome === "approved" ? "mobile.pending.approvedToast" : "mobile.pending.deniedToast", { name }), a.chatId)
    } catch (e) {
      report(e)
      setProblem("offline")
    } finally {
      setBusy(undefined)
    }
  }
  return { send, busy, problem: problem && t(PROBLEM[problem]), gone: problem === "gone", retry: problem === "offline" }
}
