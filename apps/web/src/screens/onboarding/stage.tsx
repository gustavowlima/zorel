// The stage: the sign-in's blue poster, beside the question (over it on a phone), answering as the person does. One thing at a time,
// large: a greeting, what the agent will do, the agent, what it may do alone. The work is ticked off once there is an AI to do it.
// All of it is also said in the step, so it is hidden from assistive tech.
import { locale, t } from "@zorel/i18n"
import { Check } from "@zorel/icons"
import { AgentFace } from "@zorel/ui"
import type { ReactNode } from "react"
import { greetingAt } from "../home/messages"
import { m } from "./messages"
import { ALONE, RULES, type Step, type Template, type Trust } from "./rules"

interface StageProps {
  step: Step
  person: string
  /** The agent being made, once the words make one. */
  agent: { template: Template; name: string; color: string | undefined; trust: Trust } | null
  /** There is an AI for it. */
  connected: boolean
}

export function Stage({ step, person, agent, connected }: StageProps) {
  // Until the words make an agent the greeting stays.
  const at = agent ? step : "hello"
  const text = (key: "role" | "does1" | "does2" | "does3") => agent && t(`firstRun.agents.${agent.template.key}.${key}` as "firstRun.agents.code.role")
  return (
    <div className="zr-day zr-onb-stage" data-tauri-drag-region="deep" aria-hidden>
      <Pane on={at === "hello"}><Greeting person={person} /></Pane>
      <Pane on={at === "ask" || at === "scan"}>
        {agent && (
          // Keyed by the agent: another choice brings its own lines in.
          <ul key={agent.template.key} className="zr-onb-list" data-done={(at === "scan" && connected) || undefined}>
            {(["does1", "does2", "does3"] as const).map((key) => <li key={key}><span className="zr-onb-tick"><Check size={16} /></span>{text(key)}</li>)}
          </ul>
        )}
      </Pane>
      <Pane on={at === "meet"}>
        {agent && (
          <>
            <AgentFace name={agent.name} color={agent.color} size={72} />
            <div><p className="zr-onb-big">{agent.name}</p><p className="zr-onb-small">{text("role")}</p></div>
          </>
        )}
      </Pane>
      <Pane on={at === "trust"}>
        {agent && (
          <ul className="zr-onb-list">
            {RULES.map((rule, i) => {
              const alone = i < ALONE[agent.trust]
              return <li key={rule} data-alone={alone || undefined}><span className="flex-1">{t(`firstRun.rules.${rule}`)}</span><small>{m(alone ? "alone" : "asks")}</small></li>
            })}
          </ul>
        )}
      </Pane>
    </div>
  )
}

const Pane = ({ on, children }: { on: boolean; children: ReactNode }) => <div className="zr-onb-pane" data-on={on || undefined}>{children}</div>

function Greeting({ person }: { person: string }) {
  const now = new Date()
  const day = (options: Intl.DateTimeFormatOptions) => now.toLocaleDateString(locale(), options)
  return (
    <>
      <p className="zr-onb-big">{t(`mobile.home.${greetingAt(now.getHours())}`)},<span data-named={person !== "" || undefined}>{person || m("you")}</span></p>
      <p className="zr-onb-small first-letter:uppercase">{day({ weekday: "long", day: "numeric", month: "long" })}</p>
    </>
  )
}
