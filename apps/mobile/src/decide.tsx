// The cards of Pendências (design spec §5.6, §11.3), also used in Home and in the conversation:
// - a request: who wants what, the exact preview (the agent's own text, never in Zorel's voice), Decline · Approve,
//   which open the decision sheet (Approve asks the phone's lock, then signs; Decline asks to confirm);
// - a question: what was asked and "Reply in the conversation";
// - a memory an agent wants to keep: Discard · Keep, no lock (it only keeps or drops a fact);
// - what ended: a request that expired unanswered, and a receipt for what this phone decided.
import type { Agent, Memory } from "@zorel/contracts"
import type { Approval } from "@zorel/contracts/events"
import { formatAge, formatTime, t } from "@zorel/i18n"
import { type ReactNode, useEffect, useState } from "react"
import { Modal, Platform, ScrollView, StyleSheet, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { confirmIdentity, type Unlock, unlockKind } from "./biometric.ts"
import { Face, toneOf } from "./face.tsx"
import { type From, openChat } from "./chats.tsx"
import { useLink } from "./link.tsx"
import { type Receipt, usePending } from "./pending.tsx"
import { color, face, margin, radius, size, space } from "./theme.ts"
import { Button, MONO, Notice, T, styles as ui } from "./ui.tsx"
import { requestWords } from "./view.ts"

const nameOf = (agentId: string | null | undefined, agents: ReadonlyArray<Agent>) => agents.find((a) => a.id === agentId)?.name ?? t("common.assistant")

// The approve button names the phone's lock ("Approve with Face ID"); its verb is the server's when it has one.
function approveLabel(action: string | undefined, unlock: Unlock | undefined) {
  const verb = action ?? t("mobile.pending.approve")
  return unlock && unlock !== "none" ? t(`mobile.pending.with.${unlock}`, { action: verb }) : verb
}

type Where = { chatTitle?: string | undefined; withFace?: boolean }
type Count = { readonly at: number; readonly of: number }

// The ring with a bar and a dot of what waits on the person (frame 06's card head), drawn with views.
const GLYPH = 14
function AlertGlyph() {
  return (
    <View style={styles.glyph}>
      <View style={styles.glyphBar} />
      <View style={styles.glyphDot} />
    </View>
  )
}

// What waits on the person inside a conversation (frame 06): an amber head ("{agent} asks for your approval") with
// "1 of 2" when more wait, then the card's body. With more than one, the next card peeks out behind it.
export function WaitCard({ head, count, children }: { head: string; count?: Count | undefined; children: ReactNode }) {
  const stacked = !!count && count.of > 1
  return (
    <View style={stacked && styles.tray}>
      {stacked && <View style={styles.behind} />}
      <View style={styles.wait}>
        <View style={styles.waitHead} accessible accessibilityRole="header" accessibilityLabel={stacked ? `${head}, ${t("mobile.chat.countOf", { at: count.at, of: count.of })}` : head}>
          <AlertGlyph />
          <T kind="section" strong="medium" tone="warning" numberOfLines={1} style={ui.grow}>
            {head}
          </T>
          {stacked && (
            <T kind="section" tone="muted">
              {t("mobile.chat.countOf", { at: count.at, of: count.of })}
            </T>
          )}
        </View>
        {children}
      </View>
    </View>
  )
}

// A request's exact preview: the agent's own command or text, in mono on the code well.
function Preview({ text }: { text: string }) {
  return (
    <View style={styles.code}>
      <T kind="small" tone="secondary" selectable numberOfLines={6} style={styles.mono}>
        {text}
      </T>
    </View>
  )
}

export function RequestCard({ approval: a, chatTitle, withFace = true, count }: { approval: Approval; count?: Count | undefined } & Where) {
  const { agents } = useLink()
  const [sheet, setSheet] = useState<"ask" | "deny" | undefined>(undefined)
  const who = nameOf(a.agentId, agents)
  const agent = agents.find((x) => x.id === a.agentId)
  const words = requestWords(a)
  const actions = (
    <View style={styles.actions}>
      <Button compact grow variant="secondary" label={t("mobile.pending.deny")} onPress={() => setSheet("deny")} />
      <Button compact grow label={words.action ?? t("mobile.pending.approve")} hint={t("mobile.pending.approveHint")} onPress={() => setSheet("ask")} />
    </View>
  )
  const decision = sheet && <DecisionSheet approval={a} start={sheet} onClose={() => setSheet(undefined)} />
  // In the conversation (frame 06): the amber head names who asks; the reply above has the face.
  if (!withFace)
    return (
      <WaitCard head={t("mobile.chat.asksApproval", { name: who })} count={count}>
        <T kind="lead" strong="semibold">
          {words.title ?? words.summary}
        </T>
        {a.preview ? <Preview text={a.preview} /> : null}
        {actions}
        {decision}
      </WaitCard>
    )
  return (
    <View style={styles.card} accessible={false}>
      <View style={styles.head}>
        <Face tone={agent ? toneOf(agent, agents) : 0} size={face.l} state="waiting" />
        <View style={ui.grow}>
          <T kind="label" strong="semibold" tone="warning">
            {t("mobile.pending.waiting")}
          </T>
          <T kind="lead">
            <T kind="lead" strong="semibold">
              {who}
            </T>
            {` ${words.title ?? words.summary}`}
          </T>
          {chatTitle !== undefined && (
            <T kind="small" tone="muted" numberOfLines={1}>
              {`${chatTitle} · ${formatAge(a.createdAt)}`}
            </T>
          )}
        </View>
      </View>
      {a.preview ? <Preview text={a.preview} /> : null}
      {actions}
      {decision}
    </View>
  )
}

// The decision sheet (board 13 H): face, "Waiting for you", "{agent} wants to {title}", the preview, what approving and
// declining do, then Approve with the phone's lock, or Decline after a confirmation. iOS slides it down to close
// (pageSheet); Android's Back closes it.
function DecisionSheet({ approval: a, start, onClose }: { approval: Approval; start: "ask" | "deny"; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  const { agents, report } = useLink()
  const { decide, toast } = usePending()
  const [step, setStep] = useState(start)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<"failed" | "none" | "offline" | "gone" | undefined>(undefined)
  const [unlock, setUnlock] = useState<Unlock | undefined>(undefined)
  const who = nameOf(a.agentId, agents)
  const agent = agents.find((x) => x.id === a.agentId)
  const words = requestWords(a)

  useEffect(() => {
    unlockKind().then(setUnlock, () => setUnlock("none"))
  }, [])

  const send = async (outcome: "approved" | "denied") => {
    setBusy(true)
    setProblem(undefined)
    if (outcome === "approved") {
      const confirmed = await confirmIdentity(t("mobile.pending.confirmPrompt", { name: who }), t("mobile.cancel")).catch(() => "failed" as const)
      if (confirmed !== "ok") {
        setBusy(false)
        setProblem(confirmed === "none" ? "none" : "failed")
        return
      }
    }
    try {
      const result = await decide(a, outcome)
      setBusy(false)
      if (result === "gone") return setProblem("gone")
      onClose()
      toast(outcome === "approved" ? t("mobile.pending.approvedToast", { name: who }) : t("mobile.pending.deniedToast", { name: who }), a.chatId)
    } catch (e) {
      report(e)
      setBusy(false)
      setProblem("offline")
    }
  }

  const problemText =
    problem === "failed"
      ? t("mobile.pending.lockFailed")
      : problem === "none"
        ? t("mobile.pending.noLock")
        : problem === "offline"
          ? t("mobile.pending.offline")
          : problem === "gone"
            ? t("mobile.pending.gone")
            : undefined

  return (
    <Modal visible animationType="slide" presentationStyle={Platform.OS === "ios" ? "pageSheet" : "fullScreen"} onRequestClose={onClose}>
      <View style={[styles.sheet, { paddingBottom: insets.bottom + space.l }]}>
        <ScrollView contentContainerStyle={styles.sheetBody}>
          <View style={styles.head}>
            <Face tone={agent ? toneOf(agent, agents) : 0} size={face.xl} state="waiting" />
            <View style={ui.grow}>
              <T kind="label" strong="semibold" tone="warning">
                {t("mobile.pending.waiting")}
              </T>
              <T kind="title" strong="semibold" accessibilityRole="header">
                {words.title ? t("mobile.pending.wants", { name: who, title: words.title }) : `${who}: ${words.summary}`}
              </T>
            </View>
          </View>
          {a.preview ? (
            <View style={styles.well}>
              <T kind="lead" tone="secondary" selectable>
                {a.preview}
              </T>
            </View>
          ) : null}
          {step === "ask" ? (
            <T kind="body" tone="secondary">
              {[words.consequence ? t("mobile.pending.ifApprove", { consequence: words.consequence }) : "", t("mobile.pending.ifDeny", { name: who })].filter(Boolean).join(" ")}
            </T>
          ) : (
            <View style={styles.confirm}>
              <T kind="title" strong="semibold" accessibilityRole="header">
                {t("mobile.pending.denyTitle")}
              </T>
              <T kind="body" tone="secondary">
                {t("mobile.pending.ifDeny", { name: who })}
              </T>
            </View>
          )}
          {problemText && <Notice tone={problem === "gone" ? "info" : "danger"} text={problemText} />}
        </ScrollView>
        <View style={styles.sheetActions}>
          {step === "ask" ? (
            <>
              <Button
                label={problem === "offline" ? t("mobile.connect.retry") : approveLabel(words.action, unlock)}
                busy={busy}
                disabled={problem === "gone"}
                onPress={() => void send("approved")}
              />
              <Button variant="secondary" label={t("mobile.pending.deny")} disabled={busy} onPress={() => setStep("deny")} />
            </>
          ) : (
            <>
              <Button variant="secondary" label={t("mobile.pending.deny")} busy={busy} disabled={problem === "gone"} onPress={() => void send("denied")} />
              <Button variant="link" label={t("mobile.pending.back")} disabled={busy} onPress={() => (start === "deny" ? onClose() : setStep("ask"))} />
            </>
          )}
        </View>
      </View>
    </Modal>
  )
}

export function QuestionCard({ approval: a, chatTitle, from = "pending" }: { approval: Approval; from?: From } & Where) {
  const { agents } = useLink()
  const agent = agents.find((x) => x.id === a.agentId)
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Face tone={agent ? toneOf(agent, agents) : 0} size={face.l} state="waiting" />
        <View style={ui.grow}>
          <T kind="label" strong="semibold" tone="warning">
            {t("mobile.pending.asks", { name: nameOf(a.agentId, agents) })}
          </T>
          <T kind="lead" selectable>
            {a.preview ?? a.summary}
          </T>
          {chatTitle !== undefined && (
            <T kind="small" tone="muted" numberOfLines={1}>
              {`${chatTitle} · ${formatAge(a.createdAt)}`}
            </T>
          )}
        </View>
      </View>
      <Button compact variant="secondary" label={t("mobile.pending.answerInChat")} onPress={() => openChat(a.chatId, from)} />
    </View>
  )
}

// A memory an agent wants to keep (§11.3): Discard · Keep, no lock. A phone the server won't let decide it says so.
export function MemoryCard({ memory: m }: { memory: Memory }) {
  const { agents, report } = useLink()
  const { settleMemory } = usePending()
  const [busy, setBusy] = useState<"active" | "forgotten" | undefined>(undefined)
  const [state, setState] = useState<"refused" | "offline" | undefined>(undefined)
  const agent = agents.find((x) => x.id === m.agentId)
  const settle = (s: "active" | "forgotten") => {
    setBusy(s)
    setState(undefined)
    settleMemory(m, s).then(
      (r) => {
        setBusy(undefined)
        if (r === "refused") setState("refused")
      },
      (e: unknown) => {
        report(e)
        setBusy(undefined)
        setState("offline")
      }
    )
  }
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Face tone={agent ? toneOf(agent, agents) : 0} size={face.l} state="waiting" />
        <View style={ui.grow}>
          <T kind="label" strong="semibold" tone="warning">
            {t("memory.chipWants", { name: agent?.name ?? t("common.assistant") })}
          </T>
          <T kind="body" selectable>
            {m.text}
          </T>
        </View>
      </View>
      {state === "refused" ? (
        <T kind="small" tone="muted">
          {t("mobile.pending.onComputer")}
        </T>
      ) : (
        <View style={styles.actions}>
          <View style={ui.grow}>
            <Button compact variant="secondary" label={t("mobile.pending.discard")} busy={busy === "forgotten"} disabled={busy !== undefined} onPress={() => settle("forgotten")} />
          </View>
          <View style={ui.grow}>
            <Button compact label={t("mobile.pending.keep")} busy={busy === "active"} disabled={busy !== undefined} onPress={() => settle("active")} />
          </View>
        </View>
      )}
      {state === "offline" && (
        <T kind="small" tone="danger">
          {t("mobile.pending.offlineShort")}
        </T>
      )}
    </View>
  )
}

