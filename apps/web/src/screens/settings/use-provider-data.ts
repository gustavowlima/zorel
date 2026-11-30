// Everything Settings › Providers reads: accounts (looked at again while a sign-in is open), keys, CLIs, models, agents.
import { useState } from "react"
import { engine } from "../../engine.ts"
import { usePollUntil } from "../../state/poll.ts"
import { useResource, type Resource } from "../../state/resource.ts"
import type { CliModel } from "./cli.tsx"
import type { CliState } from "./types.ts"

export const dataOf = <T,>(r: Resource<T>): T | null => (r.kind === "ready" ? r.data : null)

export function useProviderData() {
  const accounts = useResource(() => engine.settings.accounts(), [])
  const keys = useResource(() => engine.settings.keys(), [])
  const models = useResource(() => engine.settings.models(), [])
  const agents = useResource(() => engine.agents.list(), ["agents"])
  const clis = useResource(() => engine.settings.clis(), [])
  // "Check for updates" asks the engine to look again (clis(true)); its answer wins until the next load.
  const [checked, setClis] = useState<readonly CliState[] | null>(null)
  const loadClis = () => {
    setClis(null)
    clis.reload()
  }

  // While a sign-in is open the accounts are read again every 2 s: the browser finishes it and the row turns signed in by itself.
  const signingIn = accounts.state.kind === "ready" && accounts.state.data.some((a) => a.loggingIn)
  usePollUntil(signingIn, accounts.reload, false)

  const reloadAll = () => {
    accounts.reload()
    keys.reload()
    models.reload()
    loadClis()
  }
  const cli: CliModel = { clis: checked ?? dataOf(clis.state), failed: clis.state.kind === "failed", reload: loadClis, setClis }
  return { accounts, keys, models, agents, cli, reloadAll }
}
export type ProviderData = ReturnType<typeof useProviderData>
