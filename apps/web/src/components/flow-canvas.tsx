// The flow canvas (spec 036 D8): React Flow behind our own component, so a screen never imports the library and it can
// be replaced (Konva, PixiJS or a whiteboard library if a DOM canvas proves too slow or a whiteboard comes). Nodes are DOM, edges SVG.
//
// Two ways to use it. The plain one hands React Flow's own node and edge shapes through (`onNodesChange`, ...). The
// step-flow one (routines) is library-free: give `renderNode` and nodes whose `data.handles` list their connection
// points, and listen to `onNodesMoved`, `onConnectHandles`, `onSelectionChange`, `onNodeOpen` and `onNodesDelete`; the
// canvas keeps positions while dragging, draws the zoom controls and the map, and fits the view when `fitKey` changes.
import {
  Background,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type OnConnect,
  type OnEdgesChange,
  type OnNodesChange
} from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import { Maximize, Minus, Plus } from "@zorel/icons"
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
  /** Zoom in, zoom out, fit and the map of the graph. */
  controls?: { zoomIn: string; zoomOut: string; fit: string; map: string }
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

function Controls({ labels }: { labels: NonNullable<FlowCanvasProps["controls"]> }) {
  const flow = useReactFlow()
  return (
    <div className="zr-flow-controls">
      <button type="button" className="zr-flow-control" aria-label={labels.zoomIn} onClick={() => void flow.zoomIn({ duration: 150 })}><Plus size={16} aria-hidden /></button>
      <button type="button" className="zr-flow-control" aria-label={labels.zoomOut} onClick={() => void flow.zoomOut({ duration: 150 })}><Minus size={16} aria-hidden /></button>
      <button type="button" className="zr-flow-control" aria-label={labels.fit} onClick={() => void flow.fitView({ duration: 200, padding: 0.2 })}><Maximize size={16} aria-hidden /></button>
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
    const id = requestAnimationFrame(() => void flow.fitView({ padding: 0.2 }))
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
        fitViewOptions={{ padding: 0.2 }}
        proOptions={{ hideAttribution: false }}
      >
        <Background />
        {controls && <Controls labels={controls} />}
        {controls && <MiniMap pannable zoomable ariaLabel={controls.map} />}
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
