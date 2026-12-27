// An artifact as the desktop's card: a stage in the kind's colour, a sheet of paper with a real preview of what is inside
// (made from the excerpt the server keeps), the title, and the kind with its age. In the conversation and in Artifacts.
import type { ArtifactKind, ArtifactMeta } from "@zorel/contracts/artifacts"
import { formatAge } from "@zorel/i18n"
import { Board, DocumentIcon, FileIcon, FileImage, Sheet as SheetIcon, Table as TableIcon, type ZNativeIcon } from "@zorel/icons/native"
import { router } from "expo-router"
import type { ReactNode } from "react"
import { Image, Pressable, StyleSheet, View } from "react-native"
import { SvgXml } from "react-native-svg"
import { artifactThumb } from "./artifacts-api"
import { m } from "./artifacts-messages"
import { docLines, rowsOfExcerpt, shownDrawing, tableOfExcerpt } from "./artifacts-view"
import { Face, toneOf } from "./face"
import { useLink } from "./link"
import { color, kindColor, radius, space } from "./theme"
import { styles as ui } from "./ui-styles"
import { T } from "./ui-text"
import { useLoad } from "./use-load"

const KIND_ICON: Readonly<Record<ArtifactKind, ZNativeIcon>> = { document: DocumentIcon, sheet: SheetIcon, board: Board, table: TableIcon, image: FileImage, pdf: DocumentIcon, html: DocumentIcon, diagram: Board, file: FileIcon }

// biome-ignore-start lint/suspicious/noArrayIndexKey: a preview's lines, rows and cells are positional, never reordered.
function DocPreview({ text }: { text: string }) {
  return (
    <View style={styles.doc}>
      {docLines(text).map((line, i) => (
        <T key={i} numberOfLines={1} tone={line.head ? "text" : "muted"} style={line.head ? styles.docHead : styles.docLine}>
          {line.text}
        </T>
      ))}
    </View>
  )
}

const MIN_ROWS = 7
const MIN_COLS = 5
export const NUMBER = /^[-+]?[$€£R%\s]*\d[\d.,\s]*%?$/
// Cells as the editor draws them; padded with empty ones, so a short sheet still reads as a grid.
function GridPreview({ head, rows }: { head: ReadonlyArray<string>; rows: ReadonlyArray<ReadonlyArray<string>> }) {
  const padded = [...rows, ...Array.from({ length: Math.max(0, MIN_ROWS - rows.length) }, (): string[] => [])]
  return (
    <View>
      {[head, ...padded].map((row, r) => (
        <View key={r} style={[styles.gridRow, r === 0 && styles.gridHead]}>
          {head.map((_, c) => (
            <T key={c} numberOfLines={1} tone={r === 0 ? "muted" : "secondary"} style={[styles.cell, r > 0 && NUMBER.test(row[c] ?? "") && styles.number]}>
              {row[c] ?? ""}
            </T>
          ))}
        </View>
      ))}
    </View>
  )
}
// biome-ignore-end lint/suspicious/noArrayIndexKey: see the matching start

const SheetPreview = ({ text }: { text: string }) => {
  const rows = rowsOfExcerpt(text)
  const cols = Math.max(MIN_COLS, ...rows.map((r) => r.length))
  return <GridPreview head={Array.from({ length: cols }, (_, i) => String.fromCharCode(65 + (i % 26)))} rows={rows} />
}

const PREVIEW: Partial<Record<ArtifactKind, (excerpt: string) => ReactNode>> = {
  document: (text) => (text.trim() ? <DocPreview text={text} /> : null),
  sheet: (text) => <SheetPreview text={text} />,
  table: (text) => {
    const table = tableOfExcerpt(text)
    return table && <GridPreview head={table.head} rows={table.rows} />
  },
  board: (text) => (shownDrawing(text) ? <SvgXml xml={text} width="100%" height="100%" preserveAspectRatio="xMidYMid slice" /> : null)
}

function Thumb({ artifact: a, fallback }: { artifact: ArtifactMeta; fallback: ReactNode }) {
  const { data } = useLoad((d) => artifactThumb(d, a.id), [a.id, a.currentVersion])
  return data ? <Image source={{ uri: data }} resizeMode="cover" style={StyleSheet.absoluteFill} /> : fallback
}

export function ArtifactCard({ artifact: a, width }: { artifact: ArtifactMeta; width: number }) {
  const { agents } = useLink()
  const Icon = KIND_ICON[a.kind]
  const tint = kindColor[a.kind]
  const kind = m(`kind.${a.kind}`)
  const age = formatAge(a.updatedAt)
  const owner = a.ownerType === "agent" ? agents.find((x) => x.id === a.ownerId) : undefined
  const blank = (
    <View style={styles.blank}>
      <Icon size={26} color={tint} />
    </View>
  )
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[a.title, kind, age, owner?.name].filter(Boolean).join(", ")}
      onPress={() => router.push({ pathname: "/artifact/[id]", params: { id: a.id } })}
      style={({ pressed }) => [styles.card, { width }, pressed && styles.pressed]}
    >
      <View style={[styles.stage, { height: Math.round(width * 0.6), backgroundColor: `${tint}1f` }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={[styles.sheet, styles.behind]} />
        <View style={[styles.sheet, styles.paper]}>{PREVIEW[a.kind]?.(a.excerpt) ?? (a.hasThumb ? <Thumb artifact={a} fallback={blank} /> : blank)}</View>
      </View>
      <View style={styles.foot}>
        <T kind="body" strong="medium" numberOfLines={1}>
          {a.title}
        </T>
        <View style={styles.meta}>
          <Icon size={12} color={tint} />
          <T kind="label" tone="muted" numberOfLines={1} style={ui.grow}>
            {`${kind} · ${age}`}
          </T>
          {owner ? <Face name={owner.name} tone={toneOf(owner, agents)} size={18} /> : null}
        </View>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface, overflow: "hidden" },
  pressed: { opacity: 0.8 },
  stage: { overflow: "hidden", borderBottomWidth: 1, borderBottomColor: color.border },
  sheet: { position: "absolute", left: "9%", right: "9%", top: "12%", bottom: "-22%", borderRadius: radius.menuItem, borderWidth: 1 },
  behind: { borderColor: color.border, backgroundColor: color.surface, transform: [{ translateX: 8 }, { translateY: 2 }, { rotate: "2deg" }] },
  paper: { borderColor: color.borderStrong, backgroundColor: color.raised, overflow: "hidden" },
  blank: { flex: 1, alignItems: "center", justifyContent: "center", paddingBottom: "18%" },
  foot: { gap: 2, paddingHorizontal: space.m, paddingVertical: space.s + 2 },
  meta: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 18 },
  doc: { gap: 3, paddingHorizontal: space.m, paddingTop: space.m },
  docHead: { fontSize: 12, lineHeight: 17, fontWeight: "600" },
  docLine: { fontSize: 10, lineHeight: 14 },
  gridRow: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: color.border },
  gridHead: { backgroundColor: color.control },
  cell: { width: 46, minHeight: 18, paddingHorizontal: 5, paddingVertical: 3, fontSize: 9, lineHeight: 12, borderRightWidth: 1, borderRightColor: color.border },
  number: { textAlign: "right", fontVariant: ["tabular-nums"] }
})
