// The stage: one drawing over the question, in the same place on every step, that the whole first run builds. Zorel's mark on
// Hello; on the AIs it gives way to one tile per AI, lit with its logo once connected; then they fold into a single tile, and the
// agent's face is drawn in it. The same tiles move, so each step shows what it changed.
// HTML boxes moved by transform (not SVG groups), so the compositor does the work.
import { AgentFace } from "@zorel/ui"
import type { CSSProperties } from "react"
import { type LOGOS, publicUrl } from "../../components/logo-tile"
import { BrandMark } from "../../shell/brand-mark"
import type { Engine, Step } from "./rules"

/** A tile's box, and how far its centre sits from the middle, across and down. */
const BOX = 72
const OFF = 40
const FACE = 116

type Tone = "off" | "on" | "gone" | "hollow"
interface Place { x: number; y: number; scale: number; tone: Tone }

/** Two by two, one tile per AI, and the one that stays for the agent. */
const TILES: ReadonlyArray<{ id: string; engine?: Engine; at: [number, number] }> = [
  { id: "claude", engine: "claude", at: [-OFF, -OFF] },
  { id: "codex", engine: "codex", at: [OFF, -OFF] },
  { id: "antigravity", engine: "antigravity", at: [-OFF, OFF] },
  { id: "local", engine: "local", at: [OFF, OFF] },
  { id: "agent", at: [0, 0] }
]

/** The shipped logo each AI goes by, here and in the list. */
export const LOGO: Record<Engine, (typeof LOGOS.providers)[number]> = { claude: "claude", codex: "codex", antigravity: "gemini", local: "ollama" }

/** An AI's tile: lit, breathing while something is under way, or only an outline. */
export type Light = "on" | "wait" | "off"

/** How an AI's tile is painted for its light. */
const LIT: Record<Light, Tone> = { on: "on", wait: "off", off: "off" }

function placeOf(tile: (typeof TILES)[number], step: Step, lights: Record<Engine, Light>, drawn: boolean): Place {
  if (step === "scan" && tile.engine) return { x: tile.at[0], y: tile.at[1], scale: 1, tone: LIT[lights[tile.engine]] }
  // The one tile that stays grows to the size of the face drawn over it, so it hides behind it.
  const waits = !tile.engine && !drawn && (step === "ask" || step === "meet")
  return { x: 0, y: 0, scale: tile.engine ? 0.3 : FACE / BOX, tone: waits ? "hollow" : "gone" }
}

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
        <div className="zr-onb-mark" data-shown={step === "hello" || undefined}><BrandMark className="size-full" /></div>
        {TILES.map((tile, i) => {
          const at = placeOf(tile, step, lights, face !== null)
          return (
            <div
              key={tile.id}
              className="zr-onb-cell"
              data-tone={at.tone}
              data-wait={(step === "scan" && tile.engine && lights[tile.engine] === "wait") || undefined}
              style={{ width: BOX, height: BOX, margin: -BOX / 2, transform: `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) scale(${at.scale.toFixed(3)})`, "--i": i } as CSSProperties}
            >
              <div className="zr-onb-in">
                <svg viewBox={`0 0 ${BOX} ${BOX}`} width={BOX} height={BOX} aria-hidden><rect x={3} y={3} width={BOX - 6} height={BOX - 6} rx={(BOX - 6) * 0.3} vectorEffect="non-scaling-stroke" /></svg>
                {tile.engine && <img src={publicUrl(`brand/providers/${LOGO[tile.engine]}.svg`)} alt="" draggable={false} />}
              </div>
            </div>
          )
        })}
        {face && <div className="zr-onb-face" style={{ width: FACE, height: FACE, margin: -FACE / 2 }}><AgentFace name={face.name} color={face.color} size={FACE} working={busy} /></div>}
      </div>
    </div>
  )
}
