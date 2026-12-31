// Artefatos on the phone (spec 044, read-only): the list by day, and a viewer per kind. Nothing here changes an artifact;
// editing, sharing and trashing stay on the computer.
import { boardTexts } from "@zorel/board-core/json"
import type { ArtifactMeta } from "@zorel/contracts/artifacts"
import { docMarkdown } from "@zorel/contracts/doc"
import { sheetPreview } from "@zorel/sheet-core/preview"
import { t } from "@zorel/i18n"
import { drawingOf } from "@zorel/ui/drawing/svg"
import { useLocalSearchParams } from "expo-router"
import { type ReactNode, useState } from "react"
import { Alert, Image, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native"
import { SvgXml } from "react-native-svg"
import { ArtifactCard, NUMBER } from "./artifact-card"
import { artifactBase64, artifactPicture, artifactText, getArtifact, listArtifacts } from "./artifacts-api"
import { m } from "./artifacts-messages"
import { artifactGroups, MAX_ROWS, shownDrawing, type Viewer, viewerOf } from "./artifacts-view"
import { PlaceGate } from "./chats"
import { DrawingBlock } from "./drawing"
import { Markdown } from "./markdown-view"
import { BackTop, PlaceTop } from "./nav"
import { openLink } from "./open-link"
import type { Device } from "./pairing"
import { PlaceScreen, PlaceScroll } from "./place-scroll"
import { color, margin, radius, space } from "./theme"
import { CenterSpinner, Empty, Notice } from "./ui-feedback"
import { Section } from "./ui-lists"
import { styles as ui } from "./ui-styles"
import { MONO, T } from "./ui-text"
import { useLoad } from "./use-load"
import WebContent from "./web-content"

const GROUP_TITLE = { today: "today", week: "week", older: "older" } as const

export function ArtifactsScreen() {
  return (
    <PlaceGate>
      <ArtifactsList />
    </PlaceGate>
  )
}

const CARD_MIN = 200
function ArtifactsList() {
  const list = useLoad(listArtifacts, [], { focus: true })
  const groups = artifactGroups(list.data ?? [])
  // Two cards across, or more on a tablet.
  const room = useWindowDimensions().width - margin.list * 2
  const across = Math.max(2, Math.floor(room / CARD_MIN))
  const cardW = Math.floor((room - space.m * (across - 1)) / across)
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
              <View style={styles.grid}>
                {g.items.map((a) => (
                  <ArtifactCard key={a.id} artifact={a} width={cardW} />
                ))}
              </View>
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
  const meta = useLoad((d) => getArtifact(d, id), [id])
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

type Shown = { meta: ArtifactMeta; content: string } // its text; a picture's data URI; a PDF's base64
// One body per viewer (a lookup, never a chain on the kind). A page and a PDF fill the screen and scroll by themselves.
const BODY: Record<Exclude<Viewer, "computer">, (props: Shown) => ReactNode> = {
  markdown: ({ content }) => <Scroll><Markdown text={docMarkdown(content)} /></Scroll>,
  text: ({ content }) => <Scroll><T kind="small" selectable style={styles.mono}>{content}</T></Scroll>,
  sheet: ({ content }) => <Rows rows={sheetPreview(content)?.rows ?? []} />,
  board: BoardBody,
  drawing: ({ content }) => <Scroll><DrawingBlock kind={drawingOf(undefined, content) ?? "mermaid"} text={content} code={<T kind="small" tone="secondary" selectable style={styles.mono}>{content}</T>} /></Scroll>,
  image: ({ content }) => <Scroll><Image source={{ uri: content }} resizeMode="contain" style={styles.image} /></Scroll>,
  html: (props) => <Web kind="html" {...props} />,
  pdf: (props) => <Web kind="pdf" {...props} />
}

const Scroll = ({ children }: { children: ReactNode }) => <ScrollView contentContainerStyle={styles.body}>{children}</ScrollView>

const READ: Partial<Record<Viewer, (d: Device, id: string) => Promise<string | null>>> = { image: artifactPicture, pdf: artifactBase64, computer: async () => null }

function Body({ meta }: { meta: ArtifactMeta }) {
  const viewer = viewerOf(meta)
  const content = useLoad((d) => (READ[viewer] ?? artifactText)(d, meta.id), [meta.id, viewer])
  if (content.failed && content.data === undefined) return <Notice tone="danger" text={m("unreadable")} action={{ label: m("retry"), onPress: content.reload }} />
  if (content.data === undefined) return <CenterSpinner label={m("loading")} />
  if (content.data === null || viewer === "computer") return <Empty scene="artifacts" title={m("onComputer")} />
  const Shown = BODY[viewer]
  return <Shown meta={meta} content={content.data} />
}

// A page may word its link any way: the address is shown before the phone leaves for it.
const askLink = (url: string) => Alert.alert(m("linkTitle"), url, [{ text: t("mobile.cancel"), style: "cancel" }, { text: m("linkOpen"), onPress: () => void openLink(url) }])

function Web({ kind, meta, content }: Shown & { kind: "html" | "pdf" }) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading")
  if (state === "failed") return <Empty scene="offline" title={m("unreadable")} />
  return (
    <View style={ui.grow}>
      {state === "loading" && <CenterSpinner label={m("loading")} />}
      <WebContent kind={kind} text={content} name={meta.title} large onReady={async () => setState("ready")} onFailed={async () => setState("failed")} onLink={async (url) => askLink(url)} dom={{ style: ui.grow }} />
    </View>
  )
}

const letter = (i: number): string => (i < 26 ? "" : letter(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26))
const CHAR_W = 7.5
const COL = { min: 64, max: 200 }

// A sheet (lettered columns, numbered rows), as the desktop's editor draws it.
function Rows({ rows }: { rows: ReadonlyArray<ReadonlyArray<string>> }) {
  if (rows.length === 0) return <Empty scene="artifacts" title={m("emptySheet")} />
  const shown = rows.slice(0, MAX_ROWS)
  const names = Array.from({ length: Math.max(...rows.map((r) => r.length)) }, (_, i) => letter(i))
  const widths = names.map((n, c) => Math.min(COL.max, Math.max(COL.min, Math.max(n.length, ...shown.map((r) => (r[c] ?? "").length)) * CHAR_W + space.l)))
  return (
    <ScrollView contentContainerStyle={styles.table}>
      <ScrollView horizontal>
        {/* biome-ignore-start lint/suspicious/noArrayIndexKey: rows and cells are positional */}
        <View style={styles.grid2}>
          {[names, ...shown].map((row, r) => (
            <View key={r} style={[styles.tr, r === 0 && styles.headRow]}>
              <T kind="label" tone="dim" style={styles.gutter}>
                {r === 0 ? "" : r}
              </T>
              {widths.map((width, c) => (
                <T key={c} kind="small" strong={r === 0 ? "medium" : "regular"} tone={r === 0 ? "muted" : "text"} numberOfLines={1} selectable={r > 0} style={[styles.td, { width }, r > 0 && NUMBER.test(row[c] ?? "") && styles.number]}>
                  {row[c] ?? ""}
                </T>
              ))}
            </View>
          ))}
        </View>
        {/* biome-ignore-end lint/suspicious/noArrayIndexKey: see the matching start */}
      </ScrollView>
      {rows.length > MAX_ROWS && (
        <T kind="small" tone="muted" style={ui.center}>
          {m("firstRows").replace("{rows}", String(MAX_ROWS))}
        </T>
      )}
    </ScrollView>
  )
}

// The board's drawing the server keeps with it, then its texts; one too big for that keeps only the texts.
function BoardBody({ meta, content }: Shown) {
  const notes = boardTexts(content)
  const drawn = shownDrawing(meta.excerpt)
  if (!drawn && notes.length === 0) return <Empty scene="artifacts" title={m("emptyBoard")} />
  return (
    <Scroll>
      {drawn ? (
        <View style={styles.board}>
          <SvgXml xml={meta.excerpt} width="100%" height="100%" />
        </View>
      ) : null}
      {notes.map((n, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a board's texts have no identity besides their order
        <View key={i} style={styles.note}>
          <T kind="body" selectable>{n}</T>
        </View>
      ))}
    </Scroll>
  )
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.m },
  group: { gap: space.s },
  body: { paddingHorizontal: margin.list, paddingBottom: space.xxl * 2, gap: space.m },
  image: { width: "100%", aspectRatio: 1, borderRadius: radius.menuItem },
  mono: { fontFamily: MONO },
  table: { paddingHorizontal: margin.list, paddingBottom: space.xxl * 2, gap: space.m },
  grid2: { borderWidth: 1, borderColor: color.border, borderRadius: radius.control, overflow: "hidden" },
  tr: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: color.border },
  headRow: { backgroundColor: color.control },
  gutter: { width: 32, paddingVertical: space.s, textAlign: "center", backgroundColor: color.fillFaint, borderRightWidth: 1, borderRightColor: color.border },
  td: { paddingHorizontal: space.s, paddingVertical: space.s, borderRightWidth: 1, borderRightColor: color.border },
  number: { textAlign: "right", fontVariant: ["tabular-nums"] },
  board: { aspectRatio: 1.5, borderRadius: radius.card, borderWidth: 1, borderColor: color.border, backgroundColor: color.canvas, overflow: "hidden" },
  note: { padding: space.m, borderRadius: radius.menuItem, backgroundColor: color.fillFaint, borderWidth: StyleSheet.hairlineWidth, borderColor: color.border }
})
