// The stage: one drawing over the question, in the same place on every step, that the whole first run builds. Seven honeycomb
// cells are Zorel's mark on Hello; on the AIs they regroup around its centre, one cell per AI, lit with its logo once connected;
// then they fold into a single cell, and the agent's face is drawn in it. Nothing is swapped: the same cells move, so each step
// shows what it changed.
// HTML boxes moved by transform (not SVG groups), so the compositor does the work.
import { AgentFace } from "@zorel/ui"
import type { CSSProperties } from "react"
import { type LOGOS, publicUrl } from "../../components/logo-tile"
import type { Engine, Step } from "./rules"

/** A cell's radius, and the distance between two cells of a row. */
const C = 36
const W = C * Math.sqrt(3)
const BOX = C * 2
const FACE = 116

type Tone = "top" | "mid" | "bottom" | "off" | "on" | "core" | "gone" | "hollow"
interface Place { x: number; y: number; scale: number; tone: Tone }

/** The mark's cells: where each sits in the Z, its tone there, the AI it becomes (the two without one leave), and its place around the centre. */
const CELLS: ReadonlyArray<{ id: string; mark: [number, number]; tone: Tone; engine?: Engine; core?: true; ring: [number, number] }> = [
  { id: "top-left", mark: [-W, -1.5 * C], tone: "top", engine: "claude", ring: [-W / 2, -1.5 * C] },
  { id: "top", mark: [0, -1.5 * C], tone: "top", ring: [W, 0] },
  { id: "top-right", mark: [W, -1.5 * C], tone: "top", engine: "codex", ring: [W / 2, -1.5 * C] },
  { id: "centre", mark: [W / 2, 0], tone: "mid", core: true, ring: [0, 0] },
  { id: "bottom-left", mark: [-W, 1.5 * C], tone: "bottom", engine: "antigravity", ring: [-W / 2, 1.5 * C] },
  { id: "bottom", mark: [0, 1.5 * C], tone: "bottom", ring: [-W, 0] },
  { id: "bottom-right", mark: [W, 1.5 * C], tone: "bottom", engine: "local", ring: [W / 2, 1.5 * C] }
]

/** The shipped logo each AI goes by, here and in the list. */
export const LOGO: Record<Engine, (typeof LOGOS.providers)[number]> = { claude: "claude", codex: "codex", antigravity: "gemini", local: "ollama" }

/** An AI's cell: lit, breathing while something is under way, or only an outline. */
export type Light = "on" | "wait" | "off"

/** How an AI's cell is painted for its light. */
const LIT: Record<Light, Tone> = { on: "on", wait: "off", off: "off" }

function placeOf(cell: (typeof CELLS)[number], step: Step, lights: Record<Engine, Light>, drawn: boolean): Place {
  const spare = cell.core ? "core" : "gone"
  if (step === "hello") return { x: cell.mark[0], y: cell.mark[1], scale: 1, tone: cell.tone }
  if (step === "scan") return { x: cell.ring[0], y: cell.ring[1], scale: 1, tone: cell.engine ? LIT[lights[cell.engine]] : spare }
  // The one cell that stays is as big as the face that is drawn over it (its back hexagon is 47% of its size).
  return { x: 0, y: 0, scale: cell.core ? (FACE * 0.47) / (C * 0.9) : 0.3, tone: cell.core && !drawn ? "hollow" : "gone" }
}

const HEXAGON = Array.from({ length: 6 }, (_, j) => {
  const a = ((-90 + 60 * j) * Math.PI) / 180
  return `${(C + Math.cos(a) * (C * 0.9 - 2)).toFixed(1)},${(C + Math.sin(a) * (C * 0.9 - 2)).toFixed(1)}`
}).join(" ")

interface StageProps {
  step: Step
  lights: Record<Engine, Light>
  /** The agent being made, once the words make one. */
  agent: { name: string; color: string | undefined } | null
  busy: boolean
}

export function Stage({ step, lights, agent, busy }: StageProps) {
  const face = step === "ask" || step === "meet" ? agent : null
  return (
    <div className="relative h-[clamp(190px,30vh,280px)] w-full flex-none" aria-hidden>
      <div className="zr-onb-art absolute top-1/2 left-1/2" data-step={step}>
        {CELLS.map((cell, i) => {
          const at = placeOf(cell, step, lights, face !== null)
          return (
            <div
              key={cell.id}
              className="zr-onb-cell"
              data-tone={at.tone}
              data-wait={(step === "scan" && cell.engine && lights[cell.engine] === "wait") || undefined}
              style={{ width: BOX, height: BOX, margin: -C, transform: `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) scale(${at.scale.toFixed(3)})`, "--i": i, "--far": Math.hypot(cell.mark[0] - W / 2, cell.mark[1]) / W, "--from-x": `${(cell.mark[0] * 0.9).toFixed(0)}px`, "--from-y": `${(cell.mark[1] * 0.9).toFixed(0)}px` } as CSSProperties}
            >
              <div className="zr-onb-in">
                <svg viewBox={`0 0 ${BOX} ${BOX}`} width={BOX} height={BOX} aria-hidden><polygon points={HEXAGON} strokeWidth={3} strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></svg>
                {cell.engine && <img src={publicUrl(`brand/providers/${LOGO[cell.engine]}.svg`)} alt="" draggable={false} />}
              </div>
            </div>
          )
        })}
        {face && <div className="zr-onb-face" style={{ width: FACE, height: FACE, margin: -FACE / 2 }}><AgentFace name={face.name} color={face.color} size={FACE} working={busy} /></div>}
      </div>
    </div>
  )
}
