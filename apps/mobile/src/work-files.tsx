// Work › Files, to read (design spec M4–M6 §1.2.2, board 15): folders as levels (a folder is a list, a tap goes in, the
// top names the folder and back goes up), folders first, files changed in this conversation with "M"; a search by name
// across the project. The reader: code in monospace that scrolls sideways (Wrap lines on request), Markdown rendered
// (See the text to switch), and "doesn't open on the phone" for binaries, files over 1 MB or removed ones. Editing,
// creating and moving stay on the computer (Tech Lead, 15/11): "Ask for a change in this file" starts the box instead.
import { type Chat, skillHandle, type WorkspaceFile } from "@zorel/contracts"
import { formatBytes, t } from "@zorel/i18n"
import { type ReactNode, useEffect, useMemo, useState } from "react"
import { FlatList, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Chevron } from "./icons.tsx"
import { useLink } from "./link.tsx"
import { Markdown } from "./markdown.tsx"
import { BackTop } from "./nav.tsx"
import { projectFiles, readFile } from "./server.ts"
import { color, margin, radius, size, space, type } from "./theme.ts"
import { Button } from "./ui-buttons.tsx"
import { Empty, SkeletonRows } from "./ui-feedback.tsx"
import { Divider, Row } from "./ui-lists.tsx"
import { styles as ui } from "./ui-styles.ts"
import { MONO, T } from "./ui-text.tsx"
import { membersOf } from "./view.ts"
import { FileGlyph, Tile, TILE } from "./work-glyphs.tsx"
import { askAgent, baseName, type Entry, entriesIn, findFiles, folderOf, isMarkdown, opensHere } from "./work.ts"

// Where the card's dividers start: after the 28 tile and the row's gap.
const INSET = margin.card + TILE + space.m

export function FilesPane({ chat, projectId, onAsk }: { chat: Chat; projectId: string; onAsk: (text: string) => void }) {
  const { device, report } = useLink()
  const [files, setFiles] = useState<ReadonlyArray<WorkspaceFile> | "failed" | undefined>(undefined)
  const [folder, setFolder] = useState("")
  const [query, setQuery] = useState("")
  const [reading, setReading] = useState<string | undefined>(undefined)
  const load = () => {
    if (!device) return
    projectFiles(device, projectId, chat.id).then(setFiles, (e: unknown) => {
      report(e)
      setFiles("failed")
    })
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per project
  useEffect(load, [device, projectId, chat.id])
  const list = files === undefined || files === "failed" ? [] : files
  const found = useMemo(() => findFiles(list, query), [list, query])
  const entries = useMemo(() => entriesIn(list, folder), [list, folder])

  if (files === undefined) return <SkeletonRows count={5} label={t("mobile.work.loading")} />
  if (files === "failed")
    return (
      <Empty title={t("common.loadFailed")}>
        <Button variant="secondary" label={t("common.retry")} onPress={load} />
      </Empty>
    )
  return (
    <View style={ui.grow}>
      <View style={styles.search}>
        <TextInput
          accessibilityLabel={t("mobile.work.search")}
          placeholder={t("mobile.work.search")}
          placeholderTextColor={color.muted}
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
          autoCorrect={false}
          clearButtonMode="while-editing"
          style={styles.searchField}
        />
      </View>
      {folder && !query ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t("mobile.work.upTo", { folder: folderOf(folder) || t("mobile.work.top") })} onPress={() => setFolder(folderOf(folder))} style={({ pressed }) => [styles.up, pressed && { opacity: 0.7 }]}>
          <Chevron direction="left" size={12} color={color.secondary} />
          <T kind="small" strong="semibold" tone="secondary" numberOfLines={1} style={styles.mono}>
            {folder}
          </T>
        </Pressable>
      ) : null}
      {query ? (
        found.length === 0 ? (
          <Empty title={t("mobile.work.noneFound")} />
        ) : (
          <FlatList
            data={found}
            keyExtractor={(f) => f.path}
            renderItem={({ item, index }) => (
              <Piece index={index} count={found.length}>
                <FileRow name={baseName(item.path)} hint={folderOf(item.path)} changed={item.status !== null} onPress={() => setReading(item.path)} />
              </Piece>
            )}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
          />
        )
      ) : entries.length === 0 ? (
        <Empty title={t("mobile.work.emptyFolder")} />
      ) : (
        <FlatList
          data={entries}
          keyExtractor={(e) => `${e.kind}:${e.path}`}
          renderItem={({ item, index }) => (
            <Piece index={index} count={entries.length}>
              <EntryRow entry={item} onPress={() => (item.kind === "folder" ? setFolder(item.path) : setReading(item.path))} />
            </Piece>
          )}
          contentContainerStyle={styles.list}
        />
      )}
      {reading ? <Reader chat={chat} path={reading} onClose={() => setReading(undefined)} onAsk={onAsk} /> : null}
    </View>
  )
}

// One row of a list drawn as a single card (FlatList keeps long folders cheap): the card's top corners on the first,
// the bottom ones on the last, an inset hairline between.
function Piece({ index, count, children }: { index: number; count: number; children: ReactNode }) {
  return (
    <View style={[styles.piece, index === 0 && styles.pieceFirst, index === count - 1 && styles.pieceLast]}>
      {index > 0 ? <Divider inset={INSET} /> : null}
      {children}
    </View>
  )
}

function EntryRow({ entry, onPress }: { entry: Entry; onPress: () => void }) {
  return entry.kind === "folder" ? (
    <FileRow name={entry.name} hint={t("mobile.work.inFolder", { count: entry.count })} folder onPress={onPress} />
  ) : (
    <FileRow name={entry.name} changed={entry.status !== null} onPress={onPress} />
  )
}

