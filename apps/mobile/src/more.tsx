// The box's + (desktop phase 3 §2.3, in the phone's sheet): a photo from the phone, a file, call someone (an @ that
// opens the list), use a skill (its list), then what the chat adds: summarize it, and a new chat in its project. Each
// row is a button with its name and, when useful, what it does.
import type { Memory } from "@zorel/contracts"
import { t } from "@zorel/i18n"
import { Pressable, ScrollView, StyleSheet, View } from "react-native"
import { color, radius, size, space } from "./theme.ts"
import { Sheet, T, styles as ui } from "./ui.tsx"

export type MoreAction = "photo" | "file" | "call" | "skill" | "summarize" | "newChat"

type Row = { readonly id: MoreAction; readonly label: string; readonly hint?: string | undefined }

export function MoreSheet({ open, onClose, onPick, hasSkills, inProject, canAttach }: { open: boolean; onClose: () => void; onPick: (a: MoreAction) => void; hasSkills: boolean; inProject: boolean; canAttach: boolean }) {
  const box: Row[] = [
    ...(canAttach
      ? [
          { id: "photo" as const, label: t("mobile.box.photo"), hint: t("mobile.box.photoHint") },
          { id: "file" as const, label: t("mobile.box.file"), hint: t("mobile.box.fileHint") }
        ]
      : []),
    { id: "call", label: t("mobile.box.call") },
    ...(hasSkills ? [{ id: "skill" as const, label: t("mobile.box.skill") }] : [])
  ]
  const chat: Row[] = [
    { id: "summarize", label: t("mobile.box.summarize"), hint: t("mobile.box.summarizeHint") },
    ...(inProject ? [{ id: "newChat" as const, label: t("mobile.box.newChat"), hint: t("mobile.box.newChatHint") }] : [])
  ]
  const row = (r: Row) => (
    <Pressable
      key={r.id}
      accessibilityRole="button"
      accessibilityLabel={r.hint ? `${r.label}. ${r.hint}` : r.label}
      onPress={() => {
        onClose()
        onPick(r.id)
      }}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: color.surface }]}
    >
      <T kind="lead">{r.label}</T>
      {r.hint ? (
        <T kind="small" tone="muted">
          {r.hint}
        </T>
      ) : null}
    </Pressable>
  )
  return (
    <Sheet open={open} onClose={onClose} title={t("mobile.box.more")} closeLabel={t("mobile.cancel")}>
      <View style={styles.group}>{box.map(row)}</View>
      <T kind="label" strong="semibold" tone="muted">
        {t("mobile.box.inChat")}
      </T>
      <View style={styles.group}>{chat.map(row)}</View>
    </Sheet>
  )
}

// Use a skill: its title and what it's for; picking puts "$handle" in the box (a chip on the desktop).
export function SkillsSheet({ open, onClose, skills, onPick }: { open: boolean; onClose: () => void; skills: ReadonlyArray<Memory>; onPick: (m: Memory) => void }) {
  return (
    <Sheet open={open} onClose={onClose} title={t("mobile.box.skill")} closeLabel={t("mobile.cancel")}>
      <ScrollView style={styles.list}>
        {skills.map((m) => (
          <Pressable
            key={m.id}
            accessibilityRole="button"
            accessibilityLabel={`${m.title}. ${m.text.split("\n")[0] ?? ""}`}
            onPress={() => {
              onClose()
              onPick(m)
            }}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: color.surface }]}
          >
            <T kind="body" strong="semibold">
              {m.title}
            </T>
            <T kind="small" tone="muted" numberOfLines={2} style={ui.grow}>
              {m.text.split("\n")[0] ?? ""}
            </T>
          </Pressable>
        ))}
      </ScrollView>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  group: { borderRadius: radius.card, backgroundColor: color.surface, overflow: "hidden" },
  row: { gap: space.xs / 2, minHeight: size.menuItem, justifyContent: "center", paddingHorizontal: space.l, paddingVertical: space.s },
  list: { maxHeight: 420 }
})
