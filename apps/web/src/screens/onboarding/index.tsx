// The first run (spec 015; the owner's approved prototype "Primeira vez no Zorel"): one question per screen, Enter going on
// everywhere. Hello (what should I call you; or an invite to a team), Scan (what this computer already has, found live: the AIs'
// sign-ins and local models), Ask (what do you want off your plate: the first agent assembles itself beside the words, from the
// keyword table in rules.ts, no model call), Trust (how much it may do without asking), Permissions, Suggestions. Finishing
// makes the first project (when a work folder was chosen) and the agent, names the person and shows the ready screen.
// Back is on every step after the first; Skip leaves with no agent made. A step slides in from the side it was reached from
// (transform only, and not at all under reduced motion).
import { EngineError } from "@zorel/client"
import type { Agent } from "@zorel/client"
import { t } from "@zorel/i18n"
import { Button, HUES, cx } from "@zorel/ui"
import { useEffect, useMemo, useRef, useState } from "react"
import { useNavigate } from "react-router"
import { newAgentHref } from "../agents/new-agent/new-agent-host"
import { engine } from "../../engine"
import { platform } from "../../platform"
import { AskStep, type FirstAgent } from "./ask-step"
import { Footer, Island } from "./chrome"
import { HelloStep } from "./hello-step"
import { OrbitBackdrop } from "./orbit"
import { NO_PERMS, ACCESSIBILITY_PAGE, PermsStep, type Perms } from "./perms-step"
import { personName, saveFirstRunDone, saveOpenAtLogin, savePersonName } from "./prefs"
import { Ready } from "./ready"
import { SCROLL } from "./rows"
import { DEFAULT_TRUST, FALLBACK_MODEL, GENERAL, STEPS, TEMPLATES, builderModel, canAdvance, folderName, nextStep, prevStep, primary, takesKeys, templateFor, trustAfterKey, type CliId, type Move, type Step, type Trust } from "./rules"
import { ScanStep } from "./scan-step"
import { SuggestStep } from "./suggest-step"
import { TrustStep } from "./trust-step"
import { useScan } from "./use-scan"
import "./onboarding.css"

/** The first run covers the whole window on the black frame; it takes the keys on the steps without a field. */
const ONB = "fixed inset-0 z-10 flex flex-col items-center overflow-hidden bg-frame outline-none"

/** How long "Copied" stays on its button. */
export const COPIED_MS = 1200
/** The command Gemini's CLI runs in a terminal once (the first run copies it). */
const AGY = "agy"

const openUrl = (url: string) => window.open(url, "_blank", "noopener")

/** Why an install failed: the engine's reason (its error's `message`), else "Couldn't install {name}.". */
export function installFailed(error: unknown, name: string): string {
  const message = error instanceof EngineError && typeof error.body === "object" && error.body !== null ? (error.body as { message?: unknown }).message : undefined
  return typeof message === "string" ? message : t("providers.installFailed", { name })
}

