// The flow canvas (spec 036 D8): React Flow behind our own component, so a screen never imports the library and it can
// be replaced (Konva, PixiJS or a whiteboard library if a DOM canvas proves too slow or a whiteboard comes). Nodes are DOM, edges SVG.
//
// Two ways to use it. The plain one hands React Flow's own node and edge shapes through (`onNodesChange`, ...). The
// step-flow one (routines) is library-free: give `renderNode` and nodes whose `data.handles` list their connection
// points, and listen to `onNodesMoved`, `onConnectHandles`, `onSelectionChange`, `onNodeOpen` and `onNodesDelete`; the
// canvas keeps positions while dragging, draws the zoom controls and the map, and fits the view when `fitKey` changes.
//
// `FlowMap` is the one to look at only (a request's team, spec 066): the screen gives the places, the lines and what is on
// screen; a drag or a finger pans it, a wheel or a pinch zooms, and nothing in it moves, connects or goes.
import {
  Background,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  ViewportPortal,
  type Edge,
  type Node,
  type NodeProps,
  type OnConnect,
  type OnEdgesChange,
  type OnNodesChange
} from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import "./flow-canvas.css"
import { Fit as FitIcon, Grid2x2, Maximize, Minus, Plus } from "@zorel/icons"
import { animates, IconButton } from "@zorel/ui"
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from "react"

export type FlowNode = Node
export type FlowEdge = Edge

/** A connection point of a node: `at` is where along the side it sits (0 to 1, default the middle). */
interface FlowHandle {
  id: string
  type: "source" | "target"
  side: "top" | "bottom"
  at?: number
}

interface FlowConnection {
  source: string
  sourceHandle: string | null
  target: string
}

interface FlowCanvasProps {
  nodes: FlowNode[]
  edges: FlowEdge[]
  onNodesChange?: OnNodesChange<FlowNode>
  onEdgesChange?: OnEdgesChange<FlowEdge>
  onConnect?: OnConnect
  /** Draw only what is on screen: for graphs of thousands of nodes. */
  onlyVisible?: boolean

  /** Draws a node's body; nodes are then cards with the handles of `data.handles`. */
  renderNode?: (node: FlowNode) => ReactNode
  /** Where nodes were left after a drag. */
  onNodesMoved?: (moves: Array<{ id: string; x: number; y: number }>) => void
  /** A connection drawn from a handle to a node. */
  onConnectHandles?: (connection: FlowConnection) => void
  /** Whether a connection may be drawn (the rules of the graph); a refused one never lands. */
  isConnectionValid?: (connection: FlowConnection) => boolean
  onSelectionChange?: (ids: string[]) => void
  /** Double click, or Enter on a focused node. */
  onNodeOpen?: (id: string) => void
  /** Delete or Backspace on selected nodes (edges are never deleted by key). */
  onNodesDelete?: (ids: string[]) => void
  /** Zoom in, zoom out, fit, the map of a long graph and, when given, laying the nodes out again. */
  controls?: { zoomIn: string; zoomOut: string; fit: string; map: string; arrange?: { label: string; onPress: () => void } }
  /** Fit the view again whenever this changes (a routine just opened). */
  fitKey?: string | number
  /** Names the canvas for assistive technology. */
  label?: string
}

const SIDE = { top: Position.Top, bottom: Position.Bottom }

/** The card node: the screen's own body and the connection points. */
function CardNode({ data }: NodeProps<Node<{ body?: ReactNode; handles?: FlowHandle[] }>>) {
  return (
    <>
      {data.handles?.map((h) => (
        <Handle key={h.id} id={h.id} type={h.type} position={SIDE[h.side]} style={h.at === undefined ? undefined : { left: `${h.at * 100}%` }} />
      ))}
      {data.body}
    </>
  )
}

const NODE_TYPES = { card: CardNode }

/** Air around the graph, and never larger than life: a short flow is not blown up to fill the canvas. */
const FIT = { padding: 0.15, maxZoom: 1 }
/** A graph this small is all on screen: a map of it says nothing. */
const MAP_FROM = 8

