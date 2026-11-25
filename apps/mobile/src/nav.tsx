// Getting around (frames 02, 03; MPlaceHeader, MBackHeader): no tab bar. A place's top has its large title on the left
// and, on the right, the menu button (logo, an amber count when someone waits on you, a chevron) that opens a floating
// menu anchored right. An open screen's top has a back icon named "Back to {place}", the title and a muted line, and
// its actions; the iOS edge swipe and Android's Back do the same (the native stack). The OS draws the status bar and
// the home indicator.
import { t } from "@zorel/i18n"
import { router } from "expo-router"
import { type ComponentType, forwardRef, type ReactNode, useEffect, useRef, useState } from "react"
import { Alert, Animated, Modal, Pressable, StyleSheet, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { AgentGlyph, BubbleGlyph, Chevron, ClockGlyph, CompassGlyph, GearGlyph, HomeGlyph, InboxGlyph, MemoryGlyph } from "./icons.tsx"
import { useLink } from "./link.tsx"
import { Logo } from "./logo.tsx"
import { useReducedMotion } from "./motion.ts"
import { usePending } from "./pending.tsx"
import { color, logoSize, margin, radius, size, space } from "./theme.ts"
import { styles as ui } from "./ui-styles.ts"
import { T, type ViewRef } from "./ui-text.tsx"

export type Place = "home" | "pending" | "recent" | "browser" | "agents" | "routines" | "memory" | "settings"
type Href = "/" | "/pending" | "/recent" | "/browser" | "/agents" | "/routines" | "/memory" | "/settings"
type Item = { id: Place; href: Href; label: () => string; Glyph: ComponentType<{ size?: number; color?: string }> }
// The menu's two groups (frame 03), split by a hairline.
const GROUPS: ReadonlyArray<ReadonlyArray<Item>> = [
  [
    { id: "home", href: "/", label: () => t("mobile.menu.home"), Glyph: HomeGlyph },
    { id: "pending", href: "/pending", label: () => t("mobile.menu.pending"), Glyph: InboxGlyph },
    { id: "recent", href: "/recent", label: () => t("mobile.menu.recent"), Glyph: BubbleGlyph },
    { id: "browser", href: "/browser", label: () => t("mobile.menu.browser"), Glyph: CompassGlyph }
  ],
  [
    { id: "agents", href: "/agents", label: () => t("mobile.menu.agents"), Glyph: AgentGlyph },
    { id: "routines", href: "/routines", label: () => t("mobile.menu.routines"), Glyph: ClockGlyph },
    { id: "memory", href: "/memory", label: () => t("mobile.menu.memory"), Glyph: MemoryGlyph },
    { id: "settings", href: "/settings", label: () => t("mobile.menu.settings"), Glyph: GearGlyph }
  ]
]
const GLYPH = 18

// A place's top: the large title on the left, the screen's actions and the menu button on the right.
export function PlaceTop({ title, place, count, actions, menuRef }: { title: string; place: Place; count?: number | undefined; actions?: ReactNode; menuRef?: React.Ref<ViewRef> }) {
  const insets = useSafeAreaInsets()
  const [open, setOpen] = useState(false)
  return (
    <View style={[styles.top, { paddingTop: insets.top + space.s }]}>
      <T kind="display" strong="bold" accessibilityRole="header" numberOfLines={1} style={ui.grow}>
        {title}
      </T>
      {actions}
      <MenuButton ref={menuRef} onPress={() => setOpen(true)} />
      <Menu open={open} onClose={() => setOpen(false)} place={place} count={count} top={insets.top + size.top} />
    </View>
  )
}

// The amber count of what waits on the person (the menu button's and the Pending item's).
function Count({ n }: { n: number }) {
  return (
    <View style={styles.count}>
      <T kind="label" strong="bold" style={styles.countText}>
        {n}
      </T>
    </View>
  )
}

const MenuButton = forwardRef<ViewRef, { onPress: () => void }>(function MenuButton({ onPress }, ref) {
  const waiting = usePending().count
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={waiting ? t("mobile.menu.button", { count: waiting }) : t("mobile.menu.buttonNone")}
      onPress={onPress}
      hitSlop={(size.touch - size.pill) / 2}
      style={({ pressed }) => [styles.menuButton, { opacity: pressed ? 0.8 : 1 }]}
    >
      <Logo size={logoSize.menu} />
      {waiting > 0 && <Count n={waiting} />}
      <Chevron direction="down" size={12} color={color.muted} />
    </Pressable>
  )
})

