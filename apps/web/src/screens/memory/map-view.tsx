// Memory › Map (spec 036; the port of map.rs): what the facts are about, drawn as points and links, from GET
// /api/memories/map. A small force simulation seeded on a spiral (the same map lands the same way) settles and rests;
// drag the ground to pan, a point to pull it, the wheel or the buttons to zoom; the pointer lights a point's links.
// A point opens a panel: the facts that prove it, what it is linked to, and bridges to other projects' points.
//
// Drawn as SVG by hand, not with FlowCanvas: that component is a node editor (it has no point selection, no per-point
// look, no dashed bridges and lays nothing out by force), and this map is read-only with its own layout rules.
import { formatAge, t } from "@zorel/i18n"
import { Button, EmptyState, groupTitleStyles, IconButton, Menu, cx, Presence, SidePanel } from "@zorel/ui"
import { Link, Maximize, Minus, Plus, Unlink, Close } from "@zorel/icons"
import { useEffect, useMemo, useReducer, useRef, useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { useMemoryData } from "./data"
import { OwnerControls } from "./facts-view"
import { m } from "./messages"
import { type Body, carryBodies, labelsThatFit, step, WARM } from "./force"
import { connectOptions, isFact, scopeLabel } from "./rules"
import type { MapData, Memory, Point } from "./types"

const KINDS = ["project", "agent", "concept", "subject"] as const
type Kind = (typeof KINDS)[number]
// A kind's colour: the agents' identity palette, never a state colour (the project the lightest neutral).
const COLOR: Record<Kind, string> = { project: "var(--color-text-secondary)", agent: "var(--color-agent-1)", concept: "var(--color-agent-2)", subject: "var(--color-agent-4)" }

export function MapView({ tab, onTab }: { tab: string; onTab: (tab: string) => void }) {
  const { memories } = useMemoryData()
  const facts = useMemo(() => memories.filter(isFact), [memories])
  const scope = tab === "all" || tab === "forgotten" ? "" : tab
  return (
    <div className="mem-map-page">
      <div className="flex-none px-(--page-pad)">
        <OwnerControls tab={tab === "forgotten" ? "all" : tab} facts={facts} onPick={onTab} />
      </div>
      {/* Remade per owner: the map is read for the owner the tab picks. */}
      <MapLoaded key={scope} scope={scope} />
    </div>
  )
}

function MapLoaded({ scope }: { scope: string }) {
  const map = useResource(() => engine.memory.map(scope), ["memories"], `memory.map:${scope}`)
  const all = useResource(() => engine.memory.map(""), ["memories"], "memory.map:")
  if (map.state.kind === "loading") return <div className="mem-skeleton mem-map-skeleton" role="status" aria-label={t("common.loading")} />
  if (map.state.kind === "failed")
    return (
      <div className="mem-retry" role="alert">
        <span>{t("common.loadFailed")}</span>
        <Button size="sm" onPress={map.reload}>
          {t("common.retry")}
        </Button>
      </div>
    )
  return <MapCanvas data={map.state.data} all={all.state.kind === "ready" ? all.state.data.points : []} scope={scope} reload={() => { map.reload(); all.reload() }} />
}

interface View {
  x: number
  y: number
  k: number
}
type Drag = { kind: "point"; index: number } | { kind: "pan"; at: { x: number; y: number }; view: View }
/** "2 pontos · 1 ligação": each count agrees with its own noun. */
export const mapSummary = (points: number, links: number) => `${t("memory.mapPoints", { count: points })} · ${t("memory.mapLinks", { count: links })}`

const clampZoom = (k: number) => Math.min(3, Math.max(0.3, k))

function MapCanvas({ data, all, scope, reload }: { data: MapData; all: readonly Point[]; scope: string; reload: () => void }) {
  const { memories, owners } = useMemoryData()
  const navigate = useNavigate()
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const [hidden, setHidden] = useState<ReadonlySet<Kind>>(new Set())
  const [selected, setSelected] = useState<string | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 })
  const svg = useRef<SVGSVGElement>(null)
  const bodies = useRef<Map<string, Body>>(new Map())
  const warm = useRef(WARM)
  const drag = useRef<Drag | null>(null)
  const moved = useRef(false)

  const ids = data.points.map((p) => p.id)
  const list = carryBodies(ids, bodies.current)
  // A point keeps its place across reads; a new one starts on the spiral.
  bodies.current = new Map(ids.map((id, i) => [id, list[i]!]))
  const index = new Map(ids.map((id, i) => [id, i]))
  const pairs = data.links.flatMap((l) => (index.has(l.a) && index.has(l.b) ? [[index.get(l.a)!, index.get(l.b)!] as const] : []))
  const shown = data.points.map((p) => !hidden.has(p.type))

  // Moving while warm or pulled; still otherwise. A new read or a filter warms it again.
  const dataKey = `${ids.join(",")}|${[...hidden].join(",")}`
  useEffect(() => {
    warm.current = WARM
  }, [dataKey])
  // pairs and shown follow the data and the filters, so dataKey covers them
  useEffect(() => {
    let frame = 0
    const tick = () => {
      if (warm.current > 0 || drag.current?.kind === "point") {
        const current = [...bodies.current.values()]
        const pulled = drag.current?.kind === "point" ? drag.current.index : null
        step(current, pairs, shown, pulled)
        step(current, pairs, shown, pulled)
        warm.current = Math.max(0, warm.current - 1)
        redraw()
      }
      frame = requestAnimationFrame(tick)
    }
    // Reduced motion: the map settles at once and stays still.
    if (globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      const current = [...bodies.current.values()]
      for (let i = 0; i < WARM * 2; i++) step(current, pairs, shown)
      warm.current = 0
      redraw()
      return
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [dataKey])

  const degree = (i: number) => pairs.filter(([a, b]) => a === i || b === i).length
  const radius = (i: number) => (5 + Math.sqrt(degree(i)) * 2.4) * Math.min(1.4, Math.max(0.7, view.k))
  const focus = hover ?? (selected ? (index.get(selected) ?? null) : null)
  const near = focus === null ? null : new Set([focus, ...pairs.filter(([a, b]) => a === focus || b === focus).flat()])
  const far = (p: Point) => scope !== "" && p.scope !== scope && p.scope !== "user"
  const size = () => svg.current?.getBoundingClientRect() ?? { width: 800, height: 500, left: 0, top: 0 }
  const place = (b: Body) => {
    const r = size()
    return { x: (b.x - view.x) * view.k + r.width / 2, y: (b.y - view.y) * view.k + r.height / 2 }
  }
  const at = list.map(place)
  const visible = data.points.map((_, i) => i).filter((i) => shown[i])
  // The lit links say what they are where there is room left between the names.
  const relations = data.links.flatMap((l) => {
    const a = index.get(l.a)
    const b = index.get(l.b)
    if (a === undefined || b === undefined || l.rel === "" || view.k <= 0.8 || !shown[a] || !shown[b] || !near?.has(a) || !near.has(b)) return []
    return [{ x: (at[a]!.x + at[b]!.x) / 2, y: (at[a]!.y + at[b]!.y) / 2 - 8, text: l.rel, rank: -1 }]
  })
  const fits = labelsThatFit([...visible.map((i) => ({ x: at[i]!.x, y: at[i]!.y + radius(i) + 14, text: data.points[i]!.name, rank: degree(i) + (data.points[i]!.type === "project" ? 1000 : 0), always: near?.has(i) ?? false })), ...relations])
  const named = new Set(visible.filter((_, n) => fits.has(n)))
  const hit = (cx: number, cy: number) => {
    const r = size()
    return at.findIndex((p, i) => shown[i] && Math.hypot(p.x - (cx - r.left), p.y - (cy - r.top)) < 14)
  }

  const onDown = (event: React.PointerEvent) => {
    moved.current = false
    const i = hit(event.clientX, event.clientY)
    drag.current = i >= 0 ? { kind: "point", index: i } : { kind: "pan", at: { x: event.clientX, y: event.clientY }, view }
    ;(event.currentTarget as Element).setPointerCapture?.(event.pointerId)
  }
  const onMove = (event: React.PointerEvent) => {
    const d = drag.current
    if (d?.kind === "point") {
      const r = size()
      const body = list[d.index]!
      body.x = (event.clientX - r.left - r.width / 2) / view.k + view.x
      body.y = (event.clientY - r.top - r.height / 2) / view.k + view.y
      moved.current = true
      warm.current = WARM
    } else if (d?.kind === "pan") {
      moved.current = true
      setView({ ...d.view, x: d.view.x - (event.clientX - d.at.x) / view.k, y: d.view.y - (event.clientY - d.at.y) / view.k })
    } else {
      const i = hit(event.clientX, event.clientY)
      setHover(i >= 0 ? i : null)
    }
  }
  const onUp = () => {
    const d = drag.current
    drag.current = null
    if (moved.current) return
    if (d?.kind === "point") setSelected(ids[d.index] ?? null)
    else if (d?.kind === "pan") setSelected(null)
  }
  const zoom = (factor: number) => setView((v) => ({ ...v, k: clampZoom(v.k * factor) }))

  if (data.points.length === 0)
    return (
      <div className="mem-empty mem-empty-main">
        <EmptyState scene="memory" title={t("memory.mapEmpty")} hint={t("memory.mapEmptyHint")} action={<Button size="sm" onPress={() => navigate("/memory?owner=all")}>{m("seeFacts")}</Button>} />
      </div>
    )

  const point = selected ? data.points.find((p) => p.id === selected) : undefined
  const gap = 28 * view.k
  const r0 = size()
  return (
    <div className="mem-map-body">
      <div className="mem-map-ground">
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would bring its own border and legend layout to a row of toggle buttons */}
        <div className="mem-kinds" role="group" aria-label={t("memory.map")}>
          {KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              className="mem-kind"
              aria-pressed={!hidden.has(kind)}
              onClick={() => setHidden((now) => { const next = new Set(now); if (!next.delete(kind)) next.add(kind); return next })}
            >
              <span className="mem-dot" style={{ background: COLOR[kind] }} aria-hidden />
              {t(`memory.kind.${kind}`)}
            </button>
          ))}
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: an SVG cannot be a fieldset; role=group names the whole map */}
        <svg
          ref={svg}
          className="mem-svg"
          role="group"
          aria-label={`${t("memory.mapLabel")}: ${mapSummary(data.points.length, data.links.length)}`}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onWheel={(event) => zoom(event.deltaY > 0 ? 1.06 : 0.94)}
        >
          <defs>
            <pattern id="mem-dots" width={gap} height={gap} patternUnits="userSpaceOnUse" x={(-view.x * view.k + r0.width / 2) % gap} y={(-view.y * view.k + r0.height / 2) % gap}>
              <circle cx="1" cy="1" r="1" className="mem-dot-ground" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#mem-dots)" />
          {data.links.map((link) => {
            const a = index.get(link.a)
            const b = index.get(link.b)
            if (a === undefined || b === undefined || !shown[a] || !shown[b]) return null
            const lit = near?.has(a) && near.has(b)
            const bridge = link.bridge === true
            return (
              <g key={`${link.a}-${link.b}-${link.rel}`}>
                <line className={cx("mem-link-line", bridge && "mem-bridge")} x1={at[a]!.x} y1={at[a]!.y} x2={at[b]!.x} y2={at[b]!.y} strokeDasharray={bridge ? "5 4" : undefined} opacity={lit ? 0.6 : near ? 0.06 : bridge ? 0.45 : 0.18} />
              </g>
            )
          })}
          {relations.map((r, n) => fits.has(visible.length + n) && <text key={`${r.x}-${r.y}`} className="mem-rel" x={r.x} y={r.y} textAnchor="middle">{r.text}</text>)}
          {data.points.map((p, i) => {
            if (!shown[i]) return null
            const c = COLOR[p.type]
            const dim = near !== null && !near.has(i)
            const rr = radius(i)
            return (
              // biome-ignore lint/a11y/useSemanticElements: an SVG <g> cannot be a <button>; keyboard and focus are handled here
              <g
                key={p.id}
                role="button"
                tabIndex={0}
                aria-label={`${p.name} · ${t(`memory.kind.${p.type}`)}`}
                aria-pressed={selected === p.id}
                opacity={dim ? 0.25 : 1}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault()
                    setSelected(p.id)
                  }
                }}
              >
                {selected === p.id && <circle cx={at[i]!.x} cy={at[i]!.y} r={rr + 3} fill="none" stroke="var(--color-text)" strokeWidth={2} />}
                {/* A point of another owner's map is a hollow ring. */}
                <circle cx={at[i]!.x} cy={at[i]!.y} r={rr} fill={far(p) ? "none" : c} stroke={c} strokeWidth={far(p) ? 2 : 0} />
                <text className={cx("mem-point-name transition-opacity duration-(--dur) motion-reduce:transition-none", p.type === "project" && "mem-strong")} opacity={named.has(i) ? 1 : 0} x={at[i]!.x} y={at[i]!.y + rr + 14} textAnchor="middle">
                  {p.name}
                </text>
                {far(p) && named.has(i) && (
                  <text className="mem-point-scope" x={at[i]!.x} y={at[i]!.y + rr + 27} textAnchor="middle">
                    {scopeLabel(p.scope, owners)}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
        <div className="mem-zoom">
          <IconButton icon={Minus} label={t("memory.zoomOut")} onPress={() => zoom(1 / 1.2)} />
          <IconButton icon={Maximize} label={t("memory.zoomFit")} onPress={() => setView({ x: 0, y: 0, k: 1 })} />
          <IconButton icon={Plus} label={t("memory.zoomIn")} onPress={() => zoom(1.2)} />
        </div>
        <div className="mem-meta mem-map-count">{mapSummary(data.points.length, data.links.length)}</div>
      </div>
      <Presence show={point != null}>{point && (
        <PointPanel
          point={point}
          data={data}
          all={all}
          memories={memories}
          onClose={() => setSelected(null)}
          onSelect={setSelected}
          onOpenList={() => navigate("/memory")}
          onChanged={reload}
        />
      )}</Presence>
    </div>
  )
}

function PointPanel({ point, data, all, memories, onClose, onSelect, onOpenList, onChanged }: { point: Point; data: MapData; all: readonly Point[]; memories: readonly Memory[]; onClose: () => void; onSelect: (id: string) => void; onOpenList: () => void; onChanged: () => void }) {
  const { owners } = useMemoryData()
  const [failed, setFailed] = useState(false)
  const known = point.memoryIds.flatMap((id) => memories.find((each) => each.id === id) ?? [])
  const mine = data.links.filter((l) => l.a === point.id || l.b === point.id)
  const other = (l: (typeof mine)[number]) => data.points.find((x) => x.id === (l.a === point.id ? l.b : l.a))
  const linked = mine.flatMap((l) => {
    const o = other(l)
    if (!o) return []
    const detail = l.bridge ? scopeLabel(o.scope, owners) : l.a === point.id ? l.rel : l.rel === "" ? "" : `← ${l.rel}`
    return [{ point: o, detail }]
  })
  const bridges = mine.filter((l) => l.bridge).flatMap((l) => { const o = other(l); return o ? [{ link: l, point: o }] : [] })
  const options = point.scope === "user" ? [] : connectOptions(point, data.links, all)
  const write = async (call: () => Promise<void>) => {
    try {
      await call()
      setFailed(false)
      onChanged()
    } catch {
      setFailed(true)
    }
  }
  const who = (f: Memory) => [f.origin === "manual" ? t("memory.youWrote") : t("memory.learned"), owners.chats.find((c) => c.id === f.chatId)?.title, formatAge(f.createdAt)].filter(Boolean).join(" · ")
  return (
    <SidePanel className="mem-panel" aria-label={point.name}>
      <div className="mem-panel-head">
        <div>
          <div className="mem-kind-label" style={{ color: COLOR[point.type] }}>
            {t(`memory.kind.${point.type}`)}
          </div>
          <h2 className="m-0 text-title leading-title font-semibold wrap-anywhere">{point.name}</h2>
        </div>
        <IconButton icon={Close} label={t("common.close")} onPress={onClose} />
      </div>
      <h3 className={groupTitleStyles}>{t("memory.knows")}</h3>
      <div className="mem-card empty:hidden">
        {known.map((f) => (
          <div key={f.id} className="mem-fact" data-testid={`map-fact-${f.id}`}>
            <div>{f.text}</div>
            <div className="mem-meta">{who(f)}</div>
          </div>
        ))}
      </div>
      <Button variant="ghost" size="sm" onPress={onOpenList}>
        {t("memory.openList")}
      </Button>
      <h3 className={cx(groupTitleStyles, "mt-2")}>{t("memory.linkedTo", { count: mine.length })}</h3>
      <div className="mem-card empty:hidden">
        {linked.map(({ point: o, detail }) => (
          <button key={o.id} type="button" className="mem-linked" onClick={() => onSelect(o.id)}>
            <span className="mem-dot" style={{ background: COLOR[o.type] }} aria-hidden />
            <span className="mem-grow mem-trunc">{o.name}</span>
            <span className="mem-meta">{detail}</span>
          </button>
        ))}
      </div>
      {bridges.map(({ link, point: o }) => (
        <Button key={o.id} variant="ghost" size="sm" onPress={() => void write(() => engine.memory.disconnect(link.a, link.b))}>
          <Unlink size={16} aria-hidden /> {t("memory.disconnect", { name: o.name })}
        </Button>
      ))}
      {options.length > 0 && (
        <Menu
          trigger={
            <Button variant="ghost" size="sm">
              <Link size={16} aria-hidden /> {t("memory.connect")}
            </Button>
          }
          items={options.map((o) => ({ id: o.id, label: `${o.name} · ${scopeLabel(o.scope, owners)}` }))}
          onAction={(id) => void write(() => engine.memory.connect(point.id, id))}
        />
      )}
      {failed && (
        <div className="mem-note" role="alert">
          {t("knowledge.saveFailed")}
        </div>
      )}
    </SidePanel>
  )
}