export default function Onboarding() {
  const navigate = useNavigate()
  const [step, setStep] = useState<Step>("hello")
  const [dir, setDir] = useState(1)
  const [visits, setVisits] = useState(0)
  const [name, setName] = useState(personName)
  const [invite, setInvite] = useState("")
  const [first, setFirst] = useState<FirstAgent>({ picked: null, wish: "", name: "", hue: null })
  const wish = first.wish
  const [level, setLevel] = useState<Trust>(DEFAULT_TRUST)
  const [perms, setPerms] = useState<Perms>({ ...NO_PERMS, login: platform.supports("openAtLogin") })
  const [installing, setInstalling] = useState<ReadonlySet<CliId>>(new Set())
  const [links, setLinks] = useState<Record<string, string>>({})
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<Agent | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const scan = useScan(installing.size > 0)
  const template = useMemo(() => TEMPLATES.find((tpl) => tpl.key === first.picked) ?? templateFor(first.wish), [first.picked, first.wish])
  const aiReady = scan.data !== null && builderModel(scan.data.models) !== null
  const allowed = canAdvance(step, { aiReady, template })

  // The steps without a field take the keys on the page itself.
  useEffect(() => {
    if (takesKeys(step)) root.current?.focus()
  }, [step])

  const go = (to: Step) => {
    if (busy || to === step) return
    setDir(STEPS.indexOf(to) > STEPS.indexOf(step) ? 1 : -1)
    setStep(to)
    setVisits((n) => n + 1)
  }

  /** "Enter Zorel": the person's name, the first project, the agent, the answer to suggestions; then the ready screen. */
  const finish = async (suggestions: boolean | null) => {
    if (busy) return
    setBusy(true)
    setError(null)
    savePersonName(name.trim())
    try {
      const folder = perms.folder.trim()
      const project = folder === "" ? null : await engine.onboarding.createProject({ name: folderName(folder), brief: "", path: folder })
      const chosen = template ?? GENERAL
      const agent = await engine.onboarding.createAgent({
        name: first.name.trim() || chosen.name,
        title: t(`firstRun.agents.${chosen.key}.role` as "firstRun.agents.code.role"),
        description: "",
        // The general assistant also gets the person's own words: they are what it is for.
        instructions: chosen === GENERAL && wish.trim() !== "" ? `${chosen.instructions}\n\nWhat I want from you: ${wish.trim()}` : chosen.instructions,
        model: (scan.data && builderModel(scan.data.models)) ?? FALLBACK_MODEL,
        accountId: null,
        effort: null,
        access: level,
        // The hue it was drawn in here, so Home and every other screen show the same agent.
        color: HUES[first.hue ?? chosen.tone] ?? null
      })
      // Spec 041: an agent works only where it was added; the first one joins the first project's crew. Without a
      // project, the first message on Home opens a channel with it.
      if (project) await engine.projects.update(project.id, { agentIds: [agent.id] })
      if (suggestions !== null) {
        try {
          await engine.onboarding.setSuggestions(suggestions)
        } catch (failure) {
          console.error("suggestions setting:", failure)
        }
      }
      saveOpenAtLogin(perms.login)
      saveFirstRunDone()
      setDone(agent)
    } catch (failure) {
      console.error("first run:", failure)
      setError(t("common.loadFailed"))
    } finally {
      setBusy(false)
    }
  }

  const advance = () => {
    if (busy || !allowed) return
    const next = nextStep(step)
    if (next) go(next)
    else void finish(null)
  }
  const run = (move: Move) => {
    if (move.kind === "advance") advance()
    else if (move.kind === "later") {
      setPerms({ ...NO_PERMS })
      if (!busy) go(nextStep(step)!)
    } else if (!busy) void finish(move.enabled)
  }
  const back = () => {
    const prev = prevStep(step)
    if (prev) go(prev)
  }
  /** "Skip" on any step: no agent is made, and the first run is not shown again. A name typed so far is kept. */
  const skip = () => {
    if (busy) return
    if (name.trim() !== "") savePersonName(name.trim())
    saveFirstRunDone()
    navigate("/")
  }

  const install = async (cli: CliId, label: string) => {
    setInstalling((now) => new Set(now).add(cli))
    setError(null)
    try {
      await engine.onboarding.install(cli)
    } catch (failure) {
      setError(installFailed(failure, label))
    }
    setInstalling((now) => {
      const next = new Set(now)
      next.delete(cli)
      return next
    })
    scan.reload()
  }
  /** Starts a sign-in. Its page opens once, and the link is kept so that it can be opened again while it waits. */
  const signIn = async (provider: "claude" | "codex", accountId: string) => {
    setError(null)
    try {
      const started = await engine.onboarding.signIn(accountId)
      if (started.url) {
        setLinks((old) => ({ ...old, [provider]: started.url! }))
        openUrl(started.url)
      }
    } catch (failure) {
      console.error("sign-in:", failure)
      setError(t("accounts.busy"))
    }
    scan.reload()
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
  const allowNotices = async () => {
    setPerms((p) => ({ ...p, notifications: true }))
    try {
      if (typeof Notification !== "undefined" && (await Notification.requestPermission()) === "granted") new Notification(t("firstRun.permNotifyTitle"), { body: t("firstRun.permNotifyBody") })
    } catch (failure) {
      console.error("notification:", failure)
    }
  }

  /** Keys on the steps without a field: Enter goes on; on Trust, ←/→ move the level. A control that has its own Enter keeps it. */
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!takesKeys(step) || busy) return
    const target = e.target as HTMLElement
    if (e.key === "Enter") {
      if (target !== e.currentTarget && target.closest("button:not([role=radio]), a, input, textarea, select, [role=switch]")) return
      e.preventDefault()
      run(primary(step).move)
    } else if (step === "trust" && target === e.currentTarget && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault()
      setLevel((l) => trustAfterKey(l, e.key))
    }
  }

  if (done) {
    return (
      <div className={ONB} data-onboarding data-dir="1">
        <OrbitBackdrop step="ready" />
        <Island at={STEPS.length} ready />
        <Ready agent={done} person={name.trim()} position={0} onStart={() => navigate(`/?agent=${encodeURIComponent(done.id)}${wish.trim() === "" ? "" : `&draft=${encodeURIComponent(wish.trim())}`}`)} onMore={() => navigate(newAgentHref())} />
      </div>
    )
  }

  const at = STEPS.indexOf(step)
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a focus-scoped key handler for the step shortcuts (Enter, Escape); the controls inside are what the person operates.
    <div className={ONB} data-onboarding ref={root} tabIndex={-1} onKeyDown={onKeyDown} style={{ "--zr-onb-dir": dir } as React.CSSProperties}>
      <OrbitBackdrop step={step} />
      <Island at={at} />
      <div className="absolute top-4.5 right-6 z-5"><Button variant="ghost" size="sm" isDisabled={busy} onPress={skip}>{t("firstRun.skip")}</Button></div>
      <div className={cx("zr-onb-slide", SCROLL)} key={visits}>
        {step === "hello" && <HelloStep name={name} onName={setName} invite={invite} onInvite={setInvite} onUseInvite={() => invite.trim() !== "" && navigate(`/settings/places?invite=${encodeURIComponent(invite.trim())}`)} onEnter={advance} />}
        {step === "scan" && (
          <ScanStep
            name={name.trim()}
            scan={scan.data}
            installing={installing}
            links={links}
            copied={copied}
            error={error}
            onInstall={(cli, label) => void install(cli, label)}
            onSignIn={(provider, id) => void signIn(provider, id)}
            onOpenLink={openUrl}
            onCopy={() => void copyAgy()}
            onAgain={scan.reload}
            onApiKey={() => navigate("/settings/providers")}
          />
        )}
        {step === "ask" && <AskStep value={first} onChange={setFirst} template={template} onEnter={advance} onOnlyZorel={skip} />}
        {step === "trust" && <TrustStep template={template} level={level} onLevel={setLevel} />}
        {step === "perms" && <PermsStep perms={perms} onPerms={setPerms} agentName={template?.name ?? ""} onAllowNotices={() => void allowNotices()} onOpenAccessibility={() => openUrl(ACCESSIBILITY_PAGE)} />}
        {step === "suggest" && <SuggestStep />}
      </div>
      {error && step !== "scan" && <p className="absolute inset-x-0 bottom-24 m-0 text-center text-danger" role="alert">{error}</p>}
      <Footer step={step} busy={busy} canContinue={allowed} onBack={back} onMove={run} />
    </div>
  )
}
