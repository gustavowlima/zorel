// What happens between messages (design spec §11.3), from the chat's notes: a handoff or a model switch as one line
// aligned with the messages' text (faces 20 of who passes and who takes, or the switch mark), a reason under it in
// quotes up to two lines with "See more"; what an agent kept as a card with Undo, no lock (it only forgets a fact).
// Notes live for the session: reopening a chat shows them no more (the same on the desktop).
import type { Agent } from "@zorel/contracts"
import { t } from "@zorel/i18n"
import { useState } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import { Face, toneOf } from "./face.tsx"
import { useLink } from "./link.tsx"
import { usePending } from "./pending.tsx"
import { color, face, radius, space } from "./theme.ts"
import { Button } from "./ui-buttons.tsx"
import { styles as ui } from "./ui-styles.ts"
import { T } from "./ui-text.tsx"
import { memoryAgent, type NoteLine } from "./view.ts"

const REASON_LINES = 2
const MEMORY_LINES = 3

function SmallFace({ id, agents }: { id: string; agents: ReadonlyArray<Agent> }) {
  const agent = agents.find((a) => a.id === id)
  return <Face name={agent?.name ?? ""} tone={agent ? toneOf(agent, agents) : 0} size={face.s} />
}

export function NoteLineView({ line }: { line: NoteLine }) {
  const { agents } = useLink()
  const [open, setOpen] = useState(false)
  const label = line.reason ? t("mobile.chat.reasonOf", { text: line.text, reason: line.reason }) : line.text
  return (
    <View style={styles.line} accessible accessibilityLabel={label}>
      <View style={styles.lineHead}>
        {line.switch ? (
          <T kind="small" tone="muted">
            {"⇄"}
          </T>
        ) : (
          <View style={styles.faces}>
            {line.from && <SmallFace id={line.from} agents={agents} />}
            {line.from && line.to.length > 0 && (
              <T kind="small" tone="muted">
                {"→"}
              </T>
            )}
            {line.to.map((id) => (
              <SmallFace key={id} id={id} agents={agents} />
            ))}
          </View>
        )}
        <T kind="small" tone="muted" style={ui.grow}>
          {line.text}
        </T>
      </View>
      {line.reason ? (
        <Pressable accessible={false} onPress={() => setOpen(!open)} style={styles.reason}>
          <T kind="small" tone="muted" numberOfLines={open ? undefined : REASON_LINES}>
            {t("mobile.chat.quote", { reason: line.reason })}
          </T>
          {!open && line.reason.length > 120 && (
            <T kind="small" strong="semibold" tone="accentText">
              {t("mobile.chat.seeMore")}
            </T>
          )}
        </Pressable>
      ) : null}
    </View>
  )
}

// "{agent} kept:" with the fact and Undo; "Undone" after. A phone the server won't let change memories says so.
export function KeptCard({ memory, fallbackAgent }: { memory: { id: string; scope: string; text: string }; fallbackAgent: string | undefined }) {
  const { agents, report } = useLink()
  const { settleMemory } = usePending()
  const [state, setState] = useState<"idle" | "busy" | "undone" | "refused" | "offline">("idle")
  const [open, setOpen] = useState(false)
  const agent = agents.find((a) => a.id === (memoryAgent(memory.scope) ?? fallbackAgent))
  const undo = () => {
    setState("busy")
    settleMemory(memory, "forgotten").then(
      (r) => setState(r === "done" ? "undone" : "refused"),
      (e: unknown) => {
        report(e)
        setState("offline")
      }
    )
  }
  return (
    <View style={styles.kept}>
      <T kind="small" tone="muted">
        {t("memory.chipKept", { name: agent?.name ?? t("common.assistant") })}
      </T>
      <Pressable accessible={false} onPress={() => setOpen(!open)}>
        <T kind="body" numberOfLines={open ? undefined : MEMORY_LINES} style={state === "undone" && styles.gone}>
          {memory.text}
        </T>
      </Pressable>
      {state === "undone" ? (
        <T kind="small" tone="muted" accessibilityLiveRegion="polite">
          {t("mobile.chat.undone")}
        </T>
      ) : state === "refused" ? (
        <T kind="small" tone="muted">
          {t("mobile.pending.onComputer")}
        </T>
      ) : (
        <View style={styles.undo}>
          <Button compact variant="link" label={t("mobile.chat.undo")} busy={state === "busy"} onPress={undo} />
          {state === "offline" && (
            <T kind="small" tone="danger">
              {t("mobile.pending.offlineShort")}
            </T>
          )}
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  line: { gap: space.xs, paddingLeft: face.m + space.s + space.xs },
  lineHead: { flexDirection: "row", alignItems: "center", gap: space.s },
  faces: { flexDirection: "row", alignItems: "center", gap: space.xs },
  reason: { gap: space.xs / 2, paddingLeft: face.s + space.s },
  kept: { gap: space.s, padding: space.m, marginLeft: face.m + space.s, borderRadius: radius.button, backgroundColor: color.surface },
  gone: { textDecorationLine: "line-through", color: color.muted },
  undo: { flexDirection: "row", alignItems: "center", gap: space.s, alignSelf: "flex-start" }
})
