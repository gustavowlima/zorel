import type { Memory, MemoryMap, Page } from "@zorel/contracts"
import { formatAge, t } from "@zorel/i18n"
import { seedBody, step } from "@zorel/ui/memory-map"
import { useMemo, useState } from "react"
import { ScrollView, StyleSheet, View } from "react-native"
import Svg, { Circle, Line } from "react-native-svg"
import { useLink } from "./link"
import { Markdown } from "./markdown-view"
import { getMemoryMap, listPages, setPagePinned } from "./server"
import { color, margin, space } from "./theme"
import { Button } from "./ui-buttons"
import { Empty, Notice, Sheet, SkeletonRows } from "./ui-feedback"
import { Card, Row, Section } from "./ui-lists"
import { useLoad } from "./use-load"

type Props = { query: string; owner: (scope: string) => string }
const includes = (text: string, query: string) => text.toLocaleLowerCase().includes(query)

export function MemoryPages({ query, owner }: Props) {
  const { device, report } = useLink()
  const pages = useLoad(listPages, [], { focus: true })
  const [selected, setSelected] = useState<Page>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const shown = pages.data?.filter((p) => includes(`${p.title} ${p.body} ${owner(p.scope)}`, query)).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt)
  const pin = async () => {
    if (!device || !selected || busy) return
    setBusy(true)
    setFailed(false)
    try {
      setSelected(await setPagePinned(device, selected.id, !selected.pinned))
      pages.reload()
    } catch (error) {
      report(error)
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  if (pages.failed) return <Notice tone="danger" text={t("common.loadFailed")} action={{ label: t("common.retry"), onPress: pages.reload }} />
  if (!shown) return <SkeletonRows count={3} label={t("mobile.memory.loading")} />
  return (
    <>
      {shown.length ? <Card divided>
        {shown.map((page) => <Row key={page.id} title={page.title} sub={[owner(page.scope), formatAge(page.updatedAt), page.pinned && t("mobile.memory.pinned")].filter(Boolean).join(" · ")} onPress={() => { setFailed(false)
          setSelected(page) }} />)}
      </Card> : <Empty scene="memory" title={t(query ? "memory.noMatch" : "pages.emptyTitle")} />}
      <Sheet open={!!selected} onClose={() => !busy && setSelected(undefined)} title={selected?.title ?? ""} closeLabel={t("common.close")} leading={{ label: t("common.close"), onPress: () => !busy && setSelected(undefined) }}>
        {selected && <>
          {failed && <Notice tone="danger" text={t("mobile.memory.offline")} />}
          <ScrollView style={styles.page}><Markdown text={selected.body} /></ScrollView>
          <Button variant="secondary" label={t(selected.pinned ? "pages.unpin" : "pages.pin")} onPress={() => void pin()} busy={busy} />
        </>}
      </Sheet>
    </>
  )
}

export function MemoryGraph({ query, owner, memories }: Props & { memories: readonly Memory[] }) {
  const map = useLoad(getMemoryMap, [], { focus: true })
  const [selected, setSelected] = useState<string>()
  const points = useMemo(() => map.data?.points.filter((p) => includes(`${p.name} ${owner(p.scope)}`, query)), [map.data, query, owner])
  const point = map.data?.points.find((p) => p.id === selected)
  const links = map.data?.links.flatMap((link) => {
    if (link.a !== selected && link.b !== selected) return []
    const other = map.data?.points.find((p) => p.id === (link.a === selected ? link.b : link.a))
    return other ? [{ other, rel: link.rel }] : []
  })
  if (map.failed) return <Notice tone="danger" text={t("common.loadFailed")} action={{ label: t("common.retry"), onPress: map.reload }} />
  if (!map.data || !points) return <SkeletonRows count={3} label={t("mobile.memory.loading")} />
  if (!points.length) return <Empty scene="memory" title={t(query ? "memory.noMatch" : "memory.mapEmpty")} />
  return (
    <>
      <Graph points={points} links={map.data.links} selected={selected} onSelect={setSelected} />
      {point && <Card divided>
        <Section title={point.name} />
        {links?.map(({ other, rel }) => <Row key={other.id + rel} title={other.name} sub={rel || owner(other.scope)} onPress={() => setSelected(other.id)} />)}
        {memories.filter((m) => m.state === "active" && point.memoryIds.includes(m.id)).map((m) => <View key={m.id} style={styles.fact}><Markdown text={m.text} /></View>)}
      </Card>}
      <Card divided>
        {points.map((p) => <Row key={p.id} title={p.name} sub={owner(p.scope)} selected={p.id === selected} onPress={() => setSelected(p.id)} />)}
      </Card>
    </>
  )
}

function Graph({ points, links, selected, onSelect }: { points: typeof MemoryMap.Type.points; links: typeof MemoryMap.Type.links; selected: string | undefined; onSelect: (id: string) => void }) {
  const graph = useMemo(() => {
    // shortcut: the overview draws the first 32 matching points to bound the force layout on phones, use search or the full list for other points.
    const shown = points.slice(0, 32)
    const indices = new Map(shown.map((p, i) => [p.id, i]))
    const edges = links.flatMap(({ a, b }) => {
      const from = indices.get(a)
      const to = indices.get(b)
      return from === undefined || to === undefined ? [] : [[from, to] as const]
    })
    const bodies = shown.map((_, i) => seedBody(i))
    const visible = shown.map(() => true)
    for (let i = 0; i < 80; i++) step(bodies, edges, visible)
    const extent = Math.max(50, ...bodies.map(({ x, y }) => Math.max(Math.abs(x), Math.abs(y))))
    return { shown, edges, bodies, extent }
  }, [points, links])
  const side = graph.extent + 20
  return (
    <Svg width="100%" height={220} viewBox={`${-side} ${-side} ${side * 2} ${side * 2}`} accessibilityLabel={t("memory.mapLabel")}>
      {/* biome-ignore lint/suspicious/noArrayIndexKey: edges have no id; a pair can repeat, so the index keeps the key unique */}
      {graph.edges.map(([a, b], i) => <Line key={`${a}-${b}-${i}`} x1={graph.bodies[a]!.x} y1={graph.bodies[a]!.y} x2={graph.bodies[b]!.x} y2={graph.bodies[b]!.y} stroke={color.muted} />)}
      {graph.shown.map((p, i) => <Circle key={p.id} cx={graph.bodies[i]!.x} cy={graph.bodies[i]!.y} r={Math.min(14, 6 + p.facts)} fill={p.id === selected ? color.accent : color.secondary} onPress={() => onSelect(p.id)} />)}
    </Svg>
  )
}

const styles = StyleSheet.create({
  page: { maxHeight: 420 },
  fact: { paddingHorizontal: margin.card, paddingVertical: space.s }
})
