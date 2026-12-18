// What this computer already has: the accounts, the models and the CLIs, read when the first run opens and again while a
// sign-in or an install finishes (every 2 s; nothing runs when nothing waits).
import type { CliState, ModelInfo, ProviderAccount } from "@zorel/client"
import { useEffect } from "react"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"

export interface Scan {
  accounts: readonly ProviderAccount[]
  models: readonly ModelInfo[]
  /** null: the CLIs could not be read (yet). */
  cli: readonly CliState[] | null
}

export const POLL_MS = 2000

export function useScan(installing: boolean) {
  const { state, reload } = useResource<Scan>(async () => {
    const [accounts, models, cli] = await Promise.all([
      engine.onboarding.accounts(),
      engine.onboarding.models(),
      engine.onboarding.cli().catch((error: unknown) => {
        console.error("cli:", error)
        return null
      })
    ])
    return { accounts, models, cli }
  }, [])
  const data = state.kind === "ready" ? state.data : null
  const waiting = installing || (data?.accounts.some((a) => a.loggingIn) ?? false)
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(reload, POLL_MS)
    return () => clearInterval(timer)
  }, [waiting, reload])
  return { data, loaded: data !== null, failed: state.kind === "failed", reload }
}
