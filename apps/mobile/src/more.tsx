// The box's + (desktop phase 3 §2.3, in the phone's sheet): a photo from the phone, a file, call someone (an @ that
// opens the list), use a skill (its list), then what the chat adds: summarize it, and a new chat in its project. Each
// row is a button with its name and, when useful, what it does.
import type { Memory } from "@zorel/contracts"
import { t } from "@zorel/i18n"
import { ScrollView, StyleSheet } from "react-native"
import { margin } from "./theme.ts"
import { Sheet } from "./ui-feedback.tsx"
import { Card, Row as ListRow, Section } from "./ui-lists.tsx"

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
    <ListRow
      key={r.id}
      title={r.label}
      sub={r.hint}
      onPress={() => {
        onClose()
        onPick(r.id)
      }}
    />
  )
  return (
    <Sheet open={open} onClose={onClose} title={t("mobile.box.more")} closeLabel={t("mobile.cancel")}>
      <Card divided inset={margin.card}>
        {box.map(row)}
      </Card>
      <Section title={t("mobile.box.inChat")} />
      <Card divided inset={margin.card}>
        {chat.map(row)}
      </Card>
    </Sheet>
  )
}

// Use a skill: its title and what it's for; picking puts "$handle" in the box (a chip on the desktop).
export function SkillsSheet({ open, onClose, skills, onPick }: { open: boolean; onClose: () => void; skills: ReadonlyArray<Memory>; onPick: (m: Memory) => void }) {
  return (
    <Sheet open={open} onClose={onClose} title={t("mobile.box.skill")} closeLabel={t("mobile.cancel")}>
      <ScrollView style={styles.list}>
        <Card divided inset={margin.card}>
          {skills.map((m) => (
            <ListRow
              key={m.id}
              title={m.title}
              sub={m.text.split("\n")[0] ?? ""}
              lines={2}
              onPress={() => {
                onClose()
                onPick(m)
              }}
            />
          ))}
        </Card>
      </ScrollView>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  list: { maxHeight: 420 }
})
