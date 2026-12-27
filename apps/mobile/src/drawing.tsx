// A code block that is a drawing (an SVG, a Mermaid diagram), as on the desktop: the drawing first, its code one tap away, with Copy
// and a large view. What can't be drawn shows its code and says so.
import type { DrawingKind } from "@zorel/ui/drawing/svg"
import { t } from "@zorel/i18n"
import { Copy as CopyIcon, Maximize } from "@zorel/icons/native"
import * as Clipboard from "expo-clipboard"
import { type ReactNode, useState } from "react"
import { Modal, StyleSheet, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { drawn } from "@zorel/ui/native-tokens"
import { Check, Close } from "./icons"
import { color, radius, size, space } from "./theme"
import { IconButton } from "./ui-buttons"
import { Segments } from "./ui-controls"
import { CenterSpinner } from "./ui-feedback"
import { styles as ui } from "./ui-styles"
import { T } from "./ui-text"
import WebContent from "./web-content"

// An SVG is drawn for paper; Mermaid takes the app's own colours.
const LOOK = { svg: { name: "SVG", paper: drawn["--color-bg-logo-tile"] }, mermaid: { name: "Mermaid", paper: color.surface } } as const

export function DrawingBlock({ kind, text, code }: { kind: DrawingKind; text: string; code: ReactNode }) {
  const insets = useSafeAreaInsets()
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading")
  const [view, setView] = useState<"preview" | "code">("preview")
  const [large, setLarge] = useState(false)
  const [copied, setCopied] = useState(false)
  const { name, paper } = LOOK[kind]
  if (state === "failed")
    return (
      <View style={styles.failed}>
        <T kind="small" tone="muted">
          {t("mobile.md.cantDraw")}
        </T>
        {code}
      </View>
    )
  const content = (big: boolean) => <WebContent kind={kind} text={text} name={name} large={big} onReady={async () => setState("ready")} onFailed={async () => setState("failed")} dom={big ? { style: ui.grow } : { matchContents: true, scrollEnabled: false }} />
  return (
    <View style={styles.block}>
      <View style={styles.top}>
        <T kind="small" tone="muted" style={ui.grow}>
          {name}
        </T>
        <View style={styles.views}>
          <Segments items={[{ id: "preview", label: t("mobile.md.preview") }, { id: "code", label: t("pages.tool.code") }]} value={view} onChange={setView} />
        </View>
        <IconButton label={t(copied ? "common.copied" : "common.copy")} onPress={() => void Clipboard.setStringAsync(text).then(() => setCopied(true), () => {})}>
          {copied ? <Check size={16} /> : <CopyIcon size={16} color={color.muted} />}
        </IconButton>
        <IconButton label={t("mobile.md.expand")} disabled={state !== "ready"} onPress={() => setLarge(true)}>
          <Maximize size={16} color={color.muted} />
        </IconButton>
      </View>
      {view === "code" ? (
        code
      ) : (
        <View style={{ backgroundColor: paper }}>
          {state === "loading" && <CenterSpinner label={t("common.loading")} />}
          {content(false)}
        </View>
      )}
      <Modal visible={large} animationType="fade" onRequestClose={() => setLarge(false)}>
        <View style={[styles.large, { backgroundColor: paper }]}>
          <View style={[styles.close, { paddingTop: insets.top }]}>
            <IconButton label={t("common.close")} onPress={() => setLarge(false)}>
              <Close size={18} />
            </IconButton>
          </View>
          {large && content(true)}
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  failed: { gap: space.s },
  block: { borderRadius: radius.card, borderWidth: 1, borderColor: color.border, backgroundColor: color.code, overflow: "hidden" },
  top: { flexDirection: "row", alignItems: "center", minHeight: size.touch, paddingLeft: space.m, paddingRight: space.xs, borderBottomWidth: 1, borderBottomColor: color.border },
  views: { width: 148 },
  large: { flex: 1 },
  close: { alignItems: "flex-end", paddingRight: space.s, backgroundColor: color.canvas }
})
