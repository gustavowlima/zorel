// The flow editor's state (apps/desktop routines/flow/editor.rs): a routine's steps and where its result goes, as edited
// and as saved; a new routine's draft; what the engine refused; kept drafts; the connectors' tools; test results.
import { EngineError } from "@zorel/client"
import { t } from "@zorel/i18n"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { engine } from "../../../engine"
import type { Agent, Routine, Server } from "../data"
import { tk } from "../i18n"
import { oncePassed, weeklyCron } from "../week"
import { deliveryOf, deliveryPatch, freshDelivery, needsPage, type Delivery } from "./delivery"
import { firstTodo, missingPick, type Todo } from "./draft"
import * as keep from "./keep"
import { first, text, trigger, validate, withConfig, type Graph, type Kind, type Problem } from "./model"

export type CatalogTool = Awaited<ReturnType<typeof engine.routines.catalog>>["tools"][number]
export type Catalog = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; tools: CatalogTool[]; error: string | null }
export type Tested =
  | { kind: "running" }
  | { kind: "failed" }
  | { kind: "step"; output: string; dry: boolean; error: string | null }
  | { kind: "trigger"; items: Array<{ preview: string; verdict: string }>; times: number[]; note: string | null; first: boolean }

export interface Failure { message: string; node?: string; conflict: boolean }
interface PageRef { id: string; scope: string; title: string }
export interface ChatRef { id: string; title: string; at: number }

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const plain = (g: unknown): Graph => structuredClone(g) as Graph

/** Whether the routine runs on what a connector or a script sends (look first only then). */
export const outside = (g: Graph): boolean => ["watch", "message", "webhook"].includes(text(trigger(g) ?? { id: "", kind: "trigger", x: 0, y: 0, config: {} }, "on"))

interface EditorOpts {
  id: string | undefined
  /** A new routine opens on what the agent should do. */
  openFirst: boolean
  /** A new routine: from an agent's page, or an empty slot on the week (weekday as cron counts it, minutes after midnight). */
  agent?: string
  slot?: { day: number; minutes: number }
  /** A suggested routine: its name and what the agent step asks. A kept draft wins over it. */
  starter?: { name: string; prompt: string }
  routines: readonly Routine[]
  agents: readonly Agent[]
}

