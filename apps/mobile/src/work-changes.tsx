// Work › What changed (design spec M4–M6 §1.2.1, board 14): the files each reply changed, newest reply first — a state
// badge (N new · M changed · E deleted, a letter and a colour), the name, its folder cut at the start, and +added −removed
// with the sign always written. A file opens its unified diff (side by side doesn't fit 390), and the bottom bar goes to
// the previous or next file. Undo this reply is "decide": the sheet lists the files that go back. When later work
// touched them, the undo is refused: "Ask {agent} to resolve" sends it to the conversation.
import type { Chat, FileDiff, Message } from "@zorel/contracts"
import { formatTime, t } from "@zorel/i18n"
import { useEffect, useMemo, useState } from "react"
import { FlatList, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { ConfirmAct } from "./confirm.tsx"
import { Dots } from "./icons.tsx"
import { useLink } from "./link.tsx"
import { BackButton } from "./nav.tsx"
import { turnDiff, undoTurn } from "./server.ts"
import { color, margin, radius, size, space, type } from "./theme.ts"
import { Button, Empty, MONO, Notice, Sheet, SkeletonRows, T, styles as ui } from "./ui.tsx"
import { skillHandle } from "@zorel/contracts"
import { askAgent, BADGE, baseName, type ChangeGroup, changeGroups, type DiffBlock, folderOf, parsePatch, shortFolder } from "./work.ts"

type Open = { readonly group: ChangeGroup; readonly path: string }

export function ChangesPane({ chat, messages, onReload, onAsk }: { chat: Chat; messages: ReadonlyArray<Message> | undefined; onReload: () => void; onAsk: (text: string) => void }) {
  const { agents, device } = useLink()
  const groups = useMemo(() => changeGroups(messages ?? []), [messages])
  const all = useMemo(() => groups.flatMap((g) => g.files.map((f) => ({ group: g, path: f.path }))), [groups])
  const [open, setOpen] = useState<Open | undefined>(undefined)
  const [undoing, setUndoing] = useState<ChangeGroup | undefined>(undefined)
  const [menu, setMenu] = useState<ChangeGroup | undefined>(undefined)
  const [conflict, setConflict] = useState<{ group: ChangeGroup; files: ReadonlyArray<string> } | undefined>(undefined)
  const nameOf = (agentId: string | null) => agents.find((a) => a.id === agentId)?.name ?? t("common.assistant")

  if (messages === undefined) return <SkeletonRows count={4} label={t("mobile.work.loading")} />
  if (groups.length === 0) return <Empty title={t("mobile.work.noChangesTitle")} body={t("mobile.work.noChangesBody")} />

  const rows: Array<{ key: string; head?: ChangeGroup; file?: { group: ChangeGroup; f: ChangeGroup["files"][number] } }> = groups.flatMap((g) => [
    { key: `h-${g.turnId}`, head: g },
    ...g.files.map((f) => ({ key: `${g.turnId}-${f.path}`, file: { group: g, f } }))
  ])
  const index = open ? all.findIndex((x) => x.group.turnId === open.group.turnId && x.path === open.path) : -1

  return (
    <>
      {conflict && (
        <Notice
          tone="warning"
          text={t("mobile.work.undoConflict", { count: conflict.files.length })}
          action={{
            label: t("mobile.work.askResolve", { name: nameOf(conflict.group.agentId) }),
            onPress: () => {
              const files = conflict.files.join(", ")
              onAsk(askAgent(skillHandle(nameOf(conflict.group.agentId)), `undo the changes of the ${formatTime(conflict.group.at)} reply. These files changed since: ${files}.`))
              setConflict(undefined)
            }
          }}
        />
      )}
      <FlatList
        data={rows}
        keyExtractor={(r) => r.key}
        contentContainerStyle={styles.list}
        renderItem={({ item }) =>
          item.head ? (
            <View style={styles.head}>
              <T kind="label" strong="semibold" tone="muted" style={ui.grow} accessibilityRole="header">
                {t(item.head.reverted ? "mobile.work.replyUndone" : "mobile.work.reply", { time: formatTime(item.head.at), name: nameOf(item.head.agentId) })}
              </T>
              {!item.head.reverted && (
                <Pressable accessibilityRole="button" accessibilityLabel={t("mobile.work.replyMore", { time: formatTime(item.head.at) })} onPress={() => setMenu(item.head)} hitSlop={space.m} style={styles.headMore}>
                  <Dots size={16} color={color.muted} />
                </Pressable>
              )}
            </View>
          ) : item.file ? (
            <ChangeRow f={item.file.f} onPress={() => setOpen({ group: item.file!.group, path: item.file!.f.path })} />
          ) : null
        }
      />
      <Sheet open={menu !== undefined} onClose={() => setMenu(undefined)} title={menu ? t("mobile.work.reply", { time: formatTime(menu.at), name: nameOf(menu.agentId) }) : ""} closeLabel={t("mobile.cancel")}>
        <Button
          variant="secondary"
          label={t("mobile.work.undo")}
          onPress={() => {
            setUndoing(menu)
            setMenu(undefined)
          }}
        />
      </Sheet>
      <ConfirmAct
        open={undoing !== undefined}
        title={t("mobile.work.undoTitle")}
        consequence={undoing ? t("mobile.work.undoBody", { time: formatTime(undoing.at) }) : ""}
        verb={t("mobile.work.undoVerb")}
        preview={undoing ? <FileList paths={undoing.files.map((f) => f.path)} /> : null}
        onConfirm={async (c) => {
          const g = undoing
          if (!g || !device) return
          try {
            await undoTurn(device, g.turnId, c)
            onReload()
          } catch (e) {
            const files = (e as { _tag?: string; files?: ReadonlyArray<string> } | null)?._tag === "UndoConflict" ? (e as { files: ReadonlyArray<string> }).files : undefined
            if (!files) throw e
            setConflict({ group: g, files })
          }
        }}
        onClose={() => setUndoing(undefined)}
      />
      {open && index >= 0 && (
        <DiffScreen
          open={open}
          index={index}
          count={all.length}
          onMove={(i) => {
            const next = all[i]
            if (next) setOpen(next)
          }}
          onClose={() => setOpen(undefined)}
          chatTitle={chat.title || t("mobile.recent.untitled")}
        />
      )}
    </>
  )
}

function ChangeRow({ f, onPress }: { f: ChangeGroup["files"][number]; onPress: () => void }) {
  const folder = folderOf(f.path)
  const tone = f.status === "added" ? color.success : f.status === "deleted" ? color.danger : color.warning
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("mobile.work.changeRow", { state: t(`mobile.work.state.${f.status}`), name: baseName(f.path), folder: folder || "/", added: f.added, removed: f.removed })}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: color.surface }]}
    >
      <View style={[styles.badge, { borderColor: tone }]}>
        <T kind="label" strong="bold" style={{ color: tone }}>
          {BADGE[f.status]}
        </T>
      </View>
      <View style={ui.grow}>
        <T kind="body" strong="medium" numberOfLines={1}>
          {baseName(f.path)}
        </T>
        {folder ? (
          <T kind="small" tone="muted" numberOfLines={1}>
            {shortFolder(folder)}
          </T>
        ) : null}
      </View>
      <T kind="small" style={styles.counts}>
        <T kind="small" tone="success">{`+${f.added}`}</T>
        <T kind="small" tone="danger">{` −${f.removed}`}</T>
      </T>
    </Pressable>
  )
}

