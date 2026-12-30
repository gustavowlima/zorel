// The first run: one question per screen (your name, what to hand off, meet the agent, an AI for it), beside the sign-in's poster,
// which answers each one (stage.tsx). Creating the agent lands on Home with it and the person's own words waiting in
// the box. What isn't needed here is asked where it matters: suggestions on Tasks, notices on the inbox, a work folder when a
// project is made. Each step is a form, so Enter goes on; Back is on every step after the first; Skip leaves with no agent.
import { t } from "@zorel/i18n"
import { Button, HUES, animates } from "@zorel/ui"
import { BrandMark } from "../../shell/brand-mark"
import { useEffect, useMemo, useRef, useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { AskStep } from "./ask-step"
import { Progress } from "./chrome"
import { HelloStep } from "./hello-step"
import { MeetStep, type Overrides } from "./meet-step"
import { m } from "./messages"
import { dropDraft, keepDraft, readDraft, saveFirstRunDone } from "./prefs"
import { DEFAULT_TRUST, FALLBACK_MODEL, GENERAL, STEPS, builderModel, canAdvance, freeName, hasAnyAi, nextStep, prevStep, templateFor, type Step } from "./rules"
import { ScanStep } from "./scan-step"
import { Stage } from "./stage"
import { useAis } from "./use-ais"
import { useProfile } from "./use-profile"
import "./onboarding.css"

/** How long a question takes to leave before the next one comes in (zr-onb-leave in onboarding.css). */
const LEAVE_MS = 160
/** The finished work shows for a moment before Home takes over. */
const DONE_MS = 700
interface Draft { wish: string; set: Overrides }

export default function Onboarding() {
  const navigate = useNavigate()
  // `step` is the question on screen; `target` is where the poster already heads while that question leaves.
  const [draft] = useState(() => readDraft<Draft>()) // back from the providers' page: the last step, as it was
  useEffect(dropDraft, [])
  const [step, setStep] = useState<Step>(draft ? "scan" : "hello")
  const [target, setTarget] = useState<Step>(step)
  const [dir, setDir] = useState(1)
  const { name, setName, save: saveName } = useProfile()
  const [wish, setWish] = useState(draft?.wish ?? "")
  const [set, setSet] = useState<Overrides>(draft?.set ?? { name: "", hue: null, trust: DEFAULT_TRUST })
  const [error, setError] = useState<string | null>(null)
  // The name being created, held: once it exists the list has it, and a free name would become "Duda 2" on the way out.
  const [creating, setCreating] = useState<string | null>(null)
  const busy = creating !== null
  const [made, setMade] = useState(false)
  const main = useRef<HTMLButtonElement>(null)
  const ais = useAis(setError)
  const { scan, scanned } = ais

  const person = name.trim()
  const agents = useResource(() => engine.agents.list(), ["agents"]).state
  const template = useMemo(() => {
    const found = templateFor(wish)
    return found && { ...found, name: freeName(found.name, agents.kind === "ready" ? agents.data.map((a) => a.name) : []) }
  }, [wish, agents])
  const agentName = creating ?? (set.name.trim() || template?.name || "")
  const allowed = canAdvance(step, { scanned, template })
  const connected = scanned && hasAnyAi(scan)

  // Each step starts at its top: on a phone a tall one scrolls, and the next would open where the last one was left.
  const page = useRef<HTMLDivElement>(null)
  useEffect(() => {
    page.current?.scrollTo?.(0, 0)
  }, [step])

  // Where nothing has to be typed, the main button takes the focus as soon as it can be pressed, so Enter goes on there too. Not when
  // that would create an agent with no AI: then, as on any step with no field, the question has it.
  useEffect(() => {
    if (step === "meet" || (step === "scan" && connected)) main.current?.focus({ preventScroll: true })
    else if (!page.current?.contains(document.activeElement)) page.current?.querySelector("h1")?.focus({ preventScroll: true })
  }, [step, connected])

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
    setCreating(agentName)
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
      setMade(true)
      if (animates()) await new Promise((r) => setTimeout(r, DONE_MS))
      navigate(`/?agent=${encodeURIComponent(agent.id)}&draft=${encodeURIComponent(wish.trim())}`)
    } catch (failure) {
      console.error("first run:", failure)
      setError(m("createFailed"))
      setCreating(null)
    }
  }

  const advance = () => {
    if (busy || !allowed || target !== step) return
    if (step === "hello") saveName()
    const next = nextStep(step)
    if (next) go(next)
    else void finish()
  }
  const toProviders = () => {
    keepDraft({ wish, set } satisfies Draft)
    navigate("/settings/providers")
  }
  /** No agent is made, and the first run is not shown again. A name typed so far is kept. */
  const skip = () => {
    saveName()
    saveFirstRunDone()
    navigate("/")
  }

  // With no AI, going on is the way around: the sign-ins above are what the step wants pressed.
  const without = step === "scan" && scanned && !connected
  const mainLabel = step !== "scan" ? t("firstRun.continue") : m(busy ? "creating" : without ? "createWithout" : "create", { name: agentName })

  return (
    // `zr-auth`: light where the system is, like the sign-in it follows.
    <div ref={page} className="zr-auth zr-screen-canvas fixed inset-0 z-10 overflow-y-auto bg-frame pad-safe text-fg" data-onboarding style={{ "--zr-onb-dir": dir } as React.CSSProperties}>
      <div className="grid min-h-full grid-cols-[minmax(0,1fr)] grid-rows-[auto_1fr] p-2 min-[960px]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] min-[960px]:grid-rows-1">
        <Stage step={target} person={person} agent={template && { template, name: agentName, color: HUES[set.hue ?? template.tone], trust: set.trust }} connected={connected} made={made} />
        <main className="flex flex-col gap-6 px-6 pt-4 pb-6 phone:gap-4 phone:px-4 phone:pt-3 phone:pb-4">
          {/* macOS: the window controls sit over this corner, so the row starts under them. */}
          <header className="flex flex-none items-center gap-2 text-title font-semibold tracking-tight [:root[data-titlebar=overlay]_&]:pt-7" data-tauri-drag-region="deep">
            <BrandMark className="size-8" />Zorel
            <Button variant="ghost" size="sm" className="-mr-2 ml-auto touch:min-h-11" isDisabled={busy} onPress={skip}>{t("firstRun.skip")}</Button>
          </header>
          <form
            className="zr-onb-step m-auto flex w-full max-w-105 flex-none flex-col gap-6 phone:gap-5"
            key={step}
            data-leaving={target !== step || undefined}
            onSubmit={(e) => {
              e.preventDefault()
              advance()
            }}
          >
            {step === "hello" && <HelloStep name={name} onName={setName} onUseInvite={(invite) => navigate(`/settings/places?invite=${encodeURIComponent(invite)}`)} />}
            {step === "ask" && <AskStep person={person} wish={wish} onWish={setWish} />}
            {step === "meet" && template && <MeetStep name={agentName} template={template} value={set} onChange={(change) => setSet((old) => ({ ...old, ...change }))} />}
            {step === "scan" && <ScanStep name={agentName} ais={ais} onApiKey={toProviders} />}
            {error && <p className="m-0 text-danger" role="alert">{error}</p>}
            {/* Always in reach: a step taller than a small phone scrolls under it. */}
            <div className="sticky bottom-0 -my-3 flex gap-2 bg-frame pt-3 pb-[max(0.75rem,var(--safe-b))]">
              {step !== "hello" && <Button variant="ghost" size="lg" isDisabled={busy} onPress={() => go(prevStep(step))}>{t("firstRun.back")}</Button>}
              <Button ref={main} type="submit" variant={without ? "secondary" : "primary"} size="lg" className="min-w-0 flex-1" id="onboarding-continue" isDisabled={busy || !allowed}>{mainLabel}</Button>
            </div>
          </form>
          <div className="mx-auto w-full max-w-105"><Progress at={STEPS.indexOf(target)} /></div>
        </main>
      </div>
    </div>
  )
}
