// The AIs' step, behind the screen: what this computer has (use-scan.ts) and what the person does about it (install a CLI, sign
// in, copy Gemini's command). The stage reads it too, so it lives above the step.
import { EngineError } from "@zorel/client"
import { t } from "@zorel/i18n"
import { useState } from "react"
import { engine } from "../../engine"
import type { CliId } from "./rules"
import { useScan } from "./use-scan"

/** How long "Copied" stays on its button. */
const COPIED_MS = 1200
/** The command Gemini's CLI runs in a terminal once (the first run copies it). */
const AGY = "agy"

export const openUrl = (url: string) => window.open(url, "_blank", "noopener")

/** Why an install failed: the engine's reason (its error's `message`), else "Couldn't install {name}.". */
export function installFailed(error: unknown, name: string): string {
  const message = error instanceof EngineError && typeof error.body === "object" && error.body !== null ? (error.body as { message?: unknown }).message : undefined
  return typeof message === "string" ? message : t("providers.installFailed", { name })
}

export type Ais = ReturnType<typeof useAis>

export function useAis(onError: (message: string | null) => void) {
  const [installing, setInstalling] = useState<ReadonlySet<CliId>>(new Set())
  /** Each provider's sign-in page, as the engine gave it when the sign-in began (open again while it waits). */
  const [links, setLinks] = useState<Readonly<Record<string, string>>>({})
  const [signingIn, setSigningIn] = useState<{ provider: "claude" | "codex"; accountId: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const { data: scan, loaded, failed, reload } = useScan(installing.size > 0)

  const install = async (cli: CliId, label: string) => {
    setInstalling((now) => new Set(now).add(cli))
    onError(null)
    try {
      await engine.onboarding.install(cli)
    } catch (failure) {
      onError(installFailed(failure, label))
    }
    setInstalling((now) => new Set([...now].filter((id) => id !== cli)))
    reload()
  }

  /** Starts a sign-in. Its page opens once, and the link is kept so that it can be opened again while it waits. */
  const signIn = async (provider: "claude" | "codex", accountId: string) => {
    onError(null)
    try {
      const { url, output } = await engine.onboarding.signIn(accountId)
      // On a server the CLI waits for a code: its window shows what to do (asking again there returns this same sign-in).
      if (output !== undefined) setSigningIn({ provider, accountId })
      else if (url) {
        setLinks((old) => ({ ...old, [provider]: url }))
        openUrl(url)
      }
    } catch (failure) {
      console.error("sign-in:", failure)
      onError(t("accounts.busy"))
    }
    reload()
  }

  const copyAgy = async () => {
    try {
      await navigator.clipboard.writeText(AGY)
    } catch (failure) {
      console.error("clipboard:", failure)
      return
    }
    setCopied(true)
    setTimeout(() => setCopied(false), COPIED_MS)
  }

  return { scan, scanned: loaded || failed, failed, reload, installing, links, copied, install, signIn, signingIn, closeSignIn: () => setSigningIn(null), copyAgy }
}
