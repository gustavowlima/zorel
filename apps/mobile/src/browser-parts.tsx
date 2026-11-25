// The browser screen's parts (browser-view.tsx): the tab pills, the address bar, the control bar's tools, the keyboard
// sheet and the tabs sheet.
import type { Agent } from "@zorel/contracts"
import type { BrowserTab } from "@zorel/contracts/browser"
import { t } from "@zorel/i18n"
import * as Clipboard from "expo-clipboard"
import { useEffect, useState } from "react"
import { Alert, Image, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native"
import { KEYS } from "./browser.ts"
import { color, radius, size, space, type } from "./theme.ts"
import { Button } from "./ui-buttons.tsx"
import { Sheet } from "./ui-feedback.tsx"
import { styles as ui } from "./ui-styles.ts"
import { MONO, T } from "./ui-text.tsx"
import { LockGlyph } from "./work-glyphs.tsx"

const CHIP_H = space.xxl + 6 // a tab pill (frame 09)
const CHIP_MAX = size.menuWidth - size.toolbar // a long title is cut

// The browser's tabs over its card (frame 09): pills, the one on screen on the selection fill; a tap shows it (and, in
// control, switches to it).
export function TabChips({ tabs, onOpen }: { tabs: ReadonlyArray<BrowserTab>; onOpen: (tab: BrowserTab) => void }) {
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
export function AddressBar({ tab, control, onNav, onBack, onForward, onReload }: { tab: BrowserTab | undefined; control: boolean; onNav: (url: string) => void; onBack: () => void; onForward: () => void; onReload: () => void }) {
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

export function Tool({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.tool, { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 }]}>
      <T kind="small" tone="secondary" numberOfLines={1}>
        {label}
      </T>
    </Pressable>
  )
}

// Typing on the page: the text is written here and goes at once (dictation works), with the special keys and Paste.
export function KeyboardSheet({ open, onClose, onText, onKey }: { open: boolean; onClose: () => void; onText: (text: string) => void; onKey: (key: string) => void }) {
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
export function TabsSheet(p: {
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
  chipBar: { flexGrow: 0 },
  chips: { gap: 6, paddingHorizontal: space.m, paddingTop: space.xs, paddingBottom: space.s + 2 },
  chip: { height: CHIP_H, maxWidth: CHIP_MAX, paddingHorizontal: space.m, justifyContent: "center", borderRadius: radius.round, backgroundColor: color.fillFaint, borderWidth: 1, borderColor: color.border },
  address: { flexDirection: "row", alignItems: "center", gap: space.s, minHeight: size.backTop - space.s - 2, paddingHorizontal: space.m + 2, borderBottomWidth: 1, borderBottomColor: color.border },
  addressControl: { paddingHorizontal: space.xs },
  addressField: { flex: 1, minHeight: size.pill, borderRadius: radius.round, paddingHorizontal: space.m, backgroundColor: color.fillFaint, color: color.text, ...type.small },
  addressRead: { flexDirection: "row", alignItems: "center", gap: space.s },
  mono: { fontFamily: MONO },
  round: { width: size.pill, height: size.pill, borderRadius: size.pill / 2, alignItems: "center", justifyContent: "center" },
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
