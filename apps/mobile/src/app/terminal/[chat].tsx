// The terminal (design spec M4–M6 §1.3, board 15), only with the dev tools on: a shell on the team's computer, in the
// conversation's folder. Opening one is "decide or control": the sheet "Open a terminal in {project}?", the phone's
// lock, and the socket opens signed. The screen: the output in monospace on n0 (ANSI colours on the palette, no wrap,
// sideways scroll), "Go to the end" when you scrolled up and more comes, the key bar (Esc · Tab · Ctrl · arrows · | ~ /,
// Ctrl held until the next key) and the field that types into the shell as you type. In the background the socket
// closes and the shell goes on; back in front, or when the secure connection expires (4401), "Tap to continue" asks
// the lock again. Closing a shell is work, with a plain confirmation.
import type { Project, WorkStep } from "@zorel/contracts"
import { TerminalMessage } from "@zorel/contracts/terminal"
import { formatAge, t } from "@zorel/i18n"
import * as Clipboard from "expo-clipboard"
import { getRandomBytes } from "expo-crypto"
import { useLocalSearchParams } from "expo-router"
import { Base64Url } from "effect/encoding"
import { Option, Schema } from "effect"
import { type ComponentRef, memo, useCallback, useEffect, useRef, useState } from "react"
import { AccessibilityInfo, Alert, AppState, Dimensions, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { confirmIdentity } from "../../biometric.ts"
import { PlaceGate, useChats } from "../../chats.tsx"
import { ConfirmAct } from "../../confirm.tsx"
import { type Cut, cutOf } from "../../cuts.ts"
import { useLink } from "../../link.tsx"
import { BackButton } from "../../nav.tsx"
import { useDevTools } from "../../prefs.ts"
import { closeTerminal, listProjects, listRuns, listTerminals, session } from "../../server.ts"
import { type Confirmation, signedAction, socketSignature } from "../../signed.ts"
import { type Ansi, EMPTY_TERM, feed, gridOf, KEY_BYTES, lastOutput, spansOf, type Term, TERM_KEYS, type TermKey, terminalPath, textOf, withCtrl } from "../../term.ts"
import { agentHues, color, margin, radius, size, space, type } from "../../theme.ts"
import { Button, Empty, MONO, Notice, Sheet, SkeletonRows, T, styles as ui } from "../../ui.tsx"

const SIZES = [type.label, type.small, type.body] as const // A− A+: 11.5 · 12.5 · 14
const INK: Readonly<Record<Ansi, string>> = {
  black: color.muted,
  red: color.danger,
  green: color.success,
  yellow: color.warning,
  blue: color.accentText,
  magenta: agentHues[4],
  cyan: agentHues[1],
  white: color.text
}
const decodeMessage = Schema.decodeUnknownOption(TerminalMessage)
type Shell = { readonly id: string; readonly n: number }
type NativeWebSocket = new (url: string, protocols?: string | string[], options?: { headers?: Record<string, string> }) => WebSocket

export default function Terminal() {
  return (
    <PlaceGate>
      <Screen />
    </PlaceGate>
  )
}

function Screen() {
  const { chat: id } = useLocalSearchParams<{ chat: string }>()
  const insets = useSafeAreaInsets()
  const { device, report, cut: cutLink } = useLink()
  const { chats } = useChats()
  const [devTools] = useDevTools()
  const chat = chats?.find((c) => c.id === id)
  const [project, setProject] = useState<Project | null | undefined>(undefined)
  const [shells, setShells] = useState<ReadonlyArray<{ id: string; n: number; label: string | null; ended: boolean; busy: boolean }>>([])
  const [runs, setRuns] = useState<ReadonlyArray<WorkStep>>([])
  const [shell, setShell] = useState<Shell | undefined>(undefined) // the one on screen
  const [term, setTerm] = useState<Term>(EMPTY_TERM)
  const [phase, setPhase] = useState<"closed" | "live" | "paused" | "ended">("closed")
  const [why, setWhy] = useState<Cut | "background" | undefined>(undefined)
  const [asking, setAsking] = useState<"new" | undefined>(undefined)
  const [menu, setMenu] = useState(false)
  const [ctrl, setCtrl] = useState(false)
  const [sizeStep, setSizeStep] = useState(1)
  const [atEnd, setAtEnd] = useState(true)
  const [more, setMore] = useState(false)
  const [grid, setGrid] = useState(() => {
    const { width, height } = Dimensions.get("window")
    return gridOf(width - margin.card * 2, height * 0.55, SIZES[1].fontSize, SIZES[1].lineHeight)
  })
  const socket = useRef<WebSocket | null>(null)
  const list = useRef<ComponentRef<typeof ScrollView>>(null)
  const decoder = useRef<TextDecoder | null>(null)

  useEffect(() => {
    if (!device || !chat?.projectId) return setProject(null)
    listProjects(device).then((all) => setProject(all.find((p) => p.id === chat.projectId) ?? null), report)
  }, [device, chat?.projectId, report])
  const loadShells = useCallback(() => {
    if (device && chat) listTerminals(device, chat.id).then((all) => setShells(all.filter((s) => !s.ended)), report)
  }, [device, chat, report])
  useEffect(loadShells, [loadShells])
  // The commands the chat's agents ran, oldest first: they show under the shells, to see what ran before opening one.
  useEffect(() => {
    if (device && chat) listRuns(device, chat.id).then(setRuns, report)
  }, [device, chat, report])

  const disconnect = useCallback(() => {
    const ws = socket.current
    socket.current = null
    ws?.close()
  }, [])
  useEffect(() => disconnect, [disconnect])

  // Opens a shell (a new one, or `attach` again), signed with the Confirmation of the action that asked for it.
  const open = useCallback(
    async (c: Confirmation, attach?: Shell) => {
      if (!device || !chat) return
      disconnect()
      const s = await session(device)
      const path = terminalPath(chat.id, grid, attach?.id)
      const headers = { authorization: `Bearer ${s.token}`, ...socketSignature(device, path, c, Base64Url.encode(getRandomBytes(18))) }
      const Ctor = globalThis.WebSocket as unknown as NativeWebSocket
      const ws = new Ctor(`${device.server.replace(/^http/, "ws")}${path}`, undefined, { headers })
      ws.binaryType = "arraybuffer"
      decoder.current = new TextDecoder()
      if (!attach) setTerm(EMPTY_TERM)
      ws.onmessage = (e: MessageEvent) => {
        if (typeof e.data === "string") {
          let parsed: unknown
          try {
            parsed = JSON.parse(e.data)
          } catch {
            return
          }
          const m = Option.getOrUndefined(decodeMessage(parsed))
          if (m) {
            setShell({ id: m.id, n: m.n })
            setTerm(EMPTY_TERM) // the replay of the recent screen follows
            setPhase("live")
            setWhy(undefined)
          }
        } else if (e.data instanceof ArrayBuffer) {
          const text = decoder.current?.decode(new Uint8Array(e.data), { stream: true }) ?? ""
          setTerm((now) => feed(now, text))
        }
      }
      ws.onclose = (e: CloseEvent) => {
        if (socket.current !== ws) return // closed on purpose
        socket.current = null
        if (e.code === 4000) return setPhase("ended")
        const c = cutOf(e.code)
        if (c === "device_removed") return cutLink(c)
        if (c === "session_ended") cutLink(c)
        setWhy(c)
        setPhase((p) => (p === "live" ? "paused" : "closed"))
        loadShells()
      }
      socket.current = ws
    },
    [device, chat, grid, disconnect, cutLink, loadShells]
  )

  // The background closes the socket; the shell goes on and "Tap to continue" opens it again.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background" && socket.current) {
        disconnect()
        setWhy("background")
        setPhase((p) => (p === "live" ? "paused" : p))
      }
    })
    return () => sub.remove()
  }, [disconnect])

  const resume = async () => {
    if (!shell) return
    const ok = await confirmIdentity(t("mobile.terminal.continue"), t("mobile.cancel")).catch(() => "failed" as const)
    if (ok === "ok") await signedAction((c) => open(c, shell))
  }
  const send = (d: string) => {
    if (!d || socket.current?.readyState !== 1) return
    socket.current.send(JSON.stringify({ t: "i", d }))
  }
  const key = (k: TermKey) => {
    if (k === "ctrl") return setCtrl((c) => !c)
    send(ctrl ? withCtrl(KEY_BYTES[k]) : KEY_BYTES[k])
    setCtrl(false)
  }
  const typed = (text: string) => {
    if (!text) return
    send(ctrl ? withCtrl(text) : text)
    setCtrl(false)
  }
  const resize = (width: number, height: number) => {
    const next = gridOf(width, height, SIZES[sizeStep]!.fontSize, SIZES[sizeStep]!.lineHeight)
    if (next.c === grid.c && next.r === grid.r) return
    setGrid(next)
    if (socket.current?.readyState === 1) socket.current.send(JSON.stringify({ t: "r", ...next }))
  }
  const closeShell = (s: { id: string; n: number }) =>
    Alert.alert(t("mobile.terminal.closeTitle", { n: s.n }), t("mobile.terminal.closeBody"), [
      { text: t("mobile.cancel"), style: "cancel" },
      {
        text: t("mobile.terminal.close"),
        style: "destructive",
        onPress: () => {
          if (!device || !chat) return
          if (shell?.id === s.id) {
            disconnect()
            setShell(undefined)
            setPhase("closed")
          }
          closeTerminal(device, chat.id, s.id).then(loadShells, report)
        }
      }
    ])

  const font = SIZES[sizeStep]!
  const folder = project?.path ?? ""
  const name = project?.name ?? chat?.title ?? ""

  const top = (
    <View style={[styles.top, { paddingTop: insets.top + space.s }]}>
      <BackButton place={chat?.title || t("mobile.recent.untitled")} />
      <View style={ui.grow} accessible accessibilityRole="header" accessibilityLabel={[shell ? t("mobile.terminal.shell", { n: shell.n }) : t("mobile.terminal.title"), name].filter(Boolean).join(", ")}>
        <T kind="lead" strong="semibold">
          {shell ? t("mobile.terminal.shell", { n: shell.n }) : t("mobile.terminal.title")}
        </T>
        {name ? (
          <T kind="small" tone="muted" numberOfLines={1}>
            {name}
          </T>
        ) : null}
      </View>
      {phase !== "closed" ? <Small label={t("mobile.terminal.new")} glyph="+" onPress={() => setAsking("new")} /> : null}
      {phase !== "closed" ? <Small label={t("mobile.chat.more")} glyph="•••" onPress={() => setMenu(true)} /> : null}
    </View>
  )

  if (!devTools)
    return (
      <View style={styles.screen}>
        {top}
        <Empty title={t("mobile.terminal.devOnlyTitle")} body={t("mobile.terminal.devOnlyBody")} />
      </View>
    )
  if (chats === undefined || project === undefined)
    return (
      <View style={styles.screen}>
        {top}
        <SkeletonRows count={2} label={t("mobile.terminal.title")} />
      </View>
    )
  if (!chat || !project?.path)
    return (
      <View style={styles.screen}>
        {top}
        <Empty title={t("mobile.work.noFolderTitle")} body={t("mobile.work.noFolderBody")} />
      </View>
    )

  return (
    <View style={styles.screen}>
      {top}
      {phase === "closed" ? (
        <ScrollView contentContainerStyle={styles.start}>
          {why ? <Notice tone="info" text={t(why === "background" ? "mobile.terminal.paused" : `mobile.cut.${why}`)} /> : null}
          <T kind="body" tone="secondary">
            {t("mobile.terminal.intro", { folder })}
          </T>
          {shells.map((s) => (
            <View key={s.id} style={styles.shellRow}>
              <View style={ui.grow}>
                <T kind="body" strong="medium">
                  {s.label ? `${t("mobile.terminal.shell", { n: s.n })} · ${s.label}` : t("mobile.terminal.shell", { n: s.n })}
                </T>
                <T kind="small" tone="muted">
                  {s.busy ? t("mobile.terminal.busy") : t("mobile.terminal.idle")}
                </T>
              </View>
              <Button compact variant="secondary" label={t("mobile.terminal.reopen")} onPress={() => setShell({ id: s.id, n: s.n })} />
              <Small label={t("mobile.terminal.closeNamed", { n: s.n })} glyph="×" onPress={() => closeShell(s)} />
            </View>
          ))}
          <Button label={t("mobile.terminal.open")} onPress={() => setAsking("new")} />
          {runs.length ? (
            <View style={styles.runs}>
              <T kind="label" strong="semibold" tone="muted" accessibilityRole="header">
                {t("mobile.terminal.commandsTitle")}
              </T>
              {runs.map((r) => (
                <View key={r.id} style={styles.run} accessible>
                  <T kind="small" style={styles.runCommand} numberOfLines={2}>
                    {r.detail || r.title}
                  </T>
                  <T kind="label" tone="muted">
                    {[t(`mobile.terminal.runStatus.${r.status}`), formatAge(r.startedAt)].join(" · ")}
                  </T>
                </View>
              ))}
            </View>
          ) : null}
        </ScrollView>
      ) : (
        <KeyboardAvoidingView style={ui.grow} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          {phase === "paused" ? (
            <Notice tone="info" text={t(why === "session_ended" ? "mobile.cut.tapToContinue" : "mobile.terminal.tapToContinue")} action={{ label: t("mobile.terminal.continue"), onPress: () => void resume() }} />
          ) : phase === "ended" ? (
            <Notice tone="info" text={t("mobile.terminal.ended")} action={{ label: t("mobile.terminal.new"), onPress: () => setAsking("new") }} />
          ) : null}
          <View style={styles.out} onLayout={(e) => resize(e.nativeEvent.layout.width - margin.card * 2, e.nativeEvent.layout.height)}>
            <ScrollView
              ref={list}
              onContentSizeChange={() => {
                if (atEnd) list.current?.scrollToEnd({ animated: false })
                else setMore(true)
              }}
              onScroll={(e) => {
                const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent
                const end = contentOffset.y + layoutMeasurement.height >= contentSize.height - font.lineHeight * 2
                setAtEnd(end)
                if (end) setMore(false)
              }}
              scrollEventThrottle={100}
              accessibilityLabel={t("mobile.terminal.output")}
            >
              <ScrollView horizontal contentContainerStyle={styles.outInner}>
                <View>
                  {term.lines.map((cells, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: the screen's lines are its rows
                    <Line key={i} cells={cells} font={font} />
                  ))}
                </View>
              </ScrollView>
            </ScrollView>
            {more && !atEnd ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t("mobile.terminal.toEnd")} onPress={() => list.current?.scrollToEnd({ animated: false })} style={styles.toEnd}>
                <T kind="small" strong="semibold" tone="onAccent">
                  {t("mobile.terminal.toEnd")}
                </T>
              </Pressable>
            ) : null}
          </View>
          <ScrollView horizontal keyboardShouldPersistTaps="always" contentContainerStyle={styles.keys} style={styles.keyBar}>
            {TERM_KEYS.map((k) => (
              <Pressable
                key={k}
                accessibilityRole={k === "ctrl" ? "switch" : "button"}
                accessibilityLabel={t(`mobile.terminal.key.${k}`)}
                accessibilityState={k === "ctrl" ? { checked: ctrl } : undefined}
                disabled={phase !== "live"}
                onPress={() => key(k)}
                style={({ pressed }) => [styles.key, k === "ctrl" && ctrl && { backgroundColor: color.accent }, { opacity: phase !== "live" ? 0.45 : pressed ? 0.7 : 1 }]}
              >
                <T kind="small" strong="medium" tone={k === "ctrl" && ctrl ? "onAccent" : "text"}>
                  {t(`mobile.terminal.keyCap.${k}`)}
                </T>
              </Pressable>
            ))}
          </ScrollView>
          <View style={[styles.inputRow, { paddingBottom: insets.bottom + space.s }]}>
            <TextInput
              accessibilityLabel={t("mobile.terminal.input")}
              placeholder={t("mobile.terminal.input")}
              placeholderTextColor={color.muted}
              value=""
              onChangeText={typed}
              onSubmitEditing={() => send("\r")}
              onKeyPress={(e) => {
                if (e.nativeEvent.key === "Backspace") send("\x7f")
              }}
              editable={phase === "live"}
              blurOnSubmit={false}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              returnKeyType="send"
              style={[styles.input, { fontFamily: MONO }]}
            />
          </View>
        </KeyboardAvoidingView>
      )}

      <ConfirmAct
        open={asking !== undefined || (shell !== undefined && phase === "closed")}
        title={shell && phase === "closed" ? t("mobile.terminal.reopenTitle", { n: shell.n }) : t("mobile.terminal.openTitle", { project: name })}
        consequence={t("mobile.terminal.openBody", { folder })}
        verb={t("mobile.terminal.openVerb")}
        onConfirm={async (c) => {
          await open(c, asking === "new" ? undefined : shell)
          setAsking(undefined)
        }}
        onClose={() => {
          setAsking(undefined)
          if (phase === "closed") setShell(undefined)
        }}
      />
      <Sheet open={menu} onClose={() => setMenu(false)} title={t("mobile.chat.more")} closeLabel={t("mobile.cancel")}>
        <Button
          variant="secondary"
          label={t("mobile.terminal.copyAll")}
          onPress={() => {
            setMenu(false)
            Clipboard.setStringAsync(textOf(term))
          }}
        />
        <Button
          variant="secondary"
          label={t("mobile.terminal.readLast")}
          onPress={() => {
            setMenu(false)
            AccessibilityInfo.announceForAccessibility(lastOutput(term) || t("mobile.terminal.nothingYet"))
          }}
        />
        <View style={styles.sizes}>
          <View style={ui.grow}>
            <Button variant="secondary" label={t("mobile.terminal.smaller")} disabled={sizeStep === 0} onPress={() => setSizeStep((s) => Math.max(0, s - 1))} />
          </View>
          <View style={ui.grow}>
            <Button variant="secondary" label={t("mobile.terminal.bigger")} disabled={sizeStep === SIZES.length - 1} onPress={() => setSizeStep((s) => Math.min(SIZES.length - 1, s + 1))} />
          </View>
        </View>
        {shell ? (
          <Button
            variant="link"
            label={t("mobile.terminal.closeNamed", { n: shell.n })}
            onPress={() => {
              setMenu(false)
              closeShell(shell)
            }}
          />
        ) : null}
      </Sheet>
    </View>
  )
}