export function useFlowEditor({ id, openFirst, agent: fixedAgent, slot, starter, routines, agents }: EditorOpts) {
  const isNew = id === undefined
  const [kept, setKept] = useState(keep.load)
  const [graph, setGraph] = useState<Graph | null>(null)
  const [saved, setSaved] = useState<Graph | null>(null)
  const [version, setVersion] = useState<number | null>(null)
  const [delivery, setDelivery] = useState<Delivery | null>(null)
  const [deliverySaved, setDeliverySaved] = useState<Delivery | null>(null)
  const [name, setName] = useState("")
  const [agent, setAgent] = useState("")
  const [failure, setFailure] = useState<Failure | null>(null)
  const [loadFailed, setLoadFailed] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [restored, setRestored] = useState(false)
  const [busy, setBusy] = useState(false)
  const [tried, setTried] = useState(false)
  const [adding, setAdding] = useState<Graph["nodes"][number] | null>(null)
  const [tests, setTests] = useState<Record<string, Tested>>({})
  const [catalogs, setCatalogs] = useState<Record<string, Catalog>>({})
  const [servers, setServers] = useState<Server[]>([])
  const [pages, setPages] = useState<PageRef[]>([])
  const [chats, setChats] = useState<ChatRef[]>([])
  const [crews, setCrews] = useState<ReadonlyArray<{ id: string; agentIds: readonly string[] }>>([])
  const [initial, setInitial] = useState<Graph | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  const update = useCallback((next: Kept) => { setKept(next); keep.save(next) }, [])
  type Kept = ReturnType<typeof keep.load>

  // What is read around the steps: the connectors, the pages a run may keep up to date, the chats a run can happen in.
  useEffect(() => {
    let live = true
    const log = (what: string) => (e: Error) => console.error(`routines: reading ${what} failed`, e)
    void engine.routines.servers().then((s) => live && setServers([...s]), log("connectors"))
    void engine.routines.pages().then((p) => live && setPages(p.map((x) => ({ id: x.id, scope: x.scope, title: x.title }))), log("pages"))
    void engine.projects.list().then((p) => live && setCrews(p.map((x) => ({ id: x.id, agentIds: x.agentIds }))), log("projects"))
    void engine.routines.chats().then((c) => live && setChats(c.map((x) => ({ id: x.id, title: x.title, at: x.lastAt ?? x.createdAt }))), log("chats"))
    return () => { live = false }
  }, [])

  // Open: a saved routine's flow, or a new routine's first steps (a kept draft comes back).
  useEffect(() => {
    let live = true
    setGraph(null); setSaved(null); setFailure(null); setLoadFailed(null); setTests({}); setAdding(null); setOpen(null); setRestored(false)
    if (id === undefined) {
      const k = slot && !starter ? undefined : kept.new[""]
      const keptOk = k && (!fixedAgent || k.agentId === fixedAgent) ? k : undefined
      const triggerConfig = slot ? { on: "schedule", cron: weeklyCron([slot.day], Math.floor(slot.minutes / 60), slot.minutes % 60) } : { on: "manual" }
      const blank = first(triggerConfig)
      const start = starter ? withConfig(blank, "agent1", (c) => { c.prompt = starter.prompt }) : blank
      const firstAgent = agents.find((a) => a.archivedAt === null && !a.builtin)?.id ?? ""
      setAgent(fixedAgent ?? (keptOk && agents.some((a) => a.id === keptOk.agentId && a.archivedAt === null) ? keptOk.agentId : firstAgent))
      setName(keptOk?.name ?? starter?.name ?? "")
      setInitial(start)
      setGraph(keptOk ? keptOk.steps : start)
      setDelivery(keptOk ? keptOk.delivery : freshDelivery())
      setDeliverySaved(freshDelivery())
      setVersion(null)
      setRestored(!!keptOk)
      // The one thing it can't do without: what the agent should do. The trigger says itself in its own line.
      if (openFirst) setOpen((keptOk?.steps ?? start).nodes.find((n) => n.kind === "agent")?.id ?? null)
      return
    }
    const routine = routines.find((r) => r.id === id)
    engine.routines.flow(id).then(
      (flow) => {
        if (!live) return
        const g = plain(flow.graph)
        const d = routine ? deliveryOf(routine) : freshDelivery()
        const edit = kept.edits[id]
        const restore = edit && edit.base === flow.version
        setVersion(flow.version); setSaved(g); setDeliverySaved(d)
        setGraph(restore ? edit.graph : g)
        setDelivery(restore ? edit.delivery : d)
        setRestored(!!restore)
      },
      (e: Error) => live && setLoadFailed(e.message)
    )
    return () => { live = false }
  }, [id, reloadTick, fixedAgent, slot?.day, slot?.minutes, agents.length > 0, routines.length > 0])

  const agentRow = useMemo(() => agents.find((a) => a.id === (isNew ? agent : routines.find((r) => r.id === id)?.agentId)), [agents, agent, isNew, routines, id])
  // The projects the step's agent was added to (spec 041): their pages and connectors are in its reach.
  const homes = useMemo(() => crews.filter((p) => agentRow !== undefined && p.agentIds.includes(agentRow.id)).map((p) => p.id), [crews, agentRow])

  const steps = graph !== null && saved !== null && !same(graph, saved)
  const dirty = steps || (delivery !== null && !same(delivery, deliverySaved))
  const typed = isNew && (name !== "" || (graph !== null && initial !== null && !same(graph, initial)) || (delivery !== null && !same(delivery, freshDelivery())))

  // Keep what was typed: a draft, or a saved routine's unsaved edits (offered back only at the version they were made on).
  useEffect(() => {
    if (graph === null || delivery === null) return
    if (isNew) {
      const next = { ...kept.new }
      if (typed) next[""] = { agentId: agent, name, steps: graph, delivery }
      else delete next[""]
      if (!same(next, kept.new)) update({ ...kept, new: next })
    } else if (id) {
      const edits = { ...kept.edits }
      if (dirty) edits[id] = { base: version, graph, delivery }
      else delete edits[id]
      if (!same(edits, kept.edits)) update({ ...kept, edits })
    }
  }, [graph, delivery, name, agent, typed, dirty, isNew, id, version, kept, update])

  const edit = useCallback((change: (g: Graph) => Graph) => {
    setGraph((g) => (g ? change(g) : g))
    setFailure(null)
  }, [])
  const set = useCallback((node: string, field: string, value: unknown) => edit((g) => withConfig(g, node, (c) => { if (value === undefined) delete c[field]; else c[field] = value })), [edit])
  const config = useCallback((node: string, change: (c: Record<string, unknown>) => void) => edit((g) => withConfig(g, node, change)), [edit])
  const changeDelivery = useCallback((change: (d: Delivery) => void) => setDelivery((d) => { if (!d) return d; const next = structuredClone(d); change(next); return next }), [])

  const refused = useCallback((e: unknown) => {
    const body = e instanceof EngineError ? (e.body as { _tag?: string; nodeId?: string; message?: string } | undefined) : undefined
    const tag = body?._tag ?? ""
    const node = body?.nodeId
    const message = tag === "FlowConflict" ? t("flows.conflict") : tag === "FlowInvalid" || tag === "RoutineInvalid" ? body?.message ?? t("flows.saveFailed") : t("flows.saveFailed")
    if (node) setOpen(node)
    setFailure({ message, node, conflict: tag === "FlowConflict" })
  }, [])

  /** Saves what changed: the steps as a new version, then where the result goes. */
  const save = useCallback(async () => {
    if (!graph || !id || !delivery) return
    setBusy(true)
    const sent = graph
    const sentDelivery = delivery
    try {
      if (steps) {
        try {
          const v = await engine.routines.saveFlow(id, sent, version)
          setVersion(v.version); setSaved(sent)
        } catch (e) { refused(e); return }
      }
      if (!same(delivery, deliverySaved)) {
        try { await engine.routines.update(id, deliveryPatch(sentDelivery, outside(sent))); setDeliverySaved(sentDelivery) } catch { setFailure({ message: t("routines.saveFailed"), conflict: false }); return }
      }
      setFailure(null); setRestored(false)
    } finally { setBusy(false) }
  }, [graph, id, delivery, deliverySaved, steps, version, refused])

  const discard = useCallback(() => {
    if (!saved) return
    setGraph(saved); setDelivery(deliverySaved); setAdding(null); setFailure(null); setRestored(false)
  }, [saved, deliverySaved])

  const todo = useMemo((): Todo | undefined => {
    if (!isNew || !graph) return undefined
    const trig = trigger(graph)
    const problem: Problem | null = validate(graph)
    return firstTodo({
      adding: adding !== null,
      name,
      agent,
      triggerOn: trig ? text(trig, "on") : "manual",
      past: !!trig && text(trig, "on") === "once" && oncePassed(text(trig, "date"), text(trig, "time"), Date.now()),
      pick: delivery ? missingPick(delivery.channels, delivery.page, delivery.runIn, delivery.runChat) : undefined,
      problem
    })
  }, [isNew, graph, adding, name, agent, delivery])

  /** New routine › Create: the routine, then its steps as version 1, then where its result goes. Steps refused: nothing half made stays. */
  const create = useCallback(async (): Promise<string | undefined> => {
    setTried(true)
    if (todo || !graph || !delivery || busy) return undefined
    setBusy(true); setFailure(null)
    // The routine's own prompt: its first agent step's (the steps are what run).
    const prompt = graph.nodes.filter((n) => n.kind === "agent").map((n) => text(n, "prompt").trim()).find((p) => p) ?? name.trim()
    try {
      const made = await engine.routines.create({ agentId: agent, name: name.trim(), prompt, cron: null, webhook: false })
      try {
        await engine.routines.saveFlow(made.id, graph, null)
      } catch (e) {
        await engine.routines.remove(made.id).catch((x) => console.error("routines: taking back a refused routine failed", x))
        refused(e)
        return undefined
      }
      if (!same(delivery, freshDelivery())) {
        await engine.routines.update(made.id, deliveryPatch(delivery, outside(graph))).catch(() => setFailure({ message: t("routines.saveFailed"), conflict: false }))
      }
      const next = { ...kept.new }; delete next[""]
      update({ ...kept, new: next })
      return made.id
    } catch (e) {
      refused(e)
      setFailure((f) => f ?? { message: t("routines.createFailed"), conflict: false })
      return undefined
    } finally { setBusy(false) }
  }, [todo, graph, delivery, busy, name, agent, kept, update, refused])

  const startOver = useCallback(() => {
    const next = { ...kept.new }; delete next[""]
    update({ ...kept, new: next })
    setName(""); setReloadTick((n) => n + 1)
  }, [kept, update])

  // ----- connectors' tools -----
  const catalogsRef = useRef(catalogs)
  catalogsRef.current = catalogs
  const loadCatalog = useCallback((server: string) => {
    const agentId = agentRow?.id
    if (!agentId || catalogsRef.current[server]) return
    setCatalogs((c) => ({ ...c, [server]: { kind: "loading" } }))
    engine.routines.catalog(server, agentId).then(
      (r) => setCatalogs((c) => ({ ...c, [server]: { kind: "ready", tools: [...r.tools], error: r.error } })),
      () => setCatalogs((c) => ({ ...c, [server]: { kind: "failed" } }))
    )
  }, [agentRow?.id])
  // Another agent sees other tools.
  useEffect(() => setCatalogs({}), [agentRow?.id])

  const setArgsJson = useCallback((json: boolean) => update({ ...kept, argsJson: json }), [kept, update])

  // ----- tests -----
  const test = useCallback(async (node: string, isTrigger: boolean) => {
    if (!graph) return
    setTests((t0) => ({ ...t0, [node]: { kind: "running" } }))
    try {
      let result: Tested
      if (isTrigger) {
        const r = id
          ? await engine.routines.testTrigger(id, graph)
          : await engine.routines.testNewTrigger(agent, graph.nodes.find((n) => n.kind === "agent" && text(n, "prompt").trim())?.config.prompt as string ?? "-", trigger(graph)?.config ?? {})
        result = { kind: "trigger", items: r.items.map((i) => ({ ...i })), times: [...r.times], note: r.note, first: r.first }
      } else {
        const r = await engine.routines.testStep(id!, graph, node)
        result = { kind: "step", output: r.output, dry: r.dry, error: r.error }
      }
      setTests((t0) => ({ ...t0, [node]: result }))
    } catch {
      setTests((t0) => ({ ...t0, [node]: { kind: "failed" } }))
    }
  }, [graph, id, agent])

  const testDestination = useCallback(async () => {
    if (!adding || !id) return
    const c = adding.config
    setTests((t0) => ({ ...t0, dest: { kind: "running" } }))
    try {
      const r = await engine.routines.testDelivery(id, { serverId: c.serverId, tool: c.tool, args: c.args, textField: c.textField })
      setTests((t0) => ({ ...t0, dest: { kind: "step", output: r.output, dry: r.dry, error: r.error } }))
    } catch { setTests((t0) => ({ ...t0, dest: { kind: "failed" } })) }
  }, [adding, id])

  return {
    routineId: id, routinesList: routines, isNew, graph, saved, version, delivery, name, agent, failure, loadFailed, open, restored, busy, tried, adding, tests, catalogs, servers, pages, chats, dirty, steps, todo, agentRow, homes,
    argsJson: kept.argsJson,
    setName, setAgent: (a: string) => { setAgent(a); setCatalogs({}) }, setOpen, setAdding, setFailure, edit, set, config, changeDelivery, save, create, discard, startOver, loadCatalog, setArgsJson, test, testDestination,
    clearTest: (k: string) => setTests((t0) => { const n = { ...t0 }; delete n[k]; return n }),
    reload: () => setReloadTick((n) => n + 1),
    blocked: !dirty || (graph !== null && validate(graph) !== null) || busy || adding !== null || (delivery !== null && needsPage(delivery))
  }
}
export type FlowEditorState = ReturnType<typeof useFlowEditor>
export { tk, type Kind }
