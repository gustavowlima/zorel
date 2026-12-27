import type { ColorValue } from "react-native"
// Work › What changed (design spec M4–M6 §1.2.1, board 14): the files each reply changed, newest reply first — a state
// badge (N new · M changed · E deleted, a letter on its soft tint), each reply's files in a card, the name, its folder cut at the start, and +added −removed
// with the sign always written. A file opens its unified diff (side by side doesn't fit 390), and the bottom bar goes to
// the previous or next file. Undo this reply is "decide": the sheet lists the files that go back. When later work
// touched them, the undo is refused: "Ask {agent} to resolve" sends it to the conversation.
import type { Chat, FileDiff, Message } from "@zorel/contracts"
import { formatTime, t } from "@zorel/i18n"
import { useEffect, useMemo, useState } from "react"
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { ConfirmAct } from "./confirm"
import { Dots } from "./icons"
import { useLink } from "./link"
import { BackTop } from "./nav"
import { turnDiff, undoTurn } from "./server"
import { color, margin, radius, size, space, type } from "./theme"
import { Button } from "./ui-buttons"
import { Empty, Notice, Sheet, SkeletonRows } from "./ui-feedback"
import { Card, Row } from "./ui-lists"
import { styles as ui } from "./ui-styles"
import { MONO, T, type Tone } from "./ui-text"
import { Tile, TILE } from "./work-glyphs"
import { skillHandle } from "@zorel/contracts"
import { agentName } from "./view"
import { askAgent, BADGE, baseName, type ChangeGroup, changeGroups, type DiffBlock, type DiffLine, folderOf, parsePatch, shortFolder } from "./work"

type Open = { readonly group: ChangeGroup; readonly path: string }

// Where a card's dividers start: after the 28 badge tile and the row's gap.
const INSET = margin.card + TILE + space.m
// A file's state badge: the letter in the state's ink on its soft tint.
const STATE_TONE: Readonly<Record<ChangeGroup["files"][number]["status"], { tint: ColorValue; ink: Tone }>> = {
  added: { tint: color.successSoft, ink: "success" },
  modified: { tint: color.warningSoft, ink: "warning" },
  deleted: { tint: color.dangerSoft, ink: "danger" }
}
const LINE_TONE: Readonly<Record<DiffLine["kind"], { wash?: ColorValue; sign: string; ink: Tone; say: (text: string) => string }>> = {
  add: { wash: color.addSoft, sign: "+", ink: "success", say: (text) => t("mobile.work.added", { text }) },
  del: { wash: color.delSoft, sign: "−", ink: "danger", say: (text) => t("mobile.work.removed", { text }) },
  same: { sign: " ", ink: "dim", say: (text) => text }
}

export function ChangesPane({ chat, messages, onReload, onAsk }: { chat: Chat; messages: ReadonlyArray<Message> | undefined; onReload: () => void; onAsk: (text: string) => void }) {
  const { agents } = useLink()
  const groups = useMemo(() => changeGroups(messages ?? []), [messages])
  const all = useMemo(() => groups.flatMap((g) => g.files.map((f) => ({ group: g, path: f.path }))), [groups])
  const [open, setOpen] = useState<Open | undefined>(undefined)
  const [undoing, setUndoing] = useState<ChangeGroup | undefined>(undefined)
  const [menu, setMenu] = useState<ChangeGroup | undefined>(undefined)
  const [conflict, setConflict] = useState<{ group: ChangeGroup; files: ReadonlyArray<string> } | undefined>(undefined)
  const nameOf = (agentId: string | null) => agentName(agents, agentId)

  if (messages === undefined) return <SkeletonRows count={4} label={t("mobile.work.loading")} />
  if (groups.length === 0) return <Empty scene="projects" title={t("mobile.work.noChangesTitle")} body={t("mobile.work.noChangesBody")} />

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
              onAsk(askAgent(skillHandle(nameOf(conflict.group.agentId)), t("mobile.work.askResolveUndo", { time: formatTime(conflict.group.at), files })))
              setConflict(undefined)
            }
          }}
        />
      )}
      <ScrollView contentContainerStyle={styles.list}>
        {groups.map((g) => (
          <View key={g.turnId} style={styles.group}>
            <View style={styles.head}>
              <T kind="section" strong="semibold" tone="secondary" style={ui.grow} accessibilityRole="header" numberOfLines={1}>
                {t(g.reverted ? "mobile.work.replyUndone" : "mobile.work.reply", { time: formatTime(g.at), name: nameOf(g.agentId) })}
              </T>
              {!g.reverted && (
                <Pressable accessibilityRole="button" accessibilityLabel={t("mobile.work.replyMore", { time: formatTime(g.at) })} onPress={() => setMenu(g)} hitSlop={space.m} style={styles.headMore}>
                  <Dots size={16} color={color.muted} />
                </Pressable>
              )}
            </View>
            <Card divided inset={INSET}>
              {g.files.map((f) => (
                <ChangeRow key={f.path} f={f} onPress={() => setOpen({ group: g, path: f.path })} />
              ))}
            </Card>
          </View>
        ))}
      </ScrollView>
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
      <UndoReply
        reply={undoing && { turnId: undoing.turnId, at: undoing.at, paths: undoing.files.map((f) => f.path) }}
        onClose={() => setUndoing(undefined)}
        onDone={onReload}
        onConflict={(files) => undoing && setConflict({ group: undoing, files })}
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
  const tone = STATE_TONE[f.status]
  return (
    <Row
      title={baseName(f.path)}
      sub={folder ? shortFolder(folder) : undefined}
      label={t("mobile.work.changeRow", { state: t(`mobile.work.state.${f.status}`), name: baseName(f.path), folder: folder || "/", added: f.added, removed: f.removed })}
      onPress={onPress}
      lead={
        <Tile tint={tone.tint}>
          <T kind="label" strong="bold" tone={tone.ink}>
            {BADGE[f.status]}
          </T>
        </Tile>
      }
      trailing={
        <T kind="small" style={styles.counts}>
          <T kind="small" tone="success">{`+${f.added}`}</T>
          <T kind="small" tone="danger">{` −${f.removed}`}</T>
        </T>
      }
    />
  )
}

