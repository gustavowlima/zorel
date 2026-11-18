// Work › Files, to read (design spec M4–M6 §1.2.2, board 15): folders as levels (a folder is a list, a tap goes in, the
// top names the folder and back goes up), folders first, files changed in this conversation with "M"; a search by name
// across the project. The reader: code in monospace that scrolls sideways (Wrap lines on request), Markdown rendered
// (See the text to switch), and "doesn't open on the phone" for binaries, files over 1 MB or removed ones. Editing,
// creating and moving stay on the computer (Tech Lead, 15/11): "Ask for a change in this file" starts the box instead.
import { type Chat, skillHandle, type WorkspaceFile } from "@zorel/contracts"
import { formatBytes, t } from "@zorel/i18n"
import { useEffect, useMemo, useState } from "react"
import { FlatList, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Chevron } from "./icons.tsx"
import { useLink } from "./link.tsx"
import { Markdown } from "./markdown.tsx"
import { BackButton } from "./nav.tsx"
import { type PictureSource, pictureSource, projectFiles, readFile } from "./server.ts"
import { color, margin, radius, size, space, type } from "./theme.ts"
import { Button, Empty, MONO, SkeletonRows, T, styles as ui } from "./ui.tsx"
import { membersOf } from "./view.ts"
import { askAgent, baseName, type Entry, entriesIn, findFiles, folderOf, isMarkdown, isPicture, opensHere } from "./work.ts"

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
            renderItem={({ item }) => <FileRow name={baseName(item.path)} hint={folderOf(item.path)} changed={item.status !== null} onPress={() => setReading(item.path)} />}
            keyboardShouldPersistTaps="handled"
          />
        )
      ) : entries.length === 0 ? (
        <Empty title={t("mobile.work.emptyFolder")} />
      ) : (
        <FlatList
          data={entries}
          keyExtractor={(e) => `${e.kind}:${e.path}`}
          renderItem={({ item }) => <EntryRow entry={item} onPress={() => (item.kind === "folder" ? setFolder(item.path) : setReading(item.path))} />}
        />
      )}
      {reading ? <Reader chat={chat} path={reading} onClose={() => setReading(undefined)} onAsk={onAsk} /> : null}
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
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[folder ? t("mobile.work.folder", { name }) : name, hint, changed ? t("mobile.work.changedHere") : undefined].filter(Boolean).join(", ")}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: color.surface }]}
    >
      <View style={[styles.icon, folder && styles.iconFolder]} />
      <View style={ui.grow}>
        <T kind="body" strong="medium" numberOfLines={1}>
          {name}
        </T>
        {hint ? (
          <T kind="small" tone="muted" numberOfLines={1}>
            {hint}
          </T>
        ) : null}
      </View>
      {changed ? (
        <View style={styles.badge}>
          <T kind="label" strong="bold" tone="warning">
            M
          </T>
        </View>
      ) : null}
      {folder ? <Chevron direction="right" size={12} color={color.muted} /> : null}
    </Pressable>
  )
}

// A picture from the chat's folder, zoomable: its own bytes come from the server (pictureSource carries the bearer).
function PictureView({ chat, path }: { chat: Chat; path: string }) {
  const { device, report } = useLink()
  const [source, setSource] = useState<PictureSource | "failed" | undefined>(undefined)
  useEffect(() => {
    if (!device) return
    pictureSource(device, chat.id, path).then(setSource, (e: unknown) => {
      report(e)
      setSource("failed")
    })
  }, [device, chat.id, path, report])
  if (source === undefined) return <SkeletonRows count={2} label={t("mobile.work.loading")} />
  if (source === "failed") return <Empty title={t("common.loadFailed")} />
  return (
    <ScrollView contentContainerStyle={styles.pictureBox} maximumZoomScale={4} minimumZoomScale={1} centerContent>
      <Image source={source} resizeMode="contain" accessibilityRole="image" accessibilityLabel={baseName(path)} style={styles.picture} />
    </ScrollView>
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
        <View style={[styles.top, { paddingTop: insets.top + space.s }]}>
          <BackButton place={t("mobile.work.files")} onPress={onClose} />
          <View style={ui.grow} accessible accessibilityRole="header" accessibilityLabel={path}>
            <T kind="lead" strong="semibold" numberOfLines={1}>
              {baseName(path)}
            </T>
            <T kind="small" tone="muted" numberOfLines={1}>
              {[folderOf(path), file && file !== "failed" ? formatBytes(file.size) : undefined].filter(Boolean).join(" · ")}
            </T>
          </View>
          {file && file !== "failed" && opensHere(file) ? (
            <Pressable
              accessibilityRole="switch"
              accessibilityLabel={markdown ? t("mobile.work.seeText") : t("mobile.work.wrapLines")}
              accessibilityState={{ checked: markdown ? asText : wrap }}
              onPress={() => (markdown ? setAsText((v) => !v) : setWrap((v) => !v))}
              style={[styles.toggle, (markdown ? asText : wrap) && { backgroundColor: color.accentSoft }]}
            >
              <T kind="label" strong="semibold" tone={(markdown ? asText : wrap) ? "accentText" : "secondary"}>
                {markdown ? t("mobile.work.textShort") : "↩"}
              </T>
            </Pressable>
          ) : null}
        </View>
        {file === undefined ? (
          <SkeletonRows count={4} label={t("mobile.work.loading")} />
        ) : file === "failed" ? (
          <Empty title={t("common.loadFailed")} />
        ) : isPicture(path) ? (
          <PictureView chat={chat} path={path} />
        ) : !opensHere(file) ? (
          <Empty title={t("mobile.work.cantShow")} />
        ) : markdown && !asText ? (
          <ScrollView contentContainerStyle={styles.doc}>
            <Markdown text={file.contents ?? ""} />
          </ScrollView>
        ) : (
          <ScrollView contentContainerStyle={styles.code}>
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
  pictureBox: { flexGrow: 1, padding: margin.list },
  picture: { width: "100%", height: size.picture, borderRadius: radius.control },
  top: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: size.top, paddingHorizontal: margin.list, paddingBottom: space.s },
  search: { paddingHorizontal: margin.list, paddingBottom: space.s },
  searchField: { minHeight: size.pill, borderRadius: radius.control, paddingHorizontal: space.m, backgroundColor: color.surface, color: color.text, ...type.body },
  up: { flexDirection: "row", alignItems: "center", gap: space.s, minHeight: size.touch, paddingHorizontal: margin.list },
  row: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: size.row, paddingHorizontal: margin.list },
  icon: { width: space.l, height: space.xl, borderRadius: space.xs / 2, borderWidth: 1.5, borderColor: color.muted },
  iconFolder: { width: space.xl, height: space.l, borderColor: color.accentText },
  badge: { paddingHorizontal: space.xs, borderRadius: radius.control / 3, borderWidth: 1, borderColor: color.warning },
  toggle: { minWidth: size.pill, height: size.pill, paddingHorizontal: space.s, borderRadius: size.pill / 2, alignItems: "center", justifyContent: "center", backgroundColor: color.surface },
  mono: { fontFamily: MONO },
  doc: { padding: margin.list },
  code: { padding: margin.card },
  footer: { paddingHorizontal: margin.list, paddingTop: space.s }
})
