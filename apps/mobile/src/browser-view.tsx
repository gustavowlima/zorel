// The browser screen (design spec M1–M3 §5.7, M4–M6 §1.1, frame 09), as a place or opened from a chat. The tabs as
// pills, then a card with the address and the live page at its width. Watching: the agent's pointer and name tag in
// its hue, the bar "{agent} is using · what it's doing" with Take over, and the chat's box. Taking over is "decide or control": the sheet,
// the phone's lock, then the socket reopens signed (browser.ts). In control: tap clicks, drag scrolls, pinch zooms
// (here only), a long press opens Open options · Double tap · Zoom here · Type in this field; each tap flashes a blue
// ring; the bar holds Keyboard · Whole page · More · Hand back to {agent}. Handing back, two quiet minutes (the
// server's lease), the background or a cut all reopen it unsigned: control needs the lock again.
import type { Agent, Chat } from "@zorel/contracts"
import type { BrowserAct, BrowserTab } from "@zorel/contracts/browser"
import { t } from "@zorel/i18n"
import * as Clipboard from "expo-clipboard"
import { getRandomBytes } from "expo-crypto"
import * as SecureStore from "expo-secure-store"
import { Base64Url } from "effect/encoding"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Alert, AppState, Image, KeyboardAvoidingView, PanResponder, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native"
import { type BrowserSocket, type BrowserState, browserPath, doingLine, KEYS, type Mode, MAX_ZOOM, modeOf, NO_ZOOM, openBrowser, pinch, scrollFrame, tapFrame, type Zoom } from "./browser.ts"
import { Composer } from "./composer.tsx"
import { ConfirmAct } from "./confirm.tsx"
import { type Cut, cutOf } from "./cuts.ts"
import { Face, toneOf } from "./face.tsx"
import { useLink } from "./link.tsx"
import { session } from "./server.ts"
import { type Confirmation, socketSignature } from "./signed.ts"
import { agentHues, color, face, radius, size, space, type } from "./theme.ts"
import { Button, Empty, MONO, Notice, Sheet, T, styles as ui } from "./ui.tsx"
import { addressed, membersOf } from "./view.ts"
import { WhoAnswers } from "./who.tsx"
import { LockGlyph, PointerGlyph } from "./work-glyphs.tsx"

const LONG_PRESS_MS = 500
const MOVE_SLOP = 8
const TAP_RING_MS = 400
const RETRY_MS = 2000
const RETRY_MAX_MS = 30_000
const TIP_KEY = "zorel.tour.browser"

type Point = { x: number; y: number }
const CHIP_H = space.xxl + 6 // a tab pill (frame 09)
const CHIP_MAX = size.menuWidth - size.toolbar // a long title is cut