// "Undo this reply?" (it is "decide": the sheet lists the files that go back and asks the phone's lock), from here and from the
// reply itself. When later work touched the files the undo is refused, and `onConflict` says which.
type Undoable = { readonly turnId: string; readonly at: number; readonly paths: ReadonlyArray<string> }
export function UndoReply({ reply, onClose, onDone, onConflict }: { reply: Undoable | undefined; onClose: () => void; onDone: () => void; onConflict: (files: ReadonlyArray<string>) => void }) {
  const { device } = useLink()
  return (
    <ConfirmAct
      open={reply !== undefined}
      title={t("mobile.work.undoTitle")}
      consequence={reply ? t("mobile.work.undoBody", { time: formatTime(reply.at) }) : ""}
      verb={t("mobile.work.undoVerb")}
      preview={reply ? <FileList paths={reply.paths} /> : null}
      onConfirm={async (c) => {
        if (!reply || !device) return
        try {
          await undoTurn(device, reply.turnId, c)
          onDone()
        } catch (e) {
          const files = (e as { _tag?: string; files?: ReadonlyArray<string> } | null)?._tag === "UndoConflict" ? (e as { files: ReadonlyArray<string> }).files : undefined
          if (!files) throw e
          onConflict(files)
        }
      }}
      onClose={onClose}
    />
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
        <BackTop
          place={t("mobile.work.whatChanged")}
          onBack={onClose}
          title={baseName(open.path)}
          sub={folderOf(open.path) || chatTitle}
          actions={
            <Pressable accessibilityRole="switch" accessibilityLabel={t("mobile.work.lineNumbers")} accessibilityState={{ checked: numbers }} onPress={() => setNumbers((n) => !n)} hitSlop={(size.touch - size.pill) / 2} style={[styles.toggle, numbers && ui.selected]}>
              <T kind="label" strong="semibold" tone={numbers ? "text" : "secondary"}>
                #
              </T>
            </Pressable>
          }
        />
        {turn === undefined ? (
          <SkeletonRows count={3} label={t("mobile.work.loading")} />
        ) : turn === "failed" ? (
          <Empty scene="offline" title={t("common.loadFailed")} />
        ) : !file?.patch ? (
          <Empty scene="projects" title={t("mobile.work.noDiff")} />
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
                        accessibilityLabel={LINE_TONE[l.kind].say(l.text)}
                        style={[styles.line, { backgroundColor: LINE_TONE[l.kind].wash }]}
                      >
                        {numbers ? <T kind="small" tone="dim" style={[styles.mono, styles.num]}>{String((l.kind === "del" ? l.old : l.new) ?? "")}</T> : null}
                        <T kind="small" tone={LINE_TONE[l.kind].ink} style={styles.mono}>
                          {LINE_TONE[l.kind].sign}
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
  list: { paddingHorizontal: margin.list, paddingBottom: space.xxl, gap: space.l },
  group: { gap: space.xs },
  head: { flexDirection: "row", alignItems: "center", gap: space.s, paddingLeft: space.xs },
  headMore: { minWidth: size.touch, minHeight: size.touch, alignItems: "center", justifyContent: "center" },
  counts: { fontVariant: ["tabular-nums"] },
  well: { gap: space.xs, padding: space.m, borderRadius: radius.control, backgroundColor: color.frame },
  mono: { fontFamily: MONO },
  toggle: { width: size.pill, height: size.pill, borderRadius: size.pill / 2, alignItems: "center", justifyContent: "center", backgroundColor: color.fillFaint, borderWidth: 1, borderColor: color.border },
  diff: { paddingVertical: space.s, gap: space.s },
  gap: { paddingHorizontal: margin.list, paddingVertical: space.xs },
  hunk: { flexGrow: 0, marginHorizontal: margin.list, borderRadius: radius.control, borderWidth: 1, borderColor: color.border, backgroundColor: color.code },
  hunkInner: { paddingVertical: space.xs },
  line: { flexDirection: "row", gap: space.s, paddingHorizontal: space.m, minHeight: type.small.lineHeight },
  num: { minWidth: space.xxl + space.s, textAlign: "right" },
  pager: { flexDirection: "row", alignItems: "center", minHeight: size.toolbar, paddingHorizontal: space.s, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.border }
})
