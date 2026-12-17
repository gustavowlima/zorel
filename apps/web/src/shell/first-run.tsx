// Home on a workspace with no agent yet opens the first-run guide, until it is finished or skipped in this browser. Only Home
// does: the guide's own ways out (the providers, an invitation) stay open.
import type { ReactNode } from "react"
import { Navigate } from "react-router"
import { firstRunDone } from "../screens/onboarding/prefs"
import { useShell } from "./store"

// Until the lists arrive nothing is drawn: Home would show for a moment and then give way to the guide. Where the guide is
// already over there is nothing to wait for, and Home opens at once.
export function FirstRun({ children }: { children: ReactNode }) {
  const { loaded, agents } = useShell()
  if (firstRunDone()) return children
  if (!loaded) return null
  return agents.some((a) => !a.builtin) ? children : <Navigate to="/onboarding" replace />
}