function FileRow({ name, hint, folder = false, changed = false, onPress }: { name: string; hint?: string; folder?: boolean; changed?: boolean; onPress: () => void }) {
  return (
    <Row
      title={name}
      sub={hint}
      label={[folder ? t("mobile.work.folder", { name }) : name, hint, changed ? t("mobile.work.changedHere") : undefined].filter(Boolean).join(", ")}
      onPress={onPress}
      lead={<Tile>{folder ? <View style={styles.iconFolder} /> : <FileGlyph />}</Tile>}
      trailing={
        <>
          {changed ? (
            <Tile tint={color.warningSoft}>
              <T kind="label" strong="bold" tone="warning">
                M
              </T>
            </Tile>
          ) : null}
          {folder ? <Chevron direction="right" size={12} color={color.muted} /> : null}
        </>
      }
    />
  )
}

function Reader({ chat, path, onClose, onAsk }: { chat: Chat; path: string; onClose: () => void; onAsk: (text: string) => void }) {
  const insets = useSafeAreaInsets()
  const { device, agents, report } = useLink()
  const [file, setFile] = useState<{ contents: string | null; size: number } | "failed" | undefined>(undefined)
  const [wrap, setWrap] = useState(false)
  const [asText, setAsText] = useState(false)
  useEffect(() => {
    if (!device) return
    readFile(device, chat.id, path).then(setFile, (e: unknown) => {
      report(e)
      setFile("failed")
    })
  }, [device, chat.id, path, report])
  const lead = membersOf(chat, agents)[0]
  const markdown = isMarkdown(path)
  return (
    <Modal visible animationType="slide" presentationStyle={Platform.OS === "ios" ? "fullScreen" : undefined} onRequestClose={onClose}>
      <View style={[styles.screen, { paddingBottom: insets.bottom + space.s }]}>
        <BackTop
          place={t("mobile.work.files")}
          onBack={onClose}
          title={baseName(path)}
          sub={[folderOf(path), file && file !== "failed" ? formatBytes(file.size) : undefined].filter(Boolean).join(" · ")}
          actions={
            file && file !== "failed" && opensHere(file) ? (
              <Pressable
                accessibilityRole="switch"
                accessibilityLabel={markdown ? t("mobile.work.seeText") : t("mobile.work.wrapLines")}
                accessibilityState={{ checked: markdown ? asText : wrap }}
                onPress={() => (markdown ? setAsText((v) => !v) : setWrap((v) => !v))}
                hitSlop={(size.touch - size.pill) / 2}
                style={[styles.toggle, (markdown ? asText : wrap) && ui.selected]}
              >
                <T kind="label" strong="semibold" tone={(markdown ? asText : wrap) ? "text" : "secondary"}>
                  {markdown ? t("mobile.work.textShort") : "↩"}
                </T>
              </Pressable>
            ) : null
          }
        />
        {file === undefined ? (
          <SkeletonRows count={4} label={t("mobile.work.loading")} />
        ) : file === "failed" ? (
          <Empty title={t("common.loadFailed")} />
        ) : !opensHere(file) ? (
          <Empty title={t("mobile.work.cantShow")} />
        ) : markdown && !asText ? (
          <ScrollView contentContainerStyle={styles.doc}>
            <Markdown text={file.contents ?? ""} />
          </ScrollView>
        ) : (
          <ScrollView style={styles.well} contentContainerStyle={styles.code}>
            {wrap ? (
              <T kind="small" selectable style={styles.mono}>
                {file.contents}
              </T>
            ) : (
              <ScrollView horizontal>
                <T kind="small" selectable style={styles.mono}>
                  {file.contents}
                </T>
              </ScrollView>
            )}
          </ScrollView>
        )}
        {lead ? (
          <View style={styles.footer}>
            <Button
              variant="secondary"
              label={t("mobile.work.askChange")}
              onPress={() => {
                onClose()
                onAsk(askAgent(skillHandle(lead.name), t("mobile.work.askChangeText", { path })))
              }}
            />
          </View>
        ) : null}
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  search: { paddingHorizontal: margin.list, paddingBottom: space.s },
  searchField: { minHeight: size.pill, borderRadius: radius.round, paddingHorizontal: space.l, backgroundColor: color.fillFaint, borderWidth: 1, borderColor: color.border, color: color.text, ...type.body },
  up: { flexDirection: "row", alignItems: "center", gap: space.s, minHeight: size.touch, paddingHorizontal: margin.list + space.xs },
  list: { paddingHorizontal: margin.list, paddingBottom: space.xxl },
  piece: { backgroundColor: color.surface, borderLeftWidth: 1, borderRightWidth: 1, borderColor: color.border, overflow: "hidden" },
  pieceFirst: { borderTopWidth: 1, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card },
  pieceLast: { borderBottomWidth: 1, borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card },
  iconFolder: { width: space.l, height: space.m, borderRadius: space.xs / 2, borderWidth: 1.5, borderColor: color.secondary },
  toggle: { minWidth: size.pill, height: size.pill, paddingHorizontal: space.s, borderRadius: size.pill / 2, alignItems: "center", justifyContent: "center", backgroundColor: color.fillFaint, borderWidth: 1, borderColor: color.border },
  well: { marginHorizontal: margin.list, borderRadius: radius.card, borderWidth: 1, borderColor: color.border, backgroundColor: color.code },
  mono: { fontFamily: MONO },
  doc: { padding: margin.list },
  code: { padding: margin.card },
  footer: { paddingHorizontal: margin.list, paddingTop: space.s }
})
