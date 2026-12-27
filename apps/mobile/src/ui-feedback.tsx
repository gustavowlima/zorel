// What a screen says back: a notice, a sheet, skeleton rows and an empty state.
import type { ReactNode } from "react"
import { type EmptyScene, SCENE_BOX, sceneMarkup } from "@zorel/ui/empty-scenes"
import { drawn } from "@zorel/ui/native-tokens"
import { ActivityIndicator, Modal, Pressable, StyleSheet, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { SvgXml } from "react-native-svg"
import { color, margin, space } from "./theme"
import { T } from "./ui-text"
import { styles } from "./ui-styles"

// A notice at the top of a screen: offline, reconnecting, a refused code. Read out as it appears. Opaque (n6), so
// "Reduce transparency" needs nothing more.
export function Notice({ text, tone = "warning", action }: { text: string; tone?: "warning" | "danger" | "info"; action?: { label: string; onPress: () => void } | undefined }) {
  const ink = NOTICE[tone]
  return (
    <View accessibilityLiveRegion="polite" accessibilityRole="alert" style={[styles.notice, { borderColor: ink }]}>
      <View style={[styles.noticeDot, { backgroundColor: ink }]} />
      <T kind="body" tone="secondary" style={styles.grow}>
        {text}
      </T>
      {action && (
        <Pressable accessibilityRole="button" accessibilityLabel={action.label} onPress={action.onPress} hitSlop={space.m} style={styles.noticeAction}>
          <T kind="body" strong="semibold" tone="accentText">
            {action.label}
          </T>
        </Pressable>
      )}
    </View>
  )
}

const NOTICE = { danger: color.danger, warning: color.warning, info: color.accentText } as const

// A sheet from the bottom: the screen behind dims, a tap outside or the Android Back closes it, focus stays inside.
// `leading` is an optional text action at the header's left (the "Cancelar" of a form sheet); the title then centers.
export function Sheet({ open, onClose, title, closeLabel, leading, children }: { open: boolean; onClose: () => void; title: string; closeLabel: string; leading?: { label: string; onPress: () => void }; children: ReactNode }) {
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.sheetBack}>
        <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={onClose} style={StyleSheet.absoluteFill} />
        <View accessibilityViewIsModal style={[styles.sheet, { paddingBottom: insets.bottom + space.l }]}>
          <View style={styles.grabber} />
          <View style={leading && styles.sheetHead}>
            {leading && (
              <Pressable accessibilityRole="button" accessibilityLabel={leading.label} hitSlop={space.m} onPress={leading.onPress} style={styles.sheetLead}>
                <T kind="body" tone="accentText">
                  {leading.label}
                </T>
              </Pressable>
            )}
            <T kind="title" strong="semibold" accessibilityRole="header">
              {title}
            </T>
          </View>
          {children}
        </View>
      </View>
    </Modal>
  )
}

// Loading rows: still blocks where the rows will be (no pulse, so reduced motion needs nothing more).
export function SkeletonRows({ count, label }: { count: number; label: string }) {
  return (
    <View accessible accessibilityLabel={label} accessibilityRole="progressbar" style={{ gap: space.xl, paddingHorizontal: margin.list, paddingTop: space.l }}>
      {Array.from({ length: count }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: placeholders with no identity
        <View key={i} style={styles.skeletonRow}>
          <View style={styles.skeletonFace} />
          <View style={[styles.grow, { gap: space.s }]}>
            <View style={[styles.skeletonLine, { width: "55%" }]} />
            <View style={[styles.skeletonLine, { width: "85%" }]} />
          </View>
        </View>
      ))}
    </View>
  )
}

// Loading content (an artifact): one centred ring, no skeleton rows. Fills its parent; the ring is the platform's own.
export function CenterSpinner({ label }: { label: string }) {
  return (
    <View accessible accessibilityLabel={label} accessibilityRole="progressbar" style={{ flex: 1, alignItems: "center", justifyContent: "center", minHeight: 160 }}>
      <ActivityIndicator color={color.accentText} />
    </View>
  )
}

// The desktop's own drawing (packages/ui empty-scenes), with its colour names replaced: SvgXml reads no CSS variables.
const sceneXml = (scene: EmptyScene): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${SCENE_BOX.x} ${SCENE_BOX.y} ${SCENE_BOX.w} ${SCENE_BOX.h}">${sceneMarkup(scene).replace(/var\((--[\w-]+)\)/g, (_, name: string) => (drawn as Record<string, string>)[name] ?? "none")}</svg>`
const SCENE_SCALE = 0.6

export function Empty({ scene, title, body, children }: { scene: EmptyScene; title: string; body?: string | undefined; children?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <SvgXml xml={sceneXml(scene)} width={SCENE_BOX.w * SCENE_SCALE} height={SCENE_BOX.h * SCENE_SCALE} />
      </View>
      <T kind="body" strong="semibold" accessibilityRole="header" style={styles.center}>
        {title}
      </T>
      {body ? (
        <T kind="small" tone="muted" style={styles.center}>
          {body}
        </T>
      ) : null}
      {children}
    </View>
  )
}