// One line of output: runs of one colour; no wrap (the output scrolls sideways). A line that didn't change keeps its
// cells (feed copies only the rows it touches), so it isn't drawn again.
const Line = memo(function Line({ cells, font }: { cells: Term["lines"][number]; font: (typeof SIZES)[number] }) {
  const spans = spansOf(cells)
  return (
    <Text style={[font, styles.mono, { color: color.text }]} numberOfLines={1}>
      {spans.length === 0
        ? " "
        : spans.map((s, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a line's runs are in place
            <Text key={i} style={{ color: s.fg ? INK[s.fg] : color.text, fontWeight: s.bold ? "700" : "400" }}>
              {s.text}
            </Text>
          ))}
    </Text>
  )
})

function Small({ label, glyph, onPress }: { label: string; glyph: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={(size.touch - size.pill) / 2} style={({ pressed }) => [styles.small, { opacity: pressed ? 0.7 : 1 }]}>
      <T kind="lead" tone="secondary">
        {glyph}
      </T>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  top: { flexDirection: "row", alignItems: "center", gap: space.s, minHeight: size.top, paddingHorizontal: margin.list, paddingBottom: space.s },
  start: { padding: margin.list, gap: space.l },
  shellRow: { flexDirection: "row", alignItems: "center", gap: space.s, padding: space.m, borderRadius: radius.card, backgroundColor: color.surface },
  runs: { gap: space.s, marginTop: space.m },
  run: { gap: space.xs / 2, paddingVertical: space.xs },
  runCommand: { fontFamily: MONO },
  out: { flex: 1, backgroundColor: color.frame },
  outInner: { paddingHorizontal: margin.card, paddingVertical: space.s },
  mono: { fontFamily: MONO },
  toEnd: { position: "absolute", alignSelf: "center", bottom: space.m, minHeight: size.touch, paddingHorizontal: space.l, justifyContent: "center", borderRadius: radius.round, backgroundColor: color.accent },
  keyBar: { flexGrow: 0, backgroundColor: color.raised },
  keys: { alignItems: "center", gap: space.xs, minHeight: size.touch, paddingHorizontal: space.s },
  key: { minWidth: size.touch, minHeight: size.touch - space.s, paddingHorizontal: space.s, alignItems: "center", justifyContent: "center", borderRadius: radius.control, backgroundColor: color.surface },
  inputRow: { paddingHorizontal: margin.card, paddingTop: space.s, backgroundColor: color.raised },
  input: { minHeight: size.field, borderRadius: radius.control, paddingHorizontal: space.l, backgroundColor: color.surface, color: color.text, ...type.body },
  small: { width: size.pill, height: size.pill, alignItems: "center", justifyContent: "center" },
  sizes: { flexDirection: "row", gap: space.s }
})
