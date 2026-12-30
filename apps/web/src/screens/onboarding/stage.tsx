// The stage: the sign-in's blue poster, beside the question (over it on a phone), answering as the person does. It greets them as
// they type their name, shows what the agent will do for them, then the agent and what it may do alone; with an AI connected the
// "now" line comes down over that work, and creating the agent finishes it. All of it is also said in the step, so it is hidden
// from assistive tech.
import { locale, t } from "@zorel/i18n"
import { AgentFace, cx } from "@zorel/ui"
import type { ReactNode } from "react"
import { greetingAt } from "../home/messages"
import { NowLine, Task } from "../auth/day"
import { m } from "./messages"
import { ALONE, RULES, type Step, type Template, type Trust } from "./rules"

const WORK = [["does1", "text"], ["does2", "line", "ink"], ["does3", "list", "sky"]] as const

/** How far down the work is done: nothing until there is an AI, then most of it, and all of it with the agent made. */
const reached = (step: Step, connected: boolean, made: boolean) => (step !== "scan" ? "0%" : made ? "100%" : connected ? "66%" : "0%")

interface StageProps {
  step: Step
  person: string
  /** The agent being made, once the words make one. */
  agent: { template: Template; name: string; color: string | undefined; trust: Trust } | null
  connected: boolean
  made: boolean
}

export function Stage({ step, person, agent, connected, made }: StageProps) {
  const work = (done?: boolean) => (
    <div className="zr-day-layer" data-done={done || undefined}>
      {WORK.map(([does, sketch, tone]) =>
        // Keyed by the agent too: another choice brings its own cards in.
        agent ? <Task key={agent.template.key + does} sketch={sketch} tone={tone} done={done}>{t(`firstRun.agents.${agent.template.key}.${does}` as "firstRun.agents.code.does1")}</Task> : !done && <div key={does} className="zr-onb-empty" />
      )}
    </div>
  )
  return (
    <div className="zr-day zr-onb-stage" data-step={step} style={{ "--now": reached(step, connected, made) } as React.CSSProperties} data-tauri-drag-region="deep" aria-hidden>
      <Pane on={step === "hello"} className="justify-between"><Greeting person={person} /></Pane>
      <Pane on={step === "ask" || step === "scan"} className="p-0!">
        {work()}
        {work(true)}
        {step === "scan" && connected && <NowLine />}
      </Pane>
      <Pane on={step === "meet"} className="justify-center gap-4 phone:gap-2">
        {agent && (
          <>
            <div className="zr-onb-card">
              <AgentFace name={agent.name} color={agent.color} size={56} />
              <div className="min-w-0"><b className="block truncate">{agent.name}</b><span>{t(`firstRun.agents.${agent.template.key}.role` as "firstRun.agents.code.role")}</span></div>
            </div>
            <ul className="zr-onb-rules">
              {RULES.map((rule, i) => {
                const alone = i < ALONE[agent.trust]
                return <li key={rule}>{t(`firstRun.rules.${rule}`)}<em data-alone={alone || undefined}>{m(alone ? "alone" : "asks")}</em></li>
              })}
            </ul>
          </>
        )}
      </Pane>
    </div>
  )
}

const Pane = ({ on, className, children }: { on: boolean; className: string; children: ReactNode }) => <div className={cx("zr-onb-pane", className)} data-on={on || undefined}>{children}</div>

function Greeting({ person }: { person: string }) {
  const now = new Date()
  const day = (options: Intl.DateTimeFormatOptions) => now.toLocaleDateString(locale(), options)
  return (
    <>
      <p className="zr-onb-hi">{t(`mobile.home.${greetingAt(now.getHours())}`)},<span data-named={person !== "" || undefined}>{person || m("you")}</span></p>
      <p className="zr-onb-date"><b>{day({ weekday: "long" })}</b>{day({ day: "numeric", month: "long" })}</p>
    </>
  )
}