export function ExpiredCard({ approval: a }: { approval: Approval }) {
  const { agents } = useLink()
  const words = requestWords(a)
  return (
    <View style={[styles.card, styles.quiet]} accessible>
      <T kind="body" tone="secondary">
        <T kind="body" strong="semibold" tone="secondary">
          {nameOf(a.agentId, agents)}
        </T>
        {` ${words.title ?? words.summary}`}
      </T>
      <T kind="small" tone="muted">
        {t("mobile.pending.expired", { time: formatTime(a.decidedAt ?? a.expiresAt) })}
      </T>
    </View>
  )
}

// What this phone decided: "Ana will publish · Approved at 14:05", in green.
export function ReceiptCard({ receipt: r }: { receipt: Receipt }) {
  const { agents } = useLink()
  const who = nameOf(r.approval.agentId, agents)
  const action = requestWords(r.approval).action
  const time = formatTime(r.at)
  const text =
    r.outcome === "denied"
      ? t("mobile.pending.receiptDenied", { name: who, time })
      : action
        ? t("mobile.pending.receiptAction", { name: who, action: action.toLocaleLowerCase(), time })
        : t("mobile.pending.receipt", { name: who, time })
  return (
    <View style={[styles.card, r.outcome === "approved" ? styles.done : styles.quiet]} accessible>
      <T kind="body" tone={r.outcome === "approved" ? "success" : "secondary"}>
        {text}
      </T>
    </View>
  )
}

