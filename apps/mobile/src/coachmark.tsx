// First-time tips on screen: when they show (`useTips`, the one first-run gate), the reusable `Coachmark` that points
// at an element, and `ExampleChips`, the example prompts that fill the composer. What each tip says lives in tips.ts.
// The screen dims, a ring follows the target's own shape, the card sits above or below it with a pointer, inside the
// safe areas; the screen reader reads the tip and its focus goes to the main action.
import { t } from "@zorel/i18n"
import * as SecureStore from "expo-secure-store"
import { type RefObject, useCallback, useEffect, useRef, useState } from "react"
import { AccessibilityInfo, findNodeHandle, Modal, Pressable, StyleSheet, useWindowDimensions, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useReducedMotion } from "./motion.ts"
import { color, margin, radius, size, space } from "./theme.ts"
import { type ExampleId, firstUnseen, placeCard, type Rect, spotlight, TIPS, type TipSpec, type TipTarget } from "./tips.ts"
import { Button } from "./ui-buttons.tsx"
import { styles as ui } from "./ui-styles.ts"
import { T, type ViewRef } from "./ui-text.tsx"

const keyOf = (id: TipTarget) => `zorel.tour.${id}` // kept on this phone; same keys as before, so seen tips stay seen
const RING = 2
const PAD = 4 // between the target and its ring
const GAP = space.m + 6 // between the ring and the card (room for the pointer)
const ARROW = 12
const CHIP = 32

function mark(id: TipTarget) {
  SecureStore.setItemAsync(keyOf(id), "1").catch((e) => console.warn("tips: could not save", e))
}

// The tour: starts at the first unseen tip once `ready`; next/back walk the registry, each tip passed is marked seen.
export function useTips(ready: boolean) {
  const [at, setAt] = useState<number | undefined>(undefined)
  useEffect(() => {
    if (!ready) return
    let live = true
    Promise.all(TIPS.map((tip) => SecureStore.getItemAsync(keyOf(tip.id)).then((v) => (v ? tip.id : undefined)))).then((ids) => {
      if (live) setAt(firstUnseen(new Set(ids.filter((id) => id !== undefined))))
    })
    return () => {
      live = false
    }
  }, [ready])
  const next = useCallback(() => {
    setAt((i) => {
      if (i === undefined) return i
      const tip = TIPS[i]
      if (tip) mark(tip.id)
      return i + 1 < TIPS.length ? i + 1 : undefined
    })
  }, [])
  const back = useCallback(() => setAt((i) => (i ? i - 1 : i)), [])
  // Closing early (the system back): every tip counts as seen.
  const finish = useCallback(() => {
    TIPS.forEach((tip) => {
      mark(tip.id)
    })
    setAt(undefined)
  }, [])
  return { at, tip: at === undefined ? undefined : TIPS[at], total: TIPS.length, next, back, finish }
}

// Example prompts as the canvas's Chip: filled, medium label, 32 high (44 to touch).
export function ExampleChips({ ids, onPick }: { ids: readonly ExampleId[]; onPick: (text: string) => void }) {
  return (
    <View style={styles.chips}>
      {ids.map((id) => {
        const text = t(`mobile.home.start.${id}`)
        return (
          <Pressable
            key={id}
            accessibilityRole="button"
            accessibilityLabel={text}
            accessibilityHint={t("mobile.home.start.ideaHint")}
            hitSlop={(size.touch - CHIP) / 2}
            onPress={() => onPick(text)}
            style={({ pressed }) => [styles.chip, pressed && ui.selected]}
          >
            <T kind="small" strong="medium" numberOfLines={1}>
              {text}
            </T>
          </Pressable>
        )
      })}
    </View>
  )
}
type CoachmarkProps = {
  tip: TipSpec
  at: number
  total: number
  target: RefObject<ViewRef | null>
  onNext: () => void
  onBack: () => void
  onClose: () => void
  onExample?: (text: string) => void
}