export function FileList({ paths }: { paths: ReadonlyArray<string> }) {
  return (
    <View style={styles.well} accessibilityRole="list">
      {paths.slice(0, 8).map((p) => (
        <T key={p} kind="small" tone="secondary" numberOfLines={1} style={styles.mono}>
          {p}
        </T>
      ))}
      {paths.length > 8 ? (
        <T kind="small" tone="muted">
          {t("mobile.work.andMore", { count: paths.length - 8 })}
        </T>
      ) : null}
    </View>
  )
}

// A file's diff, unified: added lines on a 12% success wash with +, removed on a 12% danger wash with −, monospace,
// each hunk scrolling sideways on its own; the stretches between hunks counted. Line numbers on request.
function DiffScreen({ open, index, count, onMove, onClose, chatTitle }: { open: Open; index: number; count: number; onMove: (i: number) => void; onClose: () => void; chatTitle: string }) {
  const insets = useSafeAreaInsets()
  const { device, report } = useLink()
  const [diffs, setDiffs] = useState<Readonly<Record<string, ReadonlyArray<FileDiff> | "failed">>>({})
  const [numbers, setNumbers] = useState(false)
  const turn = diffs[open.group.turnId]
  useEffect(() => {
    if (!device || diffs[open.group.turnId] !== undefined) return
    turnDiff(device, open.group.turnId).then(
      (d) => setDiffs((all) => ({ ...all, [open.group.turnId]: d.files })),
      (e: unknown) => {
        report(e)
        setDiffs((all) => ({ ...all, [open.group.turnId]: "failed" }))
      }
    )
  }, [device, open.group.turnId, diffs, report])
  const file = turn && turn !== "failed" ? turn.find((f) => f.path === open.path) : undefined
  const blocks = useMemo<DiffBlock[]>(() => (file ? parsePatch(file.patch) : []), [file])
  return (
    <Modal visible animationType="slide" presentationStyle={Platform.OS === "ios" ? "fullScreen" : undefined} onRequestClose={onClose}>
      <View style={[styles.screen, { paddingBottom: insets.bottom }]}>
        <View style={[styles.top, { paddingTop: insets.top + space.s }]}>
          <BackButton place={t("mobile.work.changes")} onPress={onClose} />
          <View style={ui.grow} accessible accessibilityRole="header" accessibilityLabel={open.path}>
            <T kind="lead" strong="semibold" numberOfLines={1}>
              {baseName(open.path)}
            </T>
            <T kind="small" tone="muted" numberOfLines={1}>
              {folderOf(open.path) || chatTitle}
            </T>
          </View>
          <Pressable accessibilityRole="switch" accessibilityLabel={t("mobile.work.lineNumbers")} accessibilityState={{ checked: numbers }} onPress={() => setNumbers((n) => !n)} hitSlop={space.s} style={[styles.toggle, numbers && { backgroundColor: color.accentSoft }]}>
            <T kind="label" strong="semibold" tone={numbers ? "accentText" : "secondary"}>
              #
            </T>
          </Pressable>
        </View>
        {turn === undefined ? (
          <SkeletonRows count={3} label={t("mobile.work.loading")} />
        ) : turn === "failed" ? (
          <Empty title={t("common.loadFailed")} />
        ) : !file?.patch ? (
          <Empty title={t("mobile.work.noDiff")} />
        ) : (
          <ScrollView contentContainerStyle={styles.diff}>
            {blocks.map((b, i) =>
              b.kind === "gap" ? (
                // biome-ignore lint/suspicious/noArrayIndexKey: blocks have no identity but their place
                <T key={i} kind="small" tone="muted" style={styles.gap} accessibilityLabel={t("mobile.work.sameLines", { count: b.count })}>
                  {`··· ${t("mobile.work.sameLines", { count: b.count })}`}
                </T>
              ) : (
                // biome-ignore lint/suspicious/noArrayIndexKey: blocks have no identity but their place
                <ScrollView key={i} horizontal style={styles.hunk} contentContainerStyle={styles.hunkInner}>
                  <View>
                    {b.lines.map((l, j) => (
                      <View
                        // biome-ignore lint/suspicious/noArrayIndexKey: a hunk's lines are in place
                        key={j}
                        accessible
                        accessibilityLabel={l.kind === "add" ? t("mobile.work.added", { text: l.text }) : l.kind === "del" ? t("mobile.work.removed", { text: l.text }) : l.text}
                        style={[styles.line, l.kind === "add" && { backgroundColor: color.addSoft }, l.kind === "del" && { backgroundColor: color.delSoft }]}
                      >
                        {numbers ? <T kind="small" tone="dim" style={[styles.mono, styles.num]}>{String((l.kind === "del" ? l.old : l.new) ?? "")}</T> : null}
                        <T kind="small" tone={l.kind === "add" ? "success" : l.kind === "del" ? "danger" : "dim"} style={styles.mono}>
                          {l.kind === "add" ? "+" : l.kind === "del" ? "−" : " "}
                        </T>
                        <T kind="small" style={styles.mono}>
                          {l.text || " "}
                        </T>
                      </View>
                    ))}
                  </View>
                </ScrollView>
              )
            )}
          </ScrollView>
        )}
        <View style={styles.pager}>
          <Button variant="link" label={`‹ ${t("mobile.work.previous")}`} disabled={index <= 0} onPress={() => onMove(index - 1)} />
          <T kind="small" tone="secondary" style={[ui.grow, ui.center]}>
            {t("mobile.work.iOfN", { n: index + 1, count })}
          </T>
          <Button variant="link" label={`${t("mobile.work.next")} ›`} disabled={index >= count - 1} onPress={() => onMove(index + 1)} />
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  top: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: size.top, paddingHorizontal: margin.list, paddingBottom: space.s },
  list: { paddingBottom: space.xxl },
  head: { flexDirection: "row", alignItems: "center", gap: space.s, paddingHorizontal: margin.list, paddingTop: space.l, paddingBottom: space.xs },
  headMore: { minWidth: size.touch, minHeight: size.touch, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: size.row, paddingHorizontal: margin.list },
  badge: { width: space.xxl, height: space.xxl, borderRadius: radius.control / 2, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  counts: { fontVariant: ["tabular-nums"] },
  well: { gap: space.xs, padding: space.m, borderRadius: radius.control, backgroundColor: color.frame },
  mono: { fontFamily: MONO },
  toggle: { width: size.pill, height: size.pill, borderRadius: size.pill / 2, alignItems: "center", justifyContent: "center", backgroundColor: color.surface },
  diff: { paddingVertical: space.s, gap: space.s },
  gap: { paddingHorizontal: margin.list, paddingVertical: space.xs },
  hunk: { flexGrow: 0, backgroundColor: color.frame },
  hunkInner: { paddingVertical: space.xs },
  line: { flexDirection: "row", gap: space.s, paddingHorizontal: space.m, minHeight: type.small.lineHeight },
  num: { minWidth: space.xxl + space.s, textAlign: "right" },
  pager: { flexDirection: "row", alignItems: "center", minHeight: size.toolbar, paddingHorizontal: space.s, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.border }
})