const styles = StyleSheet.create({
  card: { gap: space.m, padding: margin.card, borderRadius: radius.card, backgroundColor: color.surface, borderWidth: 1, borderColor: color.border },
  quiet: { backgroundColor: color.canvas },
  done: { borderColor: color.success },
  head: { flexDirection: "row", alignItems: "flex-start", gap: space.m },
  well: { padding: space.m, borderRadius: radius.control, backgroundColor: color.raised },
  actions: { flexDirection: "row", gap: space.s },
  code: { paddingVertical: space.s + 1, paddingHorizontal: space.m, borderRadius: radius.control, backgroundColor: color.code, borderWidth: 1, borderColor: color.border },
  mono: { fontFamily: MONO },
  tray: { paddingTop: space.s },
  behind: { position: "absolute", left: space.m + 2, right: space.m + 2, top: 0, height: size.cardButton, borderRadius: radius.card, backgroundColor: color.surface, borderWidth: 1, borderColor: color.borderStrong, opacity: 0.7 },
  wait: { gap: space.s + 2, paddingVertical: space.m + 2, paddingHorizontal: margin.card, borderRadius: radius.card, backgroundColor: color.surface, borderWidth: 1, borderColor: color.borderStrong },
  waitHead: { flexDirection: "row", alignItems: "center", gap: space.s },
  glyph: { width: GLYPH, height: GLYPH, borderRadius: GLYPH / 2, borderWidth: 1.5, borderColor: color.warning, alignItems: "center", justifyContent: "center", gap: 1 },
  glyphBar: { width: 1.5, height: 4, borderRadius: 1, backgroundColor: color.warning },
  glyphDot: { width: 1.5, height: 1.5, borderRadius: 1, backgroundColor: color.warning },
  sheet: { flex: 1, backgroundColor: color.raised },
  sheetBody: { gap: space.l, padding: margin.list, paddingTop: space.xxl },
  confirm: { gap: space.s },
  sheetActions: { gap: space.s, paddingHorizontal: margin.list }
})
