// Artefatos on the phone (spec 044, read-only): the list by day, and a viewer per kind. Nothing here changes an artifact;
// editing, sharing and trashing stay on the computer.
import { boardTexts } from "@zorel/board-core/json"
import type { ArtifactMeta } from "@zorel/contracts/artifacts"
import { sheetPreview } from "@zorel/sheet-core/preview"
import { router, useLocalSearchParams } from "expo-router"
import { Image, ScrollView, StyleSheet, View } from "react-native"
import { artifactPicture, artifactText, listArtifacts } from "./artifacts-api"
import { m } from "./artifacts-messages"
import { artifactGroups, VIEWER_OF, type Viewer } from "./artifacts-view"
import { PlaceGate } from "./chats"
import { Chevron } from "./icons"
import { useLink } from "./link"
import { Markdown } from "./markdown-view"
import { BackTop, PlaceTop } from "./nav"
import { PlaceScreen, PlaceScroll } from "./place-scroll"
import { rowTime } from "./rows"
import { color, kindColor, margin, radius, space } from "./theme"
import { CenterSpinner, Empty, Notice } from "./ui-feedback"
import { Card, Row, Section } from "./ui-lists"
import { T } from "./ui-text"
import { useLoad } from "./use-load"

/** The leading mark of a row: a small page in the kind's identity colour (the kind's word is in the row's sub, so colour is never the only cue). */
function KindTile({ kind }: { kind: ArtifactMeta["kind"] }) {
  const tint = kindColor[kind]
  return (
    <View style={[styles.tile, { backgroundColor: `${tint}29` }]}>
      <View style={[styles.page, { borderColor: tint }]} />
    </View>
  )
}

const GROUP_TITLE = { today: "today", week: "week", older: "older" } as const

export function ArtifactsScreen() {
  return (
    <PlaceGate>
      <ArtifactsList />
    </PlaceGate>
  )
}

function ArtifactsList() {
  const list = useLoad(listArtifacts, [], { focus: true })
  const groups = artifactGroups(list.data ?? [])
  return (
    <PlaceScreen>
      <PlaceTop title={m("title")} />
      {list.data === undefined && !list.failed ? (
        <CenterSpinner label={m("loading")} />
      ) : list.data === undefined ? (
        <Notice tone="danger" text={m("failed")} action={{ label: m("retry"), onPress: list.reload }} />
      ) : groups.length === 0 ? (
        <Empty scene="artifacts" title={m("empty")} body={m("emptyHint")} />
      ) : (
        <PlaceScroll>
          {groups.map((g) => (
            <View key={g.key} style={styles.group}>
              <Section title={m(GROUP_TITLE[g.key])} />
              <Card divided>
                {g.items.map((a) => (
                  <Row
                    key={a.id}
                    title={a.title}
                    sub={`${m(`kind.${a.kind}`)} · ${rowTime(a.updatedAt)}`}
                    label={`${a.title}, ${m(`kind.${a.kind}`)}`}
                    lead={<KindTile kind={a.kind} />}
                    trailing={<Chevron direction="right" size={14} color={color.dim} />}
                    onPress={() => router.push({ pathname: "/artifact/[id]", params: { id: a.id } })}
                  />
                ))}
              </Card>
            </View>
          ))}
        </PlaceScroll>
      )}
    </PlaceScreen>
  )
}

export function ArtifactScreen() {
  return (
    <PlaceGate>
      <ArtifactDetail />
    </PlaceGate>
  )
}

function ArtifactDetail() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const meta = useLoad(async (d) => (await listArtifacts(d)).find((a) => a.id === id) ?? null, [id])
  return (
    <PlaceScreen>
      <BackTop place={m("back")} title={meta.data?.title ?? ""} sub={meta.data ? `${m(`kind.${meta.data.kind}`)} · ${m("viewOnly")}` : undefined} />
      {meta.data === undefined && !meta.failed ? (
        <CenterSpinner label={m("loading")} />
      ) : meta.data ? (
        <Body meta={meta.data} />
      ) : (
        <Notice tone="danger" text={m("unreadable")} action={{ label: m("retry"), onPress: meta.reload }} />
      )}
    </PlaceScreen>
  )
}

// One body per viewer (a lookup, never a chain on the kind).
const BODY: Record<Viewer, (props: { id: string; text: string | undefined; picture: string | undefined }) => React.ReactNode> = {
  markdown: ({ text }) => <Markdown text={text ?? ""} />,
  sheet: ({ text }) => <SheetBody text={text ?? ""} />,
  board: ({ text }) => <BoardBody text={text ?? ""} />,
  image: ({ picture }) => (picture ? <Image source={{ uri: picture }} resizeMode="contain" style={styles.image} /> : null),
  computer: () => <Empty scene="artifacts" title={m("onComputer")} />
}

function Body({ meta }: { meta: ArtifactMeta }) {
  const { device } = useLink()
  const viewer = VIEWER_OF[meta.kind]
  const content = useLoad(
    async (d) => (viewer === "image" ? { picture: await artifactPicture(d, meta.id) } : viewer === "computer" ? {} : { text: await artifactText(d, meta.id) }),
    [meta.id, viewer]
  )
  if (!device) return null
  if (content.failed && !content.data) return <Notice tone="danger" text={m("unreadable")} action={{ label: m("retry"), onPress: content.reload }} />
  if (!content.data) return <CenterSpinner label={m("loading")} />
  const data = content.data as { text?: string; picture?: string }
  return (
    <ScrollView contentContainerStyle={styles.body}>
      {BODY[viewer]({ id: meta.id, text: data.text, picture: data.picture })}
    </ScrollView>
  )
}

function SheetBody({ text }: { text: string }) {
  const sheet = sheetPreview(text)
  if (!sheet || sheet.rows.length === 0) return <Empty scene="artifacts" title={m("emptySheet")} />
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View style={styles.table}>
        {sheet.rows.map((row, r) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a sheet's rows are positional
          <View key={r} style={styles.tr}>
            {row.map((c, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a sheet's cells are positional
              <T key={i} kind="small" numberOfLines={1} style={styles.td}>
                {c}
              </T>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  )
}

function BoardBody({ text }: { text: string }) {
  const notes = boardTexts(text)
  if (notes.length === 0) return <Empty scene="artifacts" title={m("emptyBoard")} />
  return (
    <View style={styles.notes}>
      {notes.map((n, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a board's texts have no identity besides their order
        <View key={i} style={styles.note}>
          <T kind="body">{n}</T>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  tile: { width: 28, height: 28, borderRadius: radius.control, alignItems: "center", justifyContent: "center" },
  page: { width: 12, height: 15, borderWidth: 1.5, borderRadius: 2.5 },
  group: { gap: space.s },
  body: { paddingHorizontal: margin.list, paddingBottom: space.xxl * 2, gap: space.m },
  image: { width: "100%", aspectRatio: 1, borderRadius: radius.menuItem },
  table: { borderWidth: StyleSheet.hairlineWidth, borderColor: color.border },
  tr: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth, borderColor: color.border },
  td: { width: 110, paddingHorizontal: space.s, paddingVertical: space.xs + 2 },
  notes: { gap: space.s },
  note: { padding: space.m, borderRadius: radius.menuItem, backgroundColor: color.fillFaint, borderWidth: StyleSheet.hairlineWidth, borderColor: color.border }
})
