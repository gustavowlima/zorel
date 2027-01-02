// The team behind a request as a map (spec 066): who leads on top, a card for each part under who asked for it, and lines that
// move while someone works. Only to look at: a press on a card opens its part beside the map (on a phone, from below).
import { Clock } from "@zorel/icons"
import { AgentFace, animates, cx, IconButton } from "@zorel/ui"
import { useMemo, useState } from "react"
import { FlowMap } from "../../../components/flow-canvas"
import { usePhone } from "../../../shell/phone-nav"
import { useShell } from "../../../shell/store"
import { toneOf, useChatCtx } from "../chat-context"
import { agentName } from "../model/labels"
import { CARD, cardView, fitView, leadView, lookOf, mapOf, type PartLook, type TeamMap as Plan, ZOOM } from "../model/team"
import type { Trace, TracePart } from "../types"
import { m } from "./messages"
import { PartPanel } from "./part-panel"
import { StatePill } from "./state"

/** The colour a line has while its part needs one; any other is a quiet grey. */
const LINE: Partial<Record<PartLook, string>> = { running: "stroke-success/60", needs: "stroke-warning/60" }

function Lines({ plan, looks }: { plan: Plan; looks: ReadonlyMap<string, PartLook> }) {
  const moves = animates()
  return (
    <svg width="1" height="1" className="pointer-events-none absolute top-0 left-0 overflow-visible" aria-hidden>
      {plan.lines.map(({ id, path }) => {
        const look = looks.get(id)!
        return (
          <g key={id}>
            <path d={path} fill="none" strokeWidth="1.5" strokeDasharray={look === "queued" ? "3 4" : undefined} className={LINE[look] ?? "stroke-border-strong"} />
            {look === "running" && moves && <circle r="2.5" className="fill-success"><animateMotion dur="1.8s" repeatCount="indefinite" path={path} /></circle>}
          </g>
        )
      })}
      {plan.rings.map(({ id, x, y }) => <circle key={id} cx={x} cy={y} r="3" strokeWidth="1.5" className="fill-canvas stroke-fg-dim" />)}
    </svg>
  )
}

function Card({ part, look, readAt, open, onPress }: { part: TracePart; look: PartLook; readAt: number; open: boolean; onPress: () => void }) {
  const { agents } = useChatCtx()
  const name = agentName(agents, part.agentId)
  const title = part.title || m("coordinates")
  return (
    <button
      type="button"
      aria-label={`${name}: ${title}. ${m(look === "needs" ? "full_needs" : look)}`}
      aria-expanded={open}
      onClick={onPress}
      className={cx(
        "pointer-events-auto flex size-full cursor-default flex-col justify-center gap-0.5 rounded-menu border border-border bg-surface px-3 text-left text-fg shadow-solid [font:inherit] outline-none transition-[border-color,background-color] duration-(--dur-fast) hover:border-border-strong focus-visible:border-fg-dim aria-expanded:border-fg-dim aria-expanded:bg-raised motion-reduce:transition-none",
        look === "needs" && "border-warning/40 hover:border-warning/60",
        look === "queued" && "[&>*]:opacity-55"
      )}
    >
      <span className="flex w-full items-center gap-2">
        <AgentFace {...toneOf(agents, part.agentId)} size={22} working={look === "running"} />
        <strong className="min-w-0 flex-1 truncate text-body-sm leading-body font-semibold">{name}</strong>
        <StatePill look={look} ms={part.workedMs} readAt={readAt} />
      </span>
      <span className="block w-full truncate text-small leading-small text-fg-muted">{title}</span>
    </button>
  )
}

export default function TeamMap({ trace, parts, readAt, onClose }: { trace: Trace; parts: readonly TracePart[]; readAt: number; onClose: () => void }) {
  const { approvals } = useShell()
  const phone = usePhone()
  const [openId, setOpen] = useState<string>()
  const plan = useMemo(() => mapOf(parts), [parts])
  const looks = useMemo(() => new Map(parts.map((p) => [p.id, lookOf(p, approvals)])), [parts, approvals])
  const open = plan.places.find((p) => p.part.id === openId)
  const waits = parts.find((p) => looks.get(p.id) === "needs")
  const press = (id: string) => setOpen((now) => (now === id ? undefined : id))

  const cards = useMemo(
    () => plan.places.map(({ part, x, y }) => ({
      id: part.id, x, y, ...CARD,
      body: <Card part={part} look={looks.get(part.id)!} readAt={readAt} open={part.id === openId} onPress={() => press(part.id)} />
    })),
    [plan, looks, readAt, openId]
  )
  const fit = (screen: { width: number; height: number }) => fitView(plan, screen)
  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden">
      <div className="min-w-0 flex-1 bg-canvas">
        <FlowMap
          label={m("team")}
          cards={cards}
          lines={<Lines plan={plan} looks={looks} />}
          view={(screen, zoom) => (open ? cardView(open, plan, screen, zoom, phone) : phone && plan.places[0] ? leadView(plan.places[0], screen) : fit(screen))}
          viewKey={`${openId ?? ""}:${parts.length}`}
          fit={fit}
          zoom={ZOOM}
          words={{ fit: m("fit"), zoomIn: m("zoomIn"), zoomOut: m("zoomOut") }}
          first={waits && (
            <>
              <IconButton icon={Clock} size="md" iconSize={18} label={m("goToYou")} className="text-warning" onPress={() => setOpen(waits.id)} />
              <span className="mx-0.5 h-4.5 w-px bg-border" aria-hidden />
            </>
          )}
        />
      </div>
      {open && <PartPanel key={open.part.id} part={open.part} parts={parts} look={looks.get(open.part.id)!} trace={trace} readAt={readAt} onOpen={setOpen} onClose={() => setOpen(undefined)} onLeave={onClose} />}
    </div>
  )
}
