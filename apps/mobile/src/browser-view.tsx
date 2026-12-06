// The browser screen (design spec M1–M3 §5.7, M4–M6 §1.1, frame 09), as a place or opened from a chat. The tabs as
// pills, then a card with the address and the live page at its width. Watching: the agent's pointer and name tag in
// its hue, the bar "{agent} is using · what it's doing" with Take over, and the chat's box. Taking over is "decide or control": the sheet,
// the phone's lock, then the socket reopens signed (browser.ts). In control: tap clicks, drag scrolls, pinch zooms
// (here only), a long press opens Open options · Double tap · Zoom here · Type in this field; each tap flashes a blue
// ring; the bar holds Keyboard · Whole page · More · Hand back to {agent}. Handing back, two quiet minutes (the
// server's lease), the background or a cut all reopen it unsigned: control needs the lock again.
import type { Agent, Chat } from "@zorel/contracts"
import type { BrowserAct } from "@zorel/contracts/browser"
import { t } from "@zorel/i18n"
import * as Clipboard from "expo-clipboard"
import { getRandomBytes } from "expo-crypto"
import * as SecureStore from "expo-secure-store"
import { Base64Url } from "effect/encoding"
import { useCallback, useEffect, useRef, useState } from "react"
import { AppState, Image, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from "react-native"
import { type BrowserSocket, type BrowserState, browserPath, doingLine, type Mode, MAX_ZOOM, modeOf, NO_ZOOM, openBrowser } from "./browser.ts"
import { type Point, type PressOption, useBrowserGestures } from "./browser-gestures.ts"
import { AddressBar, KeyboardSheet, TabChips, TabsSheet, Tool } from "./browser-parts.tsx"
import { Composer } from "./composer.tsx"
import { ConfirmAct } from "./confirm.tsx"
import { type Cut, cutOf } from "./cuts.ts"
import { Face, toneOf } from "./face.tsx"
import { useLink } from "./link.tsx"
import { session } from "./server.ts"
import { type Confirmation, socketSignature } from "./signed.ts"
import { agentHues, color, face, radius, size, space } from "./theme.ts"
import { Button } from "./ui-buttons.tsx"
import { Empty, Notice, Sheet } from "./ui-feedback.tsx"
import { styles as ui } from "./ui-styles.ts"
import { T } from "./ui-text.tsx"
import { addressed, membersOf } from "./view.ts"
import { WhoAnswers } from "./who.tsx"
import { PointerGlyph } from "./work-glyphs.tsx"

const RETRY_MS = 2000
const RETRY_MAX_MS = 30_000
const TIP_KEY = "zorel.tour.browser"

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
  const [view, setView] = useState({ w: 0, h: 0 })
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
        socket.current = openBrowser(device, chat.id, { authorization: `Bearer ${s.token}`, ...(signed ?? {}) }, {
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

  // ---------- gestures (browser-gestures.ts) ----------
  const { panHandlers, zoom, setZoom, ring, press } = useBrowserGestures({
    mode,
    view,
    frameWidth: frameSize?.w,
    send,
    onLongPress: (at) => {
      setPressAt(at)
      setSheet("press")
    }
  })
  const pressOption = (option: PressOption) => {
    setSheet(undefined)
    if (!pressAt) return
    press(option, pressAt)
    if (option === "type") setSheet("keyboard")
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
              <View style={[styles.page, { height: shownH || undefined }]} accessible accessibilityRole="image" accessibilityLabel={pageLabel} {...panHandlers}>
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
                      {acting && <Face name={acting.name} tone={toneOf(acting, agents)} size={face.xs} />}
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
                {acting && <Face name={acting.name} tone={toneOf(acting, agents)} size={face.l} state={act && !act.done ? "working" : "idle"} />}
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
  strip: { flexDirection: "row", alignItems: "center", gap: space.m - 2, marginHorizontal: space.m, marginTop: space.s + 2, paddingVertical: space.s + 2, paddingLeft: space.m + 2, paddingRight: space.m, borderRadius: radius.card, backgroundColor: color.surface, borderWidth: 1, borderColor: color.border },
  controlStrip: { alignItems: "center", marginHorizontal: space.m, marginVertical: space.s, paddingVertical: space.s, borderRadius: radius.round, backgroundColor: color.accent },
  bar: { flexDirection: "row", alignItems: "center", gap: space.xs, minHeight: size.toolbar, paddingHorizontal: space.s, paddingBottom: space.s, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.border }
})
