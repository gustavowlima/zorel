// Getting around (design spec §4): no tab bar. A place's top has its large title on the left and, on the right, the
// menu button (logo, an amber dot when someone waits on you, a chevron) that opens a floating menu anchored right. An
// open screen's top has only a back icon, named "Back to {place}"; the iOS edge swipe and Android's Back do the same
// (the native stack). The menu lists only places this version has (§11.1: Home · Pending · Recent · Browser, M4; Memory), and
// the button counts what waits on the person in Pending: requests, questions and memories.
import { t } from "@zorel/i18n"
import { router } from "expo-router"
import { forwardRef, type ReactNode, useState } from "react"
import { Modal, Pressable, StyleSheet, Switch, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { confirmDisconnect } from "./disconnect.ts"
import { Chevron, Dot, MenuLines, PanelLeft } from "./icons.tsx"
import { useLink } from "./link.tsx"
import { T, styles as ui, type ViewRef } from "./ui.tsx"
import { usePending } from "./pending.tsx"
import { useDevTools } from "./prefs.ts"
import { color, margin, radius, size, space } from "./theme.ts"

export type Place = "home" | "pending" | "agents" | "routines" | "recent" | "browser" | "memory" | "settings"
type Href = "/" | "/pending" | "/agents" | "/routines" | "/recent" | "/browser" | "/memory" | "/settings"
const PLACES: ReadonlyArray<{ id: Place; href: Href; label: () => string }> = [
  { id: "home", href: "/", label: () => t("mobile.menu.home") },
  { id: "pending", href: "/pending", label: () => t("mobile.menu.pending") },
  { id: "agents", href: "/agents", label: () => t("mobile.menu.agents") },
  { id: "routines", href: "/routines", label: () => t("mobile.menu.routines") },
  { id: "recent", href: "/recent", label: () => t("mobile.menu.recent") },
  { id: "browser", href: "/browser", label: () => t("mobile.menu.browser") },
  { id: "memory", href: "/memory", label: () => t("mobile.menu.memory") },
  { id: "settings", href: "/settings", label: () => t("mobile.menu.settings") }
]

// A place's top: the large title on the left, the screen's actions and the menu button on the right.
export function PlaceTop({ title, place, count, actions, menuRef }: { title: string; place: Place; count?: number | undefined; actions?: ReactNode; menuRef?: React.Ref<ViewRef> }) {
  const insets = useSafeAreaInsets()
  const [open, setOpen] = useState(false)
  return (
    <View style={[styles.top, { paddingTop: insets.top }]}>
      <T kind="display" strong="semibold" accessibilityRole="header" numberOfLines={1} style={ui.grow}>
        {title}
      </T>
      {actions}
      <MenuButton ref={menuRef} onPress={() => setOpen(true)} />
      <Menu open={open} onClose={() => setOpen(false)} place={place} count={count} top={insets.top + size.top} />
    </View>
  )
}

// Two controls, as on the desktop: the menu (lines) and the sidebar (PanelLeft). Both open the same floating menu.
const MenuButton = forwardRef<ViewRef, { onPress: () => void }>(function MenuButton({ onPress }, ref) {
  const waiting = usePending().count
  const label = waiting ? t("mobile.menu.button", { count: waiting }) : t("mobile.menu.buttonNone")
  return (
    <View style={styles.menuGroup}>
      <Pressable
        ref={ref}
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        hitSlop={(size.touch - size.pill) / 2}
        style={({ pressed }) => [styles.iconButton, { opacity: pressed ? 0.8 : 1 }]}
      >
        <MenuLines size={18} color={color.text} />
        {waiting > 0 && (
          <View style={styles.menuDot}>
            <Dot size={9} color={color.warning} />
          </View>
        )}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        hitSlop={(size.touch - size.pill) / 2}
        style={({ pressed }) => [styles.iconButton, { opacity: pressed ? 0.8 : 1 }]}
      >
        <PanelLeft size={18} color={color.text} />
      </Pressable>
    </View>
  )
})

// The floating menu: 300 wide, anchored right 8 below the button, over a dimmed screen. A tap outside or Back closes it.
function Menu({ open, onClose, place, count, top }: { open: boolean; onClose: () => void; place: Place; count?: number | undefined; top: number }) {
  const { team, state, forget } = useLink()
  const pending = usePending().count
  const [devTools, setDevTools] = useDevTools()
  const go = (href: Href) => {
    onClose()
    router.navigate(href)
  }
  const disconnect = () => confirmDisconnect(team, forget, onClose)
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable accessibilityRole="button" accessibilityLabel={t("mobile.menu.close")} onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: color.scrim }]} />
      <View accessibilityViewIsModal style={[styles.menu, { top: top + space.s }]}>
        {PLACES.map((p) => {
          const here = p.id === place
          return (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              accessibilityLabel={p.label()}
              accessibilityState={{ selected: here }}
              onPress={() => (here ? onClose() : go(p.href))}
              style={({ pressed }) => [styles.item, here && { backgroundColor: color.accentSoft }, { opacity: pressed ? 0.8 : 1 }]}
            >
              <T kind="lead" strong={here ? "semibold" : "regular"} style={ui.grow}>
                {p.label()}
              </T>
              {p.id === "recent" && count !== undefined && (
                <T kind="small" tone="muted">
                  {count}
                </T>
              )}
              {p.id === "pending" && pending > 0 && (
                <View style={styles.badge}>
                  <T kind="label" strong="bold" style={styles.badgeText}>
                    {pending}
                  </T>
                </View>
              )}
            </Pressable>
          )
        })}
        <View style={styles.rule} />
        <View accessible accessibilityLabel={`${team}, ${state === "live" ? t("mobile.menu.connected") : t("mobile.menu.reconnecting")}`} style={styles.item}>
          <T kind="lead" strong="semibold" numberOfLines={1} style={ui.grow}>
            {team}
          </T>
          <Dot size={8} color={state === "live" ? color.success : color.warning} />
          <T kind="small" tone="muted">
            {state === "live" ? t("mobile.menu.connected") : t("mobile.menu.reconnecting")}
          </T>
        </View>
        {/* This phone's dev tools (the terminal), here until Ajustes comes in M6. */}
        <View style={styles.item}>
          <View style={ui.grow}>
            <T kind="body">{t("mobile.menu.devTools")}</T>
            <T kind="small" tone="muted">
              {t("mobile.menu.devToolsHint")}
            </T>
          </View>
          <Switch accessibilityLabel={t("mobile.menu.devTools")} value={devTools} onValueChange={setDevTools} trackColor={{ true: color.accent, false: color.borderStrong }} />
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t("mobile.menu.disconnect")} onPress={disconnect} style={({ pressed }) => [styles.item, { opacity: pressed ? 0.8 : 1 }]}>
          <T kind="body" tone="danger">
            {t("mobile.menu.disconnect")}
          </T>
        </Pressable>
      </View>
    </Modal>
  )
}

