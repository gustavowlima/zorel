// Home on a workspace with no agent yet opens the first-run guide, until it is finished or skipped in this browser. Only Home
// does: the guide's own ways out (the providers, an invitation) stay open.
import type { ReactNode } from "react"
import { Navigate } from "react-router"
import { Failed, Loading } from "../components/loaded"
import { firstRunDone } from "../screens/onboarding/prefs"
import { useShell } from "./store"

// An agent of the person's, or a guide already over: Home opens at once. Until that is known Home is not drawn (it would show
// for a moment and then give way to the guide), but the screen always says something: loading, or why it can't tell yet.
export function FirstRun({ children }: { children: ReactNode }) {
  const { loaded, failed, agents, reload } = useShell()
  if (firstRunDone() || agents.some((a) => !a.builtin)) return children
  if (failed) return <Failed onRetry={reload} detail={failed} />
  if (!loaded) return <Loading />
  return <Navigate to="/onboarding" replace />
}