function Controls({ labels }: { labels: NonNullable<FlowCanvasProps["controls"]> }) {
  const flow = useReactFlow()
  return (
    <div className="absolute bottom-3 left-3 z-5 flex flex-col gap-0.5 rounded-toolbar border border-border-floating bg-float p-1">
      <IconButton icon={Plus} size="sm" label={labels.zoomIn} onPress={() => void flow.zoomIn({ duration: 150 })} />
      <IconButton icon={Minus} size="sm" label={labels.zoomOut} onPress={() => void flow.zoomOut({ duration: 150 })} />
      <IconButton icon={Maximize} size="sm" label={labels.fit} onPress={() => void flow.fitView({ duration: 200, ...FIT })} />
      {labels.arrange && <IconButton icon={Grid2x2} size="sm" label={labels.arrange.label} onPress={labels.arrange.onPress} />}
    </div>
  )
}

function Fit({ fitKey }: { fitKey: string | number | undefined }) {
  const flow = useReactFlow()
  const last = useRef<string | number | undefined>(undefined)
  useEffect(() => {
    if (fitKey === undefined || last.current === fitKey) return
    last.current = fitKey
    // After the nodes are measured: React Flow fits what it already knows.
    const id = requestAnimationFrame(() => void flow.fitView(FIT))
    return () => cancelAnimationFrame(id)
  }, [fitKey, flow])
  return null
}

function Canvas(props: FlowCanvasProps) {
  const { renderNode, onNodesMoved, onConnectHandles, isConnectionValid, onSelectionChange, onNodeOpen, onNodesDelete, controls, fitKey, label } = props
  const stepFlow = renderNode !== undefined
  const [own, setOwn, ownChange] = useNodesState<FlowNode>([])

  // The step flow keeps positions and selection itself while dragging; what the screen gives is what is drawn.
  const given = useMemo(
    () => (renderNode ? props.nodes.map((n) => ({ ...n, type: "card", data: { ...n.data, body: renderNode(n) } })) : props.nodes),
    [props.nodes, renderNode]
  )
  useEffect(() => {
    if (!stepFlow) return
    setOwn((current) => given.map((n) => ({ ...n, selected: current.find((c) => c.id === n.id)?.selected })))
  }, [given, stepFlow, setOwn])

  const onDragStop = useCallback(
    (_: unknown, __: FlowNode, dragged: FlowNode[]) => onNodesMoved?.(dragged.map((n) => ({ id: n.id, x: n.position.x, y: n.position.y }))),
    [onNodesMoved]
  )
  const selection = useCallback(({ nodes }: { nodes: FlowNode[] }) => onSelectionChange?.(nodes.map((n) => n.id)), [onSelectionChange])

  return (
    // biome-ignore lint/a11y/useSemanticElements: a `fieldset` brings form semantics and its own border and sizing; this only names the canvas.
    <div className="zr-flow" style={{ width: "100%", height: "100%" }} role="group" aria-label={label}>
      <ReactFlow
        nodes={stepFlow ? own : props.nodes}
        edges={props.edges}
        nodeTypes={NODE_TYPES}
        onNodesChange={stepFlow ? ownChange : props.onNodesChange}
        onEdgesChange={props.onEdgesChange}
        onConnect={(c) => {
          props.onConnect?.(c)
          if (c.source && c.target) onConnectHandles?.({ source: c.source, sourceHandle: c.sourceHandle, target: c.target })
        }}
        isValidConnection={isConnectionValid ? (c) => isConnectionValid({ source: c.source, sourceHandle: c.sourceHandle ?? null, target: c.target }) : undefined}
        onNodeDragStop={onNodesMoved ? onDragStop : undefined}
        onSelectionChange={onSelectionChange ? selection : undefined}
        onNodeDoubleClick={onNodeOpen ? (_, node) => onNodeOpen(node.id) : undefined}
        onNodesDelete={onNodesDelete ? (deleted) => onNodesDelete(deleted.map((n) => n.id)) : undefined}
        onlyRenderVisibleElements={props.onlyVisible}
        className="dark"
        fitView
        fitViewOptions={FIT}
        attributionPosition="bottom-right"
        proOptions={{ hideAttribution: false }}
      >
        <Background />
        {controls && <Controls labels={controls} />}
        {controls && props.nodes.length >= MAP_FROM && <MiniMap pannable zoomable position="top-right" ariaLabel={controls.map} className="overflow-hidden rounded-menu border border-border" bgColor="var(--color-bg-surface)" maskColor="var(--color-bg-control)" nodeColor="var(--color-text-dim)" nodeBorderRadius={12} />}
        <Fit fitKey={fitKey} />
      </ReactFlow>
    </div>
  )
}