// An open screen's back: a round of 40 with the arrow only; the screen reader says where it goes.
export function BackButton({ place, onPress }: { place: string; onPress?: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("mobile.chat.back", { place })}
      onPress={onPress ?? (() => (router.canGoBack() ? router.back() : router.replace("/")))}
      hitSlop={(size.touch - size.pill) / 2}
      style={({ pressed }) => [styles.back, { opacity: pressed ? 0.8 : 1 }]}
    >
      <Chevron direction="left" size={16} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", gap: space.s, minHeight: size.top, paddingHorizontal: margin.list },
  menuGroup: { flexDirection: "row", alignItems: "center", gap: space.s },
  iconButton: { width: size.pill, height: size.pill, borderRadius: size.pill / 2, alignItems: "center", justifyContent: "center", backgroundColor: color.surface, borderWidth: 1, borderColor: color.borderStrong },
  menuDot: { position: "absolute", right: -3, top: -3 },
  menu: { position: "absolute", right: margin.list, width: size.menuWidth, padding: space.s, borderRadius: radius.menu, backgroundColor: color.float, borderWidth: 1, borderColor: color.borderStrong },
  item: { flexDirection: "row", alignItems: "center", gap: space.s, minHeight: size.menuItem, paddingHorizontal: space.m, borderRadius: radius.button },
  badge: { minWidth: space.xl, paddingHorizontal: space.s - 2, borderRadius: radius.round, backgroundColor: color.warning, alignItems: "center" },
  badgeText: { color: color.frame },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: color.borderStrong, marginVertical: space.xs },
  back: { width: size.pill, height: size.pill, borderRadius: size.pill / 2, alignItems: "center", justifyContent: "center", backgroundColor: color.surface, borderWidth: 1, borderColor: color.borderStrong }
})