export function BrowserView({ chat, top }: { chat: Chat; top: React.ReactNode }) {
  const { device, agents, live, cut: cutLink, state: link } = useLink()
  const [signed, setSigned] = useState<Record<string, string> | undefined>(undefined) // the handshake's signature, while driving
  const [generation, setGeneration] = useState(0)
  const [front, setFront] = useState(AppState.currentState !== "background")
  const [state, setState] = useState<BrowserState | undefined>(undefined)
  const [frame, setFrame] = useState<string | undefined>(undefined)
  const [frameSize, setFrameSize] = useState<{ w: number; h: number } | undefined>(undefined)
  const [act, setAct] = useState<BrowserAct | undefined>(undefined)
  const [previews, setPreviews] = useState<Readonly<Record<string, string>>>({})
  const [ended, setEnded] = useState<Cut | undefined>(undefined)
  const [offline, setOffline] = useState(false)
  const [notice, setNotice] = useState<string | undefined>(undefined)
  const [asking, setAsking] = useState(false)
  const [sheet, setSheet] = useState<"tabs" | "keyboard" | "more" | "press" | undefined>(undefined)
  const [pressAt, setPressAt] = useState<Point | undefined>(undefined)
  const [zoom, setZoom] = useState<Zoom>(NO_ZOOM)
  const [view, setView] = useState({ w: 0, h: 0 })
  const [ring, setRing] = useState<Point | undefined>(undefined)
  const [tip, setTip] = useState(false)
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<Agent | undefined>(undefined)
  const socket = useRef<BrowserSocket | null>(null)
  // Driving, since the socket opened signed: "taking" once the still wheel went, "holding" once the server said so (only
  // then does "not held any more" mean the two minutes passed).
  const held = useRef<"no" | "taking" | "holding">("no")
  const attempts = useRef(0)
  const mode: Mode = modeOf(state, signed !== undefined)

  const members = membersOf(chat, agents)
  const lead = members[0]
  const acting = agents.find((a) => a.id === act?.agentId) ?? lead
  const actingName = acting?.name ?? t("common.assistant")
  const actingHue = acting ? (agentHues[toneOf(acting, agents) % agentHues.length] ?? color.accent) : color.accent // its pointer and tag
  const chosen = picked && members.some((a) => a.id === picked.id) ? picked : (acting ?? lead)
  const tabs = state?.tabs ?? []
  const active = tabs.find((x) => x.active)
  const tabIndex = active ? tabs.indexOf(active) + 1 : 0

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setFront(s === "active" || s === "inactive"))
    return () => sub.remove()
  }, [])

  // Back to watching: the signature is dropped, the socket reopens with the session alone.
  const watchAgain = useCallback(() => {
    held.current = "no"
    setSigned(undefined)
    setGeneration((g) => g + 1)
  }, [])

  // The socket: open in front, closed in the background (a return watches: control asks the lock again).
  // biome-ignore lint/correctness/useExhaustiveDependencies: `generation` reopens on purpose (a retry, back to watching)
  useEffect(() => {
    if (!device || !front) return
    let gone = false
    let retry: ReturnType<typeof setTimeout> | undefined
    session(device).then(
      (s) => {
        if (gone) return
        setOffline(false)
        socket.current = openBrowser(device.server, chat.id, { authorization: `Bearer ${s.token}`, ...(signed ?? {}) }, {
          state: (st) => {
            setState(st)
            setEnded(undefined)
            attempts.current = 0
            if (!signed) return
            if (st.mayControl && held.current === "no") {
              // Take over now, not at the first tap: any input makes this phone the holder (a still wheel).
              held.current = "taking"
              socket.current?.send({ t: "wheel", x: 0.5, y: 0.5, dx: 0, dy: 0 })
            } else if (st.userControl && st.yours) held.current = "holding"
            else if (held.current === "holding" && !st.userControl) {
              // Two minutes without a touch: the server handed it back.
              setNotice(t("mobile.browser.backTo", { name: actingName }))
              watchAgain()
            }
          },
          act: setAct,
          previews: setPreviews,
          error: (m) => {
            if (m === "watch_only") setState((st) => (st ? { ...st, mayControl: false } : st))
          },
          frame: setFrame,
          closed: (code) => {
            const why = cutOf(code)
            setEnded(why)
            if (why === "device_removed" || why === "session_ended") cutLink(why)
            if (why === "device_removed") return
            // Opened signed but refused before it said anything: taking over didn't work.
            if (signed && held.current === "no" && !why) setNotice(t("mobile.browser.takeFailed"))
            // Any other end: watch again in a moment (driving again needs the lock), waiting longer each time.
            held.current = "no"
            if (signed) setSigned(undefined)
            const wait = Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** attempts.current++)
            retry = setTimeout(() => setGeneration((g) => g + 1), wait)
          }
        })
      },
      () => {
        if (gone) return
        setOffline(true)
        retry = setTimeout(() => setGeneration((g) => g + 1), RETRY_MS * 2)
      }
    )
    return () => {
      gone = true
      if (retry) clearTimeout(retry)
      socket.current?.close()
      socket.current = null
    }
  }, [device, chat.id, front, signed, generation])

  // In the background, control ends with the socket; back in front it watches.
  useEffect(() => {
    if (!front && signed) {
      held.current = "no"
      setSigned(undefined)
    }
  }, [front, signed])

  // The first time in control: how the gestures work.
  useEffect(() => {
    if (mode !== "control") return
    SecureStore.getItemAsync(TIP_KEY).then((v) => setTip(!v), () => {})
  }, [mode])

  const send = (f: Parameters<BrowserSocket["send"]>[0]) => socket.current?.send(f)

  const takeOver = async (c: Confirmation) => {
    if (!device) return
    const nonce = Base64Url.encode(getRandomBytes(18))
    setSigned(socketSignature(device, browserPath(chat.id), c, nonce))
  }
  const handBack = () => {
    send({ t: "release" })
    watchAgain()
  }

  // ---------- gestures ----------
  const viewRef = useRef(view)
  viewRef.current = view
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  const modeRef = useRef(mode)
  modeRef.current = mode
  const frameW = useRef<number | undefined>(undefined)
  frameW.current = frameSize?.w
  const gesture = useRef({ start: { x: 0, y: 0 }, last: { x: 0, y: 0 }, moved: false, pinchFrom: 0, long: false, timer: undefined as ReturnType<typeof setTimeout> | undefined })

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          const g = gesture.current
          const p = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY }
          g.start = p
          g.last = p
          g.moved = false
          g.long = false
          g.pinchFrom = 0
          if (g.timer) clearTimeout(g.timer)
          g.timer = setTimeout(() => {
            if (g.moved || modeRef.current !== "control") return
            g.long = true
            setPressAt(g.start)
            setSheet("press")
          }, LONG_PRESS_MS)
        },
        onPanResponderMove: (e) => {
          const g = gesture.current
          const touches = e.nativeEvent.touches
          if (touches.length >= 2) {
            const [a, b] = [touches[0]!, touches[1]!]
            const distance = Math.hypot(a.locationX - b.locationX, a.locationY - b.locationY)
            const focal = { x: (a.locationX + b.locationX) / 2, y: (a.locationY + b.locationY) / 2 }
            if (g.pinchFrom > 0) setZoom((z) => pinch(z, focal, distance / g.pinchFrom, viewRef.current))
            g.pinchFrom = distance
            g.moved = true
            return
          }
          const p = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY }
          if (!g.moved && Math.hypot(p.x - g.start.x, p.y - g.start.y) < MOVE_SLOP) return
          g.moved = true
          const drag = { dx: p.x - g.last.x, dy: p.y - g.last.y }
          g.last = p
          if (modeRef.current === "control") socket.current?.send(scrollFrame(p, viewRef.current, zoomRef.current, drag, frameW.current))
          else if (zoomRef.current.scale > 1) setZoom((z) => pinch({ ...z, x: z.x + drag.dx, y: z.y + drag.dy }, p, 1, viewRef.current))
        },
        onPanResponderRelease: () => {
          const g = gesture.current
          if (g.timer) clearTimeout(g.timer)
          if (g.moved || g.long || modeRef.current !== "control") return
          socket.current?.send(tapFrame(g.start, viewRef.current, zoomRef.current))
          setRing(g.start)
          setTimeout(() => setRing(undefined), TAP_RING_MS)
        },
        onPanResponderTerminate: () => {
          const g = gesture.current
          if (g.timer) clearTimeout(g.timer)
        }
      }),
    []
  )

  const pressOption = (option: "options" | "double" | "zoom" | "type") => {
    const at = pressAt
    setSheet(undefined)
    if (!at) return
    if (option === "options") send(tapFrame(at, view, zoom, 1, "right"))
    else if (option === "double") send(tapFrame(at, view, zoom, 2))
    else if (option === "zoom") setZoom((z) => pinch(z, at, 2, view))
    else {
      send(tapFrame(at, view, zoom))
      setSheet("keyboard")
    }
  }

  const sendText = (text: string) => {
    if (!live || !text) return
    live.send({ chatId: chat.id, clientId: Base64Url.encode(getRandomBytes(12)), text: addressed(text, chosen, lead) }).catch(() => setNotice(t("mobile.chat.notSent")))
  }

  // ---------- drawing ----------
  const shownH = frameSize && view.w ? (view.w * frameSize.h) / frameSize.w : 0
  const page = { w: view.w, h: shownH }
  const cursor = act && !act.done && act.x !== undefined && act.y !== undefined && frameSize ? { x: zoom.x + (act.x / frameSize.w) * page.w * zoom.scale, y: zoom.y + (act.y / frameSize.h) * page.h * zoom.scale } : undefined
  const pageLabel = mode === "control" ? t("mobile.browser.pageControl", { title: active?.title ?? "" }) : t("mobile.browser.pageWatch", { title: active?.title ?? "", name: actingName })

  return (
    <View style={styles.screen}>
      {top}
      {tabs.length > 0 ? <TabChips tabs={tabs} onOpen={(tab) => send(mode === "control" ? { t: "tab", id: tab.id } : { t: "view", id: tab.id })} /> : null}
      {ended && ended !== "device_removed" ? <Notice tone="info" text={t(`mobile.cut.${ended}`)} /> : null}
      {offline || link !== "live" ? <Notice text={t("mobile.browser.offline")} /> : null}
      {notice ? <Notice tone="info" text={notice} action={{ label: t("mobile.menu.close"), onPress: () => setNotice(undefined) }} /> : null}
      {mode === "control" && tip ? (
        <Notice
          tone="info"
          text={t("mobile.browser.tip")}
          action={{
            label: t("mobile.tour.gotIt"),
            onPress: () => {
              setTip(false)
              SecureStore.setItemAsync(TIP_KEY, "1")
            }
          }}
        />
      ) : null}
      <KeyboardAvoidingView style={ui.grow} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={styles.browser}>
          <AddressBar tab={active} control={mode === "control"} onNav={(url) => send({ t: "nav", url })} onBack={() => send({ t: "back" })} onForward={() => send({ t: "forward" })} onReload={() => send({ t: "reload" })} />
          <View style={styles.stage} onLayout={(e) => setView({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
            {!state ? (
              <View style={styles.middle} accessible accessibilityRole="progressbar" accessibilityLabel={t("mobile.browser.opening")} />
            ) : tabs.length === 0 ? (
              <Empty title={t("mobile.browser.emptyTitle")} body={t("mobile.browser.emptyBody")} />
            ) : (
              <View style={[styles.page, { height: shownH || undefined }]} accessible accessibilityRole="image" accessibilityLabel={pageLabel} {...responder.panHandlers}>
                {frame ? (
                  <Image
                    source={{ uri: frame }}
                    fadeDuration={0}
                    onLoad={(e) => {
                      const { width, height } = e.nativeEvent.source
                      if (width && height && (width !== frameSize?.w || height !== frameSize?.h)) setFrameSize({ w: width, h: height })
                    }}
                    style={[{ width: page.w, height: shownH || page.w * 0.625 }, styles.frame, { transform: [{ translateX: zoom.x }, { translateY: zoom.y }, { scale: zoom.scale }] }]}
                  />
                ) : null}
                {cursor && mode !== "control" ? (
                  <View pointerEvents="none" style={[styles.cursor, { left: cursor.x, top: cursor.y }]}>
                    <PointerGlyph color={actingHue} />
                    <View style={[styles.cursorTag, { backgroundColor: actingHue }]}>
                      {acting && <Face tone={toneOf(acting, agents)} size={face.xs} />}
                      <T kind="label" strong="semibold" numberOfLines={1} style={styles.onHue}>
                        {actingName}
                      </T>
                    </View>
                  </View>
                ) : null}
                {ring ? <View pointerEvents="none" style={[styles.ring, { left: ring.x - size.touch / 2, top: ring.y - size.touch / 2 }]} /> : null}
                {zoom.scale > 1 ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={t("mobile.browser.zoomReset", { percent: Math.round(zoom.scale * 100) })} onPress={() => setZoom(NO_ZOOM)} style={styles.zoomBadge}>
                    <T kind="label" strong="semibold">{`${Math.round(zoom.scale * 100)}%`}</T>
                  </Pressable>
                ) : null}
              </View>
            )}
          </View>
        </View>
        {mode === "control" ? (
          <>
            <View style={styles.controlStrip} accessibilityLiveRegion="polite">
              <T kind="small" strong="semibold" tone="onAccent">
                {t("mobile.browser.inControl", { name: actingName })}
              </T>
            </View>
            <View style={styles.bar}>
              <Tool label={t("mobile.browser.keyboard")} onPress={() => setSheet("keyboard")} />
              <Tool label={t("mobile.browser.wholePage")} onPress={() => setZoom(NO_ZOOM)} disabled={zoom.scale === 1} />
              <Tool label={t("mobile.browser.more")} onPress={() => setSheet("more")} />
              <View style={ui.grow}>
                <Button compact label={t("mobile.browser.handBack", { name: actingName })} onPress={handBack} />
              </View>
            </View>
          </>
        ) : (
          <>
            {state && tabs.length > 0 ? (
              <View style={styles.strip}>
                {acting && <Face tone={toneOf(acting, agents)} size={face.l} state={act && !act.done ? "working" : "idle"} />}
                <View style={ui.grow}>
                  <T kind="body" strong="medium" numberOfLines={1}>
                    {mode === "masked" ? t("mobile.browser.masked") : act && !act.done ? t("mobile.browser.usingShort", { name: actingName }) : t("mobile.browser.agentTab", { name: actingName })}
                  </T>
                  <T kind="small" tone="muted" numberOfLines={1}>
                    {act && !act.done && mode !== "masked" ? doingLine(act, actingName) : [chat.title || t("mobile.recent.untitled"), t("mobile.browser.tabOf", { n: tabIndex, count: tabs.length })].join(" · ")}
                  </T>
                </View>
                {mode === "watchOnly" ? null : (
                  <View>
                    <Button compact label={t("mobile.browser.takeOver")} disabled={link !== "live"} onPress={() => setAsking(true)} />
                  </View>
                )}
              </View>
            ) : null}
            {mode === "watchOnly" ? <Notice tone="info" text={t("mobile.browser.watchOnly")} /> : null}
            <Composer
              placeholder={t("mobile.chat.placeholder", { name: chosen?.name ?? t("common.assistant") })}
              who={chosen}
              agents={agents}
              onWho={() => setPicking(true)}
              onSend={sendText}
              disabled={!live}
              members={members}
            />
          </>
        )}
      </KeyboardAvoidingView>

      <ConfirmAct
        open={asking}
        title={t("mobile.browser.takeOverTitle")}
        consequence={t("mobile.browser.takeOverBody", { name: actingName })}
        verb={t("mobile.browser.takeOver")}
        onConfirm={takeOver}
        onClose={() => setAsking(false)}
        onCancelled={() => setNotice(t("mobile.browser.stillWatching"))}
      />
      <KeyboardSheet open={sheet === "keyboard"} onClose={() => setSheet(undefined)} onText={(text) => send({ t: "text", text })} onKey={(key) => send({ t: "key", key })} />
      <TabsSheet
        open={sheet === "tabs"}
        onClose={() => setSheet(undefined)}
        tabs={tabs}
        previews={previews}
        agents={agents}
        control={mode === "control"}
        onOpen={(tab) => {
          setSheet(undefined)
          send(mode === "control" ? { t: "tab", id: tab.id } : { t: "view", id: tab.id })
        }}
        onClose1={(tab) => send({ t: "close", id: tab.id })}
        onNew={() => {
          setSheet(undefined)
          send({ t: "newtab" })
        }}
        onShow={() => send({ t: "previews" })}
      />
      <Sheet open={sheet === "more"} onClose={() => setSheet(undefined)} title={t("mobile.browser.more")} closeLabel={t("mobile.cancel")}>
        <Button variant="secondary" label={t("mobile.browser.tabs", { count: tabs.length })} onPress={() => setSheet("tabs")} />
        <Button variant="secondary" label={t("mobile.browser.reload")} onPress={() => {
            setSheet(undefined)
            send({ t: "reload" })
          }}
        />
        <Button variant="secondary" label={t("mobile.browser.copyAddress")} disabled={!active} onPress={() => {
            setSheet(undefined)
            if (active) Clipboard.setStringAsync(active.url)
          }}
        />
      </Sheet>
      <Sheet open={sheet === "press"} onClose={() => setSheet(undefined)} title={t("mobile.browser.pressTitle")} closeLabel={t("mobile.cancel")}>
        <Button variant="secondary" label={t("mobile.browser.pressOptions")} onPress={() => pressOption("options")} />
        <Button variant="secondary" label={t("mobile.browser.pressDouble")} onPress={() => pressOption("double")} />
        <Button variant="secondary" label={t("mobile.browser.pressZoom")} disabled={zoom.scale >= MAX_ZOOM} onPress={() => pressOption("zoom")} />
        <Button variant="secondary" label={t("mobile.browser.pressType")} onPress={() => pressOption("type")} />
      </Sheet>
      <WhoAnswers open={picking} onClose={() => setPicking(false)} choices={members} agents={agents} recommended={lead} chosen={chosen} onChoose={setPicked} />
    </View>
  )
}

// The browser's tabs over its card (frame 09): pills, the one on screen on the selection fill; a tap shows it (and, in
// control, switches to it).
function TabChips({ tabs, onOpen }: { tabs: ReadonlyArray<BrowserTab>; onOpen: (tab: BrowserTab) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipBar} contentContainerStyle={styles.chips} accessibilityRole="tablist">
      {tabs.map((tab, i) => (
        <Pressable
          key={tab.id}
          accessibilityRole="tab"
          accessibilityLabel={t("mobile.tabOf", { name: tab.title || tab.url, n: i + 1, count: tabs.length })}
          accessibilityState={{ selected: tab.active }}
          onPress={() => onOpen(tab)}
          hitSlop={(size.touch - CHIP_H) / 2}
          style={({ pressed }) => [styles.chip, tab.active && ui.selected, { opacity: pressed ? 0.7 : 1 }]}
        >
          <T kind="small" tone={tab.active ? "text" : "muted"} numberOfLines={1}>
            {tab.title || tab.url.replace(/^https?:\/\//, "")}
          </T>
        </Pressable>
      ))}
    </ScrollView>
  )
}

// The address at the top of the browser's card: only the address while watching; back, forward and reload around an editable one in
// control. (The server doesn't say yet whether back or forward can go: both stay on.)
function AddressBar({ tab, control, onNav, onBack, onForward, onReload }: { tab: BrowserTab | undefined; control: boolean; onNav: (url: string) => void; onBack: () => void; onForward: () => void; onReload: () => void }) {
  const [typing, setTyping] = useState<string | undefined>(undefined)
  const url = tab?.url ?? ""
  return (
    <View style={[styles.address, control && styles.addressControl]}>
      {control && <Round label={t("mobile.browser.back")} glyph="‹" onPress={onBack} />}
      {control && <Round label={t("mobile.browser.forward")} glyph="›" onPress={onForward} />}
      {control ? (
        <TextInput
          accessibilityLabel={t("mobile.browser.address")}
          value={typing ?? url}
          onChangeText={setTyping}
          onSubmitEditing={() => {
            if (typing?.trim()) onNav(typing.trim())
            setTyping(undefined)
          }}
          onBlur={() => setTyping(undefined)}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          returnKeyType="go"
          selectTextOnFocus
          placeholderTextColor={color.muted}
          style={[styles.addressField, styles.mono]}
        />
      ) : (
        <View style={[ui.grow, styles.addressRead]} accessible accessibilityLabel={`${t("mobile.browser.address")}: ${url}`}>
          <LockGlyph />
          <T kind="small" tone="secondary" numberOfLines={1} style={ui.grow}>
            {url.replace(/^https?:\/\//, "")}
          </T>
        </View>
      )}
      {control && <Round label={t("mobile.browser.reload")} glyph="↻" onPress={onReload} />}
    </View>
  )
}

function Round({ label, glyph, onPress }: { label: string; glyph: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={(size.touch - size.pill) / 2} style={({ pressed }) => [styles.round, { opacity: pressed ? 0.7 : 1 }]}>
      <T kind="lead" tone="secondary">
        {glyph}
      </T>
    </Pressable>
  )
}

function Tool({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.tool, { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 }]}>
      <T kind="small" tone="secondary" numberOfLines={1}>
        {label}
      </T>
    </Pressable>
  )
}

// Typing on the page: the text is written here and goes at once (dictation works), with the special keys and Paste.
function KeyboardSheet({ open, onClose, onText, onKey }: { open: boolean; onClose: () => void; onText: (text: string) => void; onKey: (key: string) => void }) {
  const [text, setText] = useState("")
  const sendIt = () => {
    if (text) onText(text)
    setText("")
  }
  return (
    <Sheet open={open} onClose={onClose} title={t("mobile.browser.keyboard")} closeLabel={t("mobile.cancel")}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.keys} keyboardShouldPersistTaps="handled">
        {KEYS.map((k) => (
          <Pressable key={k.id} accessibilityRole="button" accessibilityLabel={t(`mobile.browser.key.${k.id}`)} onPress={() => onKey(k.key)} style={({ pressed }) => [styles.key, { opacity: pressed ? 0.7 : 1 }]}>
            <T kind="small" strong="medium">
              {t(`mobile.browser.keyCap.${k.id}`)}
            </T>
          </Pressable>
        ))}
        <Pressable accessibilityRole="button" accessibilityLabel={t("mobile.browser.paste")} onPress={() => Clipboard.getStringAsync().then((s) => s && onText(s), () => {})} style={({ pressed }) => [styles.key, { opacity: pressed ? 0.7 : 1 }]}>
          <T kind="small" strong="medium">
            {t("mobile.browser.paste")}
          </T>
        </Pressable>
      </ScrollView>
      <View style={styles.typeRow}>
        <TextInput
          accessibilityLabel={t("mobile.browser.typeHere")}
          placeholder={t("mobile.browser.typeHere")}
          placeholderTextColor={color.muted}
          value={text}
          onChangeText={setText}
          onSubmitEditing={sendIt}
          autoFocus
          returnKeyType="send"
          style={[styles.typeField, ui.grow]}
        />
        <Button compact label={t("mobile.browser.send")} disabled={!text} onPress={sendIt} />
      </View>
    </Sheet>
  )
}

// The chat's tabs as thumbnails with their owner (a face or "You"), title and address, × and New tab (in control).
function TabsSheet(p: {
  open: boolean
  onClose: () => void
  tabs: ReadonlyArray<BrowserTab>
  previews: Readonly<Record<string, string>>
  agents: ReadonlyArray<Agent>
  control: boolean
  onOpen: (tab: BrowserTab) => void
  onClose1: (tab: BrowserTab) => void
  onNew: () => void
  onShow: () => void
}) {
  const { open, onShow } = p
  useEffect(() => {
    if (open) onShow()
  }, [open, onShow])
  const ownerName = (owner: string) => (owner === "you" ? t("mobile.browser.you") : (p.agents.find((a) => a.id === owner)?.name ?? t("common.assistant")))
  const closeTab = (tab: BrowserTab) => {
    if (tab.owner === "you") return p.onClose1(tab)
    Alert.alert(t("mobile.browser.closeTitle"), t("mobile.browser.closeBody", { name: ownerName(tab.owner) }), [
      { text: t("mobile.cancel"), style: "cancel" },
      { text: t("mobile.browser.closeTab"), style: "destructive", onPress: () => p.onClose1(tab) }
    ])
  }
  return (
    <Sheet open={p.open} onClose={p.onClose} title={t("mobile.browser.tabs", { count: p.tabs.length })} closeLabel={t("mobile.cancel")}>
      <ScrollView style={styles.tabList} contentContainerStyle={styles.tabGrid}>
        {p.tabs.map((tab) => {
          const preview = p.previews[tab.owner]
          return (
            <View key={tab.id} style={[styles.tabCard, tab.active && ui.selected]}>
              <Pressable accessibilityRole="button" accessibilityLabel={t("mobile.browser.tabLabel", { title: tab.title || tab.url, owner: ownerName(tab.owner) })} accessibilityState={{ selected: tab.active }} onPress={() => p.onOpen(tab)}>
                <View style={styles.thumb}>{preview ? <Image source={{ uri: `data:image/jpeg;base64,${preview}` }} style={styles.thumbImage} /> : null}</View>
                <View style={styles.tabText}>
                  <T kind="small" strong="semibold" numberOfLines={1}>
                    {tab.title || tab.url}
                  </T>
                  <T kind="label" tone="muted" numberOfLines={1}>
                    {`${ownerName(tab.owner)} · ${tab.url.replace(/^https?:\/\//, "")}`}
                  </T>
                </View>
              </Pressable>
              {p.control ? (
                <Pressable accessibilityRole="button" accessibilityLabel={t("mobile.browser.closeTabNamed", { title: tab.title || tab.url })} onPress={() => closeTab(tab)} hitSlop={space.m} style={styles.tabX}>
                  <T kind="small" strong="bold">
                    ×
                  </T>
                </Pressable>
              ) : null}
            </View>
          )
        })}
      </ScrollView>
      {p.control ? <Button variant="secondary" label={t("mobile.browser.newTab")} onPress={p.onNew} /> : null}
    </Sheet>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  middle: { flex: 1 },
  browser: { flex: 1, marginHorizontal: space.m, borderRadius: radius.card, borderWidth: 1, borderColor: color.borderStrong, backgroundColor: color.surface, overflow: "hidden" },
  stage: { flex: 1, overflow: "hidden", backgroundColor: color.code },
  page: { width: "100%", overflow: "hidden" },
  frame: { transformOrigin: "0 0" },
  cursor: { position: "absolute", flexDirection: "row", alignItems: "flex-start", gap: space.xs, maxWidth: "70%" },
  cursorTag: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 5, marginTop: space.m + 2, height: space.xxl - 2, paddingLeft: 3, paddingRight: space.s, borderRadius: radius.round },
  onHue: { color: color.onAgent },
  ring: { position: "absolute", width: size.touch, height: size.touch, borderRadius: size.touch / 2, borderWidth: 2, borderColor: color.accent, backgroundColor: color.accentSoft },
  zoomBadge: { position: "absolute", right: space.s, top: space.s, minHeight: size.touch, minWidth: size.touch, paddingHorizontal: space.s, alignItems: "center", justifyContent: "center", borderRadius: radius.control, backgroundColor: color.float },
  chipBar: { flexGrow: 0 },
  chips: { gap: 6, paddingHorizontal: space.m, paddingTop: space.xs, paddingBottom: space.s + 2 },
  chip: { height: CHIP_H, maxWidth: CHIP_MAX, paddingHorizontal: space.m, justifyContent: "center", borderRadius: radius.round, backgroundColor: color.fillFaint, borderWidth: 1, borderColor: color.border },
  address: { flexDirection: "row", alignItems: "center", gap: space.s, minHeight: size.backTop - space.s - 2, paddingHorizontal: space.m + 2, borderBottomWidth: 1, borderBottomColor: color.border },
  addressControl: { paddingHorizontal: space.xs },
  addressField: { flex: 1, minHeight: size.pill, borderRadius: radius.round, paddingHorizontal: space.m, backgroundColor: color.fillFaint, color: color.text, ...type.small },
  addressRead: { flexDirection: "row", alignItems: "center", gap: space.s },
  mono: { fontFamily: MONO },
  round: { width: size.pill, height: size.pill, borderRadius: size.pill / 2, alignItems: "center", justifyContent: "center" },
  strip: { flexDirection: "row", alignItems: "center", gap: space.m - 2, marginHorizontal: space.m, marginTop: space.s + 2, paddingVertical: space.s + 2, paddingLeft: space.m + 2, paddingRight: space.m, borderRadius: radius.card, backgroundColor: color.surface, borderWidth: 1, borderColor: color.border },
  controlStrip: { alignItems: "center", marginHorizontal: space.m, marginVertical: space.s, paddingVertical: space.s, borderRadius: radius.round, backgroundColor: color.accent },
  bar: { flexDirection: "row", alignItems: "center", gap: space.xs, minHeight: size.toolbar, paddingHorizontal: space.s, paddingBottom: space.s, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.border },
  tool: { minHeight: size.touch, minWidth: size.touch, paddingHorizontal: space.s, alignItems: "center", justifyContent: "center" },
  keys: { gap: space.s, paddingVertical: space.xs },
  key: { minHeight: size.touch, minWidth: size.touch, paddingHorizontal: space.m, alignItems: "center", justifyContent: "center", borderRadius: radius.control, backgroundColor: color.surface },
  typeRow: { flexDirection: "row", alignItems: "center", gap: space.s },
  typeField: { minHeight: size.field, borderRadius: radius.control, paddingHorizontal: space.l, backgroundColor: color.surface, color: color.text, ...type.body },
  tabList: { maxHeight: 460 },
  tabGrid: { flexDirection: "row", flexWrap: "wrap", gap: space.m },
  tabCard: { width: "47%", borderRadius: radius.control, overflow: "hidden", backgroundColor: color.surface, borderWidth: 2, borderColor: color.border },
  thumb: { height: size.thumb, backgroundColor: color.frame },
  thumbImage: { width: "100%", height: "100%" },
  tabText: { gap: space.xs / 2, padding: space.s },
  tabX: { position: "absolute", right: space.xs, top: space.xs, width: space.xxl, height: space.xxl, borderRadius: radius.round, alignItems: "center", justifyContent: "center", backgroundColor: color.float }
})
