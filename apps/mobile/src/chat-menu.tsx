// The conversation's ••• (frame 06; design spec M4–M6 §1.2 and §1.3): See the browser, then Work (its changes, files
// and Git) when the project has a folder, and the terminal with the dev tools on. Only what this version has; never an
// item "coming soon".
import { t } from "@zorel/i18n"
import { router } from "expo-router"
import { Chevron, Dots } from "./icons.tsx"
import { useDevTools } from "./prefs.ts"
import { color, margin } from "./theme.ts"
import { IconButton } from "./ui-buttons.tsx"
import { Sheet } from "./ui-feedback.tsx"
import { Card, Row } from "./ui-lists.tsx"

export function ChatMoreButton({ onPress }: { onPress: () => void }) {
  return (
    <IconButton label={t("mobile.chat.more")} onPress={onPress}>
      <Dots size={18} color={color.secondary} />
    </IconButton>
  )
}

type Item = { readonly id: string; readonly label: string; readonly hint?: string | undefined; readonly go: () => void }

export function ChatMenu({ open, onClose, chatId, hasFolder }: { open: boolean; onClose: () => void; chatId: string; hasFolder: boolean }) {
  const [devTools] = useDevTools()
  const items: Item[] = [
    { id: "browser", label: t("mobile.chat.seeBrowser"), go: () => router.push({ pathname: "/browser/[chat]", params: { chat: chatId } }) },
    // Work (changes, files and Git), only for a conversation whose project has a folder.
    ...(hasFolder ? [{ id: "work", label: t("mobile.work.title"), hint: t("mobile.chat.workHint"), go: () => router.push({ pathname: "/work/[chat]", params: { chat: chatId } }) }] : []),
    // The terminal, only with the dev tools on (as on the desktop).
    ...(hasFolder && devTools ? [{ id: "terminal", label: t("mobile.terminal.title"), hint: t("mobile.chat.terminalHint"), go: () => router.push({ pathname: "/terminal/[chat]", params: { chat: chatId } }) }] : [])
  ]
  return (
    <Sheet open={open} onClose={onClose} title={t("mobile.chat.more")} closeLabel={t("mobile.cancel")}>
      <Card divided inset={margin.card}>
        {items.map((r) => (
          <Row
            key={r.id}
            title={r.label}
            sub={r.hint}
            onPress={() => {
              onClose()
              r.go()
            }}
            trailing={<Chevron direction="right" size={14} color={color.dim} />}
          />
        ))}
      </Card>
    </Sheet>
  )
}