// The floating menu (frame 03): 262 wide, anchored right under the button, over a dimmed screen; it springs open from
// its top right corner. A tap outside or Back closes it.
function Menu({ open, onClose, place, count, top }: { open: boolean; onClose: () => void; place: Place; count?: number | undefined; top: number }) {
  const { team, state } = useLink()
  const pending = usePending().count
  const reduced = useReducedMotion()
  const shown = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!open) return shown.setValue(0)
    if (reduced) return shown.setValue(1)
    Animated.spring(shown, { toValue: 1, speed: 18, bounciness: 6, useNativeDriver: true }).start()
  }, [open, reduced, shown])
  const go = (href: Href) => {
    onClose()
    router.navigate(href)
  }
  const live = state === "live"
  const status = live ? t("mobile.menu.connectedTo", { team }) : t("mobile.menu.reconnectingTo", { team })
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable accessibilityRole="button" accessibilityLabel={t("mobile.menu.close")} onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: color.scrim }]} />
      <Animated.View
        accessibilityViewIsModal
        accessibilityRole="menu"
        style={[styles.menu, { top: top + space.s, opacity: shown, transformOrigin: "top right", transform: [{ scale: shown.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }] }]}
      >
        {GROUPS.map((group, g) => (
          <View key={group[0]!.id}>
            {g > 0 && <View style={styles.rule} />}
            {group.map(({ id, href, label, Glyph }) => {
              const here = id === place
              return (
                <Pressable
                  key={id}
                  accessibilityRole="menuitem"
                  accessibilityLabel={id === "pending" && pending > 0 ? `${label()}, ${pending}` : label()}
                  accessibilityState={{ selected: here }}
                  onPress={() => (here ? onClose() : go(href))}
                  style={({ pressed }) => [styles.item, here && ui.selected, pressed && !here && { backgroundColor: color.fillFaint }]}
                >
                  <Glyph size={GLYPH} color={color.secondary} />
                  <T kind="item" style={ui.grow}>
                    {label()}
                  </T>
                  {id === "recent" && count !== undefined && (
                    <T kind="small" tone="muted">
                      {count}
                    </T>
                  )}
                  {id === "pending" && pending > 0 && <Count n={pending} />}
                </Pressable>
              )
            })}
          </View>
        ))}
        <View style={styles.rule} />
        <View accessible accessibilityLabel={status} style={styles.foot}>
          <View style={[styles.footDot, { backgroundColor: live ? color.success : color.warning, borderColor: live ? color.successSoft : color.warningSoft }]} />
          <T kind="small" tone="muted" numberOfLines={1} style={ui.grow}>
            {status}
          </T>
        </View>
      </Animated.View>
    </Modal>
  )
}

// Disconnecting this phone, asked first (Ajustes holds the button; the menu no longer does).
export function useDisconnect(): () => void {
  const { team, forget } = useLink()
  return () =>
    Alert.alert(t("mobile.menu.disconnectTitle"), t("mobile.menu.disconnectBody", { team }), [
      { text: t("mobile.cancel"), style: "cancel" },
      { text: t("mobile.menu.disconnectConfirm"), style: "destructive", onPress: () => void forget().then(() => router.replace("/pair")) }
    ])
}

const goBack = () => (router.canGoBack() ? router.back() : router.replace("/"))

// An open screen's back: the chevron alone in a 44 target; the screen reader says where it goes.
export function BackButton({ place, onPress }: { place: string; onPress?: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("mobile.chat.back", { place })}
      onPress={onPress ?? goBack}
      style={({ pressed }) => [styles.back, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Chevron direction="left" size={20} />
    </Pressable>
  )
}

// An open screen's top (MBackHeader): back, the title over a muted line, and the actions slot on the right.
export function BackTop({ place, title, sub, actions, onBack }: { place: string; title?: string | undefined; sub?: string | undefined; actions?: ReactNode; onBack?: () => void }) {
  const insets = useSafeAreaInsets()
  return (
    <View style={[styles.backTop, { paddingTop: insets.top }]}>
      <BackButton place={place} {...(onBack ? { onPress: onBack } : {})} />
      <View style={ui.grow}>
        {title ? (
          <T kind="title" strong="semibold" accessibilityRole="header" numberOfLines={1}>
            {title}
          </T>
        ) : null}
        {sub ? (
          <T kind="small" tone="muted" numberOfLines={1}>
            {sub}
          </T>
        ) : null}
      </View>
      {actions}
    </View>
  )
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", gap: space.s, minHeight: size.top, paddingLeft: margin.title, paddingRight: margin.list, paddingBottom: space.s + 2 },
  menuButton: { flexDirection: "row", alignItems: "center", gap: 6, height: size.pill, paddingLeft: space.m, paddingRight: space.s + 2, borderRadius: radius.round, backgroundColor: color.fillFaint, borderWidth: 1, borderColor: color.border },
  count: { minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: radius.round, backgroundColor: color.warning, alignItems: "center", justifyContent: "center" },
  countText: { color: color.onAgent, lineHeight: 18 },
  menu: { position: "absolute", right: space.m, width: size.menuWidth, padding: 6, borderRadius: radius.menu, backgroundColor: color.float, borderWidth: 1, borderColor: color.borderStrong },
  item: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: size.menuItem, paddingHorizontal: space.m, borderRadius: radius.menuItem, borderWidth: 1, borderColor: "transparent" },
  rule: { height: 1, backgroundColor: color.border, marginVertical: 6, marginHorizontal: space.m },
  foot: { flexDirection: "row", alignItems: "center", gap: space.s + 2, paddingTop: space.s + 2, paddingBottom: space.s, paddingHorizontal: space.m },
  footDot: { width: 14, height: 14, borderRadius: 7, borderWidth: 3 },
  back: { width: size.touch, height: size.touch, alignItems: "center", justifyContent: "center" },
  backTop: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: size.backTop, paddingLeft: 6, paddingRight: space.m }
})