export function Coachmark({ tip, at, total, target, onNext, onBack, onClose, onExample }: CoachmarkProps) {
  const screen = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const reduced = useReducedMotion()
  const [rect, setRect] = useState<Rect | undefined>(undefined)
  const [cardHeight, setCardHeight] = useState(0)
  const main = useRef<ViewRef>(null)
  const title = t(tip.title)
  const body = t(tip.body)
  const step = t("mobile.tour.step", { n: at + 1, total })
  const last = at + 1 === total

  useEffect(() => {
    // After layout: where the target sits on the screen.
    setRect(undefined)
    const frame = requestAnimationFrame(() => target.current?.measureInWindow((x, y, width, height) => setRect({ x, y, width, height })))
    return () => cancelAnimationFrame(frame)
  }, [target])

  useEffect(() => {
    if (!rect) return
    AccessibilityInfo.announceForAccessibility(`${step}. ${title}. ${body}`)
    const node = main.current && findNodeHandle(main.current)
    if (node) AccessibilityInfo.setAccessibilityFocus(node)
  }, [rect, step, title, body])

  if (!rect) return null
  const ring = spotlight(rect, tip.shape, PAD + RING, screen)
  const cardX = margin.list
  const cardWidth = screen.width - margin.list * 2
  const band = { top: insets.top + space.s, bottom: screen.height - insets.bottom - space.s }
  const place = placeCard(ring, { width: cardWidth, height: cardHeight }, cardX, band, GAP, radius.card + ARROW)
  const pick =
    onExample &&
    ((text: string) => {
      onExample(text)
      onNext()
    })

  return (
    <Modal visible transparent animationType={reduced ? "none" : "fade"} onRequestClose={onClose} statusBarTranslucent>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: color.scrimTip }]} />
      <View pointerEvents="none" style={[styles.ring, { left: ring.x, top: ring.y, width: ring.width, height: ring.height, borderRadius: ring.radius }]} />
      <View
        accessibilityViewIsModal
        onLayout={(e) => setCardHeight(e.nativeEvent.layout.height)}
        style={[styles.card, { left: cardX, width: cardWidth, top: place.top }, !cardHeight && styles.hidden]}
      >
        <View pointerEvents="none" style={[styles.arrow, { left: place.arrowX - ARROW / 2 }, place.side === "below" ? styles.arrowUp : styles.arrowDown]} />
        <T kind="label" strong="semibold" tone="muted">
          {step}
        </T>
        <T kind="title" strong="semibold" accessibilityRole="header">
          {title}
        </T>
        <T kind="body" tone="secondary">
          {body}
        </T>
        {tip.examples && pick && (
          <View style={styles.examples}>
            <T kind="small" tone="muted">
              {t("mobile.tour.tryOne")}
            </T>
            <ExampleChips ids={tip.examples} onPick={pick} />
          </View>
        )}
        <View style={styles.actions}>
          {at > 0 && <Button label={t("mobile.tour.back")} variant="ghost" onPress={onBack} compact />}
          <View ref={main}>
            <Button label={last ? t("mobile.tour.gotIt") : t("mobile.tour.next")} onPress={onNext} compact />
          </View>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  ring: { position: "absolute", borderWidth: RING, borderColor: color.accent },
  card: { position: "absolute", gap: space.s, padding: space.l, borderRadius: radius.card, backgroundColor: color.float, borderWidth: 1, borderColor: color.borderStrong },
  hidden: { opacity: 0 },
  // The pointer: a square turned 45°, half of it outside the card's edge, same fill and hairline.
  arrow: { position: "absolute", width: ARROW, height: ARROW, backgroundColor: color.float, borderColor: color.borderStrong, transform: [{ rotate: "45deg" }] },
  arrowUp: { top: -ARROW / 2 - 1, borderLeftWidth: 1, borderTopWidth: 1 },
  arrowDown: { bottom: -ARROW / 2 - 1, borderRightWidth: 1, borderBottomWidth: 1 },
  examples: { gap: space.s, marginTop: space.xs },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: space.s, marginTop: space.xs },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.s },
  chip: { height: CHIP, maxWidth: "100%", justifyContent: "center", paddingHorizontal: space.m, borderRadius: radius.round, backgroundColor: color.control }
})