export function FlowCanvas(props: FlowCanvasProps) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  )
}

export interface FlowView {
  x: number
  y: number
  zoom: number
}

interface FlowMapProps {
  /** Names the map for assistive technology. */
  label: string
  cards: ReadonlyArray<{ id: string; x: number; y: number; width: number; height: number; body: ReactNode }>
  /** What is drawn between the cards, in their own coordinates (svg); it takes no press. */
  lines: ReactNode
  /** What to show, for the map's size and its zoom now. Shown again when `viewKey` or the width changes; between them the person moves it. */
  view: (size: { width: number; height: number }, zoom: number) => FlowView
  viewKey: string
  /** "See all" */
  fit: FlowMapProps["view"]
  zoom: { min: number; max: number }
  words: { fit: string; zoomIn: string; zoomOut: string }
  /** A button before the others, when there is somewhere to go. */
  first?: ReactNode
}

const STILL: never[] = []

function MapCanvas({ label, cards, lines, view, viewKey, fit, zoom, words, first }: FlowMapProps) {
  const flow = useReactFlow()
  const box = useRef<HTMLDivElement>(null)
  const latest = useRef(view)
  latest.current = view
  const show = useCallback((of: FlowMapProps["view"], moves: boolean) => {
    const el = box.current
    if (!el) return
    const { x, y, zoom } = of({ width: el.clientWidth, height: el.clientHeight }, flow.getZoom())
    void flow.setViewport({ x, y, zoom }, { duration: moves && animates() ? 280 : 0 })
  }, [flow])
  const started = useRef(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `viewKey` is what asks for the view again.
  useEffect(() => {
    // After the page is laid out: what opened beside the map has taken its room.
    const id = requestAnimationFrame(() => {
      show(latest.current, started.current)
      started.current = true
    })
    return () => cancelAnimationFrame(id)
  }, [viewKey, show])
  useEffect(() => {
    const el = box.current
    if (!el) return
    let width = el.clientWidth
    const watch = new ResizeObserver(() => {
      if (el.clientWidth === width) return
      width = el.clientWidth
      show(latest.current, started.current)
    })
    watch.observe(el)
    return () => watch.disconnect()
  }, [show])
  const nodes = useMemo(() => cards.map(({ id, x, y, width, height, body }) => ({ id, type: "card", position: { x, y }, width, height, data: { body } })), [cards])
  return (
    // biome-ignore lint/a11y/useSemanticElements: a `fieldset` brings form semantics and its own border and sizing; this only names the map.
    <div ref={box} className="zr-flow relative size-full" role="group" aria-label={label}>
      <ReactFlow
        nodes={nodes}
        edges={STILL}
        nodeTypes={NODE_TYPES}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        elementsSelectable={false}
        deleteKeyCode={null}
        zoomOnDoubleClick={false}
        minZoom={zoom.min}
        maxZoom={zoom.max}
        className="dark"
        attributionPosition="bottom-right"
        proOptions={{ hideAttribution: false }}
      >
        <Background />
        <ViewportPortal>{lines}</ViewportPortal>
      </ReactFlow>
      <div className="absolute bottom-3.5 left-1/2 z-5 flex -translate-x-1/2 items-center gap-0.5 rounded-toolbar border border-border-floating bg-float p-1 shadow-float">
        {first}
        <IconButton icon={FitIcon} size="md" iconSize={18} label={words.fit} onPress={() => show(fit, true)} />
        <IconButton icon={Minus} size="md" iconSize={18} label={words.zoomOut} onPress={() => void flow.zoomOut({ duration: 150 })} />
        <IconButton icon={Plus} size="md" iconSize={18} label={words.zoomIn} onPress={() => void flow.zoomIn({ duration: 150 })} />
      </div>
    </div>
  )
}

export function FlowMap(props: FlowMapProps) {
  return (
    <ReactFlowProvider>
      <MapCanvas {...props} />
    </ReactFlowProvider>
  )
}
