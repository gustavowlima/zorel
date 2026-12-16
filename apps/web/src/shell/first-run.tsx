// Home on a workspace with no agent yet opens the first-run guide, until it is finished or skipped in this browser. Only Home
// does: the guide's own ways out (the providers, an invitation) stay open.
import type { ReactNode } from "react"
import { Navigate } from "react-router"
import { firstRunDone } from "../screens/onboarding/prefs"
import { useShell } from "./store"

export function FirstRun({ children }: { children: ReactNode }) {
  const { loaded, agents } = useShell()
  return loaded && !agents.some((a) => !a.builtin) && !firstRunDone() ? <Navigate to="/onboarding" replace /> : children
}
