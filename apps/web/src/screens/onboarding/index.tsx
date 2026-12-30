// The first run: one question per screen in a centred column (your name, your AIs, what to hand off, meet the agent), under one
// drawing that each answer builds (stage.tsx). Creating the agent lands on Home with it and the person's own words waiting in
// the box. What isn't needed here is asked where it matters: suggestions on Tasks, notices on the inbox, a work folder when a
// project is made. Each step is a form, so Enter goes on; Back is on every step after the first; Skip leaves with no agent.
import { t } from "@zorel/i18n"
import { Button, HUES, animates } from "@zorel/ui"
import { useEffect, useMemo, useRef, useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { AskStep } from "./ask-step"
import { Progress } from "./chrome"
import { HelloStep } from "./hello-step"
import { MeetStep, type Overrides } from "./meet-step"
import { m } from "./messages"
import { saveFirstRunDone } from "./prefs"
import { DEFAULT_TRUST, ENGINES, FALLBACK_MODEL, GENERAL, STEPS, builderModel, canAdvance, engineState, freeName, hasAnyAi, nextStep, prevStep, templateFor, type Engine, type Step } from "./rules"
import { ScanStep } from "./scan-step"
import { Stage, type Light } from "./stage"
import { useAis } from "./use-ais"
import { useProfile } from "./use-profile"
import "./onboarding.css"

/** How long a question takes to leave before the next one comes in (zr-onb-leave in onboarding.css). */
const LEAVE_MS = 240
export default function Onboarding() {
  const navigate = useNavigate()
  // `step` is the question on screen; `target` is where the drawing already heads while that question leaves.
  const [step, setStep] = useState<Step>("hello")
  const [target, setTarget] = useState<Step>("hello")
  const [dir, setDir] = useState(1)
  const { name, setName, save: saveName } = useProfile()
  const [wish, setWish] = useState("")
  const [set, setSet] = useState<Overrides>({ name: "", hue: null, trust: DEFAULT_TRUST })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const main = useRef<HTMLButtonElement>(null)
  const ais = useAis(setError)
  const { scan, scanned } = ais

  const person = name.trim()
  const agents = useResource(() => engine.agents.list(), ["agents"]).state
  const template = useMemo(() => {
    const found = templateFor(wish)
    return found && { ...found, name: freeName(found.name, agents.kind === "ready" ? agents.data.map((a) => a.name) : []) }
  }, [wish, agents])
  const agentName = set.name.trim() || template?.name || ""
  const allowed = canAdvance(step, { scanned, template })
  const lightOf = (id: Engine): Light => {
    if (id !== "local" && ais.installing.has(id)) return "wait"
    const state = ais.failed ? "missing" : engineState(id, scan)
    if (state === "ready") return "on"
    return state === "reading" || state === "signingIn" ? "wait" : "off"
  }
  const lights = Object.fromEntries(ENGINES.map((id) => [id, lightOf(id)])) as Record<Engine, Light>

  // Each step starts at its top: on a phone a tall one scrolls, and the next would open where the last one was left.
  const page = useRef<HTMLDivElement>(null)
  useEffect(() => {
    page.current?.scrollTo?.(0, 0)
  }, [step])

  // Where nothing has to be typed, the main button takes the focus as soon as it can be pressed, so Enter goes on there too.
  useEffect(() => {
    if ((step === "scan" && scanned) || step === "meet") main.current?.focus({ preventScroll: true })
  }, [step, scanned])

  useEffect(() => {
    if (target === step) return
    const timer = setTimeout(() => setStep(target), LEAVE_MS)
    return () => clearTimeout(timer)
  }, [target, step])

  const go = (to: Step | null) => {
    if (busy || !to || target !== step) return
    setDir(STEPS.indexOf(to) > STEPS.indexOf(step) ? 1 : -1)
    setError(null)
    setTarget(to)
    if (!animates()) setStep(to)
  }

  const finish = async () => {
    if (!template) return
    setBusy(true)
    setError(null)
    try {
      const agent = await engine.onboarding.createAgent({
        name: agentName,
        title: t(`firstRun.agents.${template.key}.role` as "firstRun.agents.code.role"),
        description: "",
        // The general assistant also gets the person's own words: they are what it is for.
        instructions: template.key === GENERAL.key && wish.trim() !== "" ? `${template.instructions}\n\nWhat I want from you: ${wish.trim()}` : template.instructions,
        model: (scan && builderModel(scan.models)) ?? FALLBACK_MODEL,
        accountId: null,
        effort: null,
        access: set.trust,
        // The hue it was drawn in here, so Home and every other screen show the same agent.
        color: HUES[set.hue ?? template.tone] ?? null
      })
      saveFirstRunDone()
      navigate(`/?agent=${encodeURIComponent(agent.id)}&draft=${encodeURIComponent(wish.trim())}`)
    } catch (failure) {
      console.error("first run:", failure)
      setError(m("createFailed"))
      setBusy(false)
    }
  }

  const advance = () => {
    if (busy || !allowed || target !== step) return
    if (step === "hello") saveName()
    const next = nextStep(step)
    if (next) go(next)
    else void finish()
  }
  /** No agent is made, and the first run is not shown again. A name typed so far is kept. */
  const skip = () => {
    saveName()
    saveFirstRunDone()
    navigate("/")
  }

  // With no AI, going on is the way around: the sign-ins above are what the step wants pressed.
  const without = step === "scan" && scanned && !hasAnyAi(scan)
  const mainLabel = {
    hello: () => t("firstRun.continue"),
    scan: () => (without ? m("connectLater") : t("firstRun.continue")),
    ask: () => t("firstRun.continue"),
    meet: () => m(busy ? "creating" : "create", { name: agentName })
  }[step]()

  return (
    <div ref={page} className="zr-screen-canvas fixed inset-0 z-10 flex flex-col overflow-auto bg-frame px-[max(1.5rem,var(--safe-l),var(--safe-r))] pb-(--safe-b)" data-onboarding style={{ "--zr-onb-dir": dir } as React.CSSProperties}>
      {/* macOS: the window controls sit over this corner, so the row starts under them. */}
      <header className="sticky top-0 z-1 grid flex-none grid-cols-[1fr_auto_1fr] items-center bg-frame pt-[calc(1.25rem+var(--safe-t))] pb-2 [:root[data-titlebar=overlay]_&]:pt-11" data-tauri-drag-region="deep">
        <span>{target !== "hello" && <Button variant="ghost" size="sm" className="touch:min-h-11" isDisabled={busy} onPress={() => go(prevStep(step))}>{t("firstRun.back")}</Button>}</span>
        <Progress at={STEPS.indexOf(target)} />
        <Button variant="ghost" size="sm" className="justify-self-end touch:min-h-11" isDisabled={busy} onPress={skip}>{t("firstRun.skip")}</Button>
      </header>
      <div className="zr-onb-column flex-none" data-step={target}>
        <Stage step={target} lights={lights} agent={template && { name: agentName, color: HUES[set.hue ?? template.tone] }} busy={busy} />
        <form
          className="zr-onb-step mx-auto flex w-full max-w-110 flex-none flex-col gap-8 pb-8"
          key={step}
          data-leaving={target !== step || undefined}
          onSubmit={(e) => {
            e.preventDefault()
            advance()
          }}
        >
          {step === "hello" && <HelloStep name={name} onName={setName} onUseInvite={(invite) => navigate(`/settings/places?invite=${encodeURIComponent(invite)}`)} />}
          {step === "scan" && <ScanStep name={person} ais={ais} onApiKey={() => navigate("/settings/providers")} />}
          {step === "ask" && <AskStep person={person} wish={wish} onWish={setWish} />}
          {step === "meet" && template && <MeetStep template={template} value={set} onChange={(change) => setSet((old) => ({ ...old, ...change }))} />}
          {error && <p className="m-0 text-center text-danger" role="alert">{error}</p>}
          <Button ref={main} type="submit" variant={without ? "secondary" : "primary"} size="lg" className="mt-1 min-w-44 self-center" id="onboarding-continue" isDisabled={busy || !allowed}>{mainLabel}</Button>
        </form>
      </div>
    </div>
  )
}
