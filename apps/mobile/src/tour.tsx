// First-time tips (design spec §5.2): taught once, at the right moment. Tip 1 points at the menu button, tip 2 at the
// message box; each shows once (kept on this phone). The screen behind dims to 60% and the target gets a blue ring; the
// screen reader reads the tip and its focus goes to "Got it".
import { t } from "@zorel/i18n"
import * as SecureStore from "expo-secure-store"
import { type RefObject, useCallback, useEffect, useRef, useState } from "react"
import { AccessibilityInfo, findNodeHandle, Modal, StyleSheet, View } from "react-native"
import { Button } from "./ui-buttons.tsx"
import { T, type ViewRef } from "./ui-text.tsx"
import { color, margin, radius, space } from "./theme.ts"

export type TipId = "menu" | "composer"
const ORDER: ReadonlyArray<TipId> = ["menu", "composer"]
const keyOf = (id: TipId) => `zorel.tour.${id}`

// The next tip still to show, once the screen is ready for it; `done` keeps it from showing again.
export function useTour(ready: boolean) {
  const [next, setNext] = useState<TipId | undefined>(undefined)
  useEffect(() => {
    if (!ready) return
    let live = true
    Promise.all(ORDER.map((id) => SecureStore.getItemAsync(keyOf(id)).then((v) => (v ? undefined : id)))).then((left) => {
      if (live) setNext(left.find((id) => id !== undefined))
    })
    return () => {
      live = false
    }
  }, [ready])
  const done = useCallback((id: TipId) => {
    SecureStore.setItemAsync(keyOf(id), "1")
    setNext(ORDER[ORDER.indexOf(id) + 1])
  }, [])
  return { next, done }
}

type Rect = { x: number; y: number; width: number; height: number }
const RING = 3

export function Tip({ id, target, onDone }: { id: TipId; target: RefObject<ViewRef | null>; onDone: () => void }) {
  const [rect, setRect] = useState<Rect | undefined>(undefined)
  const [cardHeight, setCardHeight] = useState(0)
  const gotIt = useRef<ViewRef>(null)
  const title = id === "menu" ? t("mobile.tour.menuTitle") : t("mobile.tour.composerTitle")
  const body = id === "menu" ? t("mobile.tour.menuBody") : t("mobile.tour.composerBody")
  const step = t("mobile.tour.step", { n: ORDER.indexOf(id) + 1, total: ORDER.length })

  useEffect(() => {
    // After layout: where the target sits on the screen.
    const frame = requestAnimationFrame(() => target.current?.measureInWindow((x, y, width, height) => setRect({ x, y, width, height })))
    return () => cancelAnimationFrame(frame)
  }, [target])

  useEffect(() => {
    if (!rect) return
    AccessibilityInfo.announceForAccessibility(`${step}. ${title}. ${body}`)
    const node = gotIt.current && findNodeHandle(gotIt.current)
    if (node) AccessibilityInfo.setAccessibilityFocus(node)
  }, [rect, step, title, body])

  if (!rect) return null
  const below = id === "menu"
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onDone} statusBarTranslucent>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: color.scrimTip }]} />
      <View pointerEvents="none" style={[styles.ring, { left: rect.x - RING * 2, top: rect.y - RING * 2, width: rect.width + RING * 4, height: rect.height + RING * 4, borderRadius: Math.min(rect.height, rect.width) / 2 + RING * 2 }]} />
      <View
        accessibilityViewIsModal
        onLayout={(e) => setCardHeight(e.nativeEvent.layout.height)}
        style={[styles.card, below ? { top: rect.y + rect.height + space.l } : { top: Math.max(space.xxl, rect.y - space.l - cardHeight) }, !below && !cardHeight && { opacity: 0 }]}
      >
        <T kind="label" strong="semibold" tone="muted">
          {step}
        </T>
        <T kind="title" strong="semibold" accessibilityRole="header">
          {title}
        </T>
        <T kind="body" tone="secondary">
          {body}
        </T>
        <View ref={gotIt} style={styles.action}>
          <Button label={t("mobile.tour.gotIt")} onPress={onDone} compact />
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  ring: { position: "absolute", borderWidth: RING, borderColor: color.accent },
  card: { position: "absolute", left: margin.list, right: margin.list, gap: space.s, padding: space.l, borderRadius: radius.card, backgroundColor: color.float, borderWidth: 1, borderColor: color.borderStrong },
  action: { alignSelf: "flex-end", marginTop: space.xs }
})
