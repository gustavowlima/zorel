// A picture open full screen (the desktop's viewer, screens/chat/attachments.rs): pinch to zoom, drag down to close, a
// close button; Back and the backdrop close too. Motion is transform and opacity only.
import { t } from "@zorel/i18n"
import { useMemo, useRef, useState } from "react"
import { Animated, Image, Modal, PanResponder, Pressable, StyleSheet, useWindowDimensions, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { NO_ZOOM, pinch, type Zoom } from "./browser.ts"
import { Close } from "./icons.tsx"
import { color, radius, size, space } from "./theme.ts"

const DISMISS_PX = 120 // dragged this far down (or flicked), the picture closes
const SLOP = 8 // a touch moves this far before it counts as a drag

export function PictureViewer({ uri, name, onClose }: { uri: string; name: string; onClose: () => void }) {
  const { width, height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const [zoom, setZoom] = useState<Zoom>(NO_ZOOM)
  const drag = useRef(new Animated.Value(0)).current
  const view = { w: width, h: height }
  // The responder is made once: it reads the latest values through this ref.
  const now = useRef({ zoom, view, onClose })
  now.current = { zoom, view, onClose }
  const gesture = useRef({ pinchFrom: 0, last: { x: 0, y: 0 } })

  const responder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (e, g) => {
          if (e.nativeEvent.touches.length >= 2) return true
          if (now.current.zoom.scale > 1) return Math.hypot(g.dx, g.dy) > SLOP
          return g.dy > SLOP && Math.abs(g.dy) > Math.abs(g.dx)
        },
        onPanResponderGrant: () => {
          gesture.current = { pinchFrom: 0, last: { x: 0, y: 0 } }
        },
        onPanResponderMove: (e, g) => {
          const gs = gesture.current
          const n = now.current
          const touches = e.nativeEvent.touches
          if (touches.length >= 2) {
            const [a, b] = [touches[0]!, touches[1]!]
            const distance = Math.hypot(a.locationX - b.locationX, a.locationY - b.locationY)
            const focal = { x: (a.locationX + b.locationX) / 2, y: (a.locationY + b.locationY) / 2 }
            if (gs.pinchFrom > 0) setZoom((z) => pinch(z, focal, distance / gs.pinchFrom, n.view))
            gs.pinchFrom = distance
            return
          }
          gs.pinchFrom = 0
          const dx = g.dx - gs.last.x
          const dy = g.dy - gs.last.y
          gs.last = { x: g.dx, y: g.dy }
          if (n.zoom.scale > 1) setZoom((z) => pinch({ ...z, x: z.x + dx, y: z.y + dy }, { x: n.view.w / 2, y: n.view.h / 2 }, 1, n.view))
          else drag.setValue(Math.max(0, g.dy))
        },
        onPanResponderRelease: (_, g) => {
          const n = now.current
          gesture.current = { pinchFrom: 0, last: { x: 0, y: 0 } }
          if (n.zoom.scale === 1 && (g.dy > DISMISS_PX || (g.vy > 0.6 && g.dy > 0))) {
            n.onClose()
            return
          }
          if (n.zoom.scale === 1) Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start()
        },
        onPanResponderTerminate: () => {
          gesture.current = { pinchFrom: 0, last: { x: 0, y: 0 } }
          Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start()
        }
      }),
    [drag]
  )

  const backdrop = drag.interpolate({ inputRange: [0, DISMISS_PX * 2], outputRange: [1, 0.3], extrapolate: "clamp" })

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.root} accessibilityViewIsModal>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: backdrop }]} />
        <Animated.View style={[styles.stage, { transform: [{ translateY: drag }] }]} {...responder.panHandlers}>
          <View style={{ transform: [{ translateX: zoom.x }, { translateY: zoom.y }, { scale: zoom.scale }] }}>
            <Image source={{ uri }} accessibilityLabel={t("mobile.box.picture", { name })} style={{ width, height }} resizeMode="contain" />
          </View>
        </Animated.View>
        <Pressable accessibilityRole="button" accessibilityLabel={t("common.close")} onPress={onClose} hitSlop={space.s} style={[styles.close, { top: insets.top + space.s }]}>
          <Close size={space.l} color={color.text} />
        </Pressable>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  backdrop: { backgroundColor: color.canvas },
  stage: { flex: 1, justifyContent: "center", overflow: "hidden" },
  close: { position: "absolute", right: space.l, minHeight: size.touch, minWidth: size.touch, alignItems: "center", justifyContent: "center", borderRadius: radius.round, backgroundColor: color.float }
})
