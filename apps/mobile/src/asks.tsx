// What an agent asked, in the conversation where it asked: a request with Decline · Approve, a question answered right here, and,
// once answered, the same card, quieter, with the answer in place of the buttons. A request another person decides is one line.
import type { Approval } from "@zorel/contracts/events"
import { formatTime, t } from "@zorel/i18n"
import { type ReactNode, useState } from "react"
import { Pressable, StyleSheet, TextInput, View } from "react-native"
import { AskFrame } from "./ask-frame"
import { Preview, RequestCard } from "./decide"
import { Check, Close, ClockGlyph } from "./icons"
import { useLink } from "./link"
import { usePending } from "./pending"
import { color, radius, size, space, type } from "./theme"
import { Button } from "./ui-buttons"
import { Tick } from "./ui-controls"
import { styles as ui } from "./ui-styles"
import { T } from "./ui-text"
import { agentName, type Ask, personName, questionOptions, requestWords, waitingOn } from "./view"

const MAX_ANSWER = 2000 // the server's limit
type Draft = { readonly picked: string | undefined; readonly typed: string }
// What was being answered, by request: the list drops a card that scrolls away.
const drafts = new Map<string, Draft>()

function Question({ approval: a }: { approval: Approval }) {
  const { agents, report } = useLink()
  const { decide } = usePending()
  const [{ picked, typed }, setDraft] = useState<Draft>(() => drafts.get(a.id) ?? { picked: undefined, typed: "" })
  const [busy, setBusy] = useState<"approved" | "denied" | undefined>(undefined)
  const [problem, setProblem] = useState<"gone" | "offlineShort" | undefined>(undefined)
  const options = questionOptions(a)
  const answer = typed.trim() || picked
  const edit = (draft: Draft) => {
    drafts.set(a.id, draft)
    setDraft(draft)
  }
  // Signed by this phone, as every decision; no lock: an answer does what a message in the box would.
  const send = (outcome: "approved" | "denied") => {
    setBusy(outcome)
    setProblem(undefined)
    decide(a, outcome, outcome === "approved" ? answer : undefined)
      .then(
        (result) => {
          drafts.delete(a.id)
          if (result === "gone") setProblem("gone")
        },
        (e: unknown) => {
          report(e)
          setProblem("offlineShort")
        }
      )
      .finally(() => setBusy(undefined))
  }
  const off = busy !== undefined || problem === "gone"
  return (
    <AskFrame
      look="open"
      head={t("mobile.chat.asksYou", { name: agentName(agents, a.agentId) })}
      foot={
        <>
          <Button compact grow variant="secondary" label={t("question.skip")} busy={busy === "denied"} disabled={off} onPress={() => send("denied")} />
          <Button compact grow label={t("question.send")} busy={busy === "approved"} disabled={off || !answer} onPress={() => send("approved")} />
        </>
      }
    >
      <T kind="lead" strong="semibold" selectable>
        {a.summary}
      </T>
      {options.length > 0 && (
        <View style={styles.options} accessibilityRole="radiogroup" accessibilityLabel={a.summary}>
          {options.map((o, i) => (
            <Pressable
              key={o}
              accessibilityRole="radio"
              accessibilityLabel={o}
              accessibilityState={{ checked: picked === o, disabled: off }}
              disabled={off}
              onPress={() => edit({ picked: o, typed: "" })}
              style={({ pressed }) => [styles.option, i > 0 && styles.next, pressed && styles.pressed]}
            >
              <Tick on={picked === o} />
              <T kind="body" style={ui.grow}>
                {o}
              </T>
            </Pressable>
          ))}
        </View>
      )}
      <TextInput
        accessibilityLabel={t("question.answer")}
        placeholder={t(options.length > 0 ? "question.other" : "question.placeholder")}
        placeholderTextColor={color.muted}
        selectionColor={color.accent}
        value={typed}
        onChangeText={(text) => edit({ picked: text ? undefined : picked, typed: text })}
        editable={!off}
        multiline
        maxLength={MAX_ANSWER}
        style={[type.body, styles.input]}
      />
      {problem && (
        <T kind="small" tone={problem === "gone" ? "muted" : "danger"} accessibilityLiveRegion="polite">
          {t(`mobile.pending.${problem}`)}
        </T>
      )}
    </AskFrame>
  )
}

function Answer({ mark, text, at }: { mark: ReactNode; text: string; at?: number | undefined }) {
  return (
    <>
      {mark}
      <T kind="small" tone="secondary" style={ui.grow}>
        {text}
      </T>
      {at ? (
        <T kind="small" tone="muted">
          {formatTime(at)}
        </T>
      ) : null}
    </>
  )
}
const SKIPPED = <ClockGlyph size={14} color={color.muted} />

function Asked({ ask: { question, options, answer }, agentId }: { ask: Extract<Ask, { kind: "asked" }>; agentId: string | null }) {
  const { agents } = useLink()
  const own = answer !== "" && !options.includes(answer)
  return (
    <AskFrame look="answered" head={t("mobile.chat.askedYou", { name: agentName(agents, agentId) })} foot={answer ? <Answer mark={<Check />} text={t("mobile.chat.answered")} /> : <Answer mark={SKIPPED} text={t("question.skipped")} />}>
      <T kind="body" strong="medium" tone="secondary" selectable>
        {question}
      </T>
      {options.map((o) => (
        <View key={o} style={styles.chosen} accessible accessibilityLabel={o} accessibilityState={{ selected: o === answer }}>
          <View style={styles.mark}>{o === answer ? <Check color={color.text} /> : <View style={styles.dot} />}</View>
          <T kind="body" tone={o === answer ? "text" : "muted"} style={ui.grow}>
            {o}
          </T>
        </View>
      ))}
      {own && (
        <View style={styles.own}>
          <T kind="small" tone="muted">
            {t("question.answer")}
          </T>
          <T kind="body" selectable>
            {answer}
          </T>
        </View>
      )}
    </AskFrame>
  )
}

const OUTCOME = { approved: "approval.approved", always: "approval.approved", denied: "approval.denied", expired: "mobile.chat.noAnswer" } as const
const MARK = { approved: <Check />, always: <Check />, denied: <Close size={14} color={color.warning} />, expired: SKIPPED } as const

function Decided({ ask: { receipt: r } }: { ask: Extract<Ask, { kind: "decided" }> }) {
  const { agents, team } = useLink()
  const { approval: a, outcome } = r
  const { title, summary } = requestWords(a)
  const name = r.personId !== team.me ? personName(team.people, r.personId) : undefined
  const word = t(OUTCOME[outcome])
  return (
    <AskFrame
      look="answered"
      head={title ? t("mobile.chat.askedTo", { name: agentName(agents, a.agentId), title }) : `${agentName(agents, a.agentId)}: ${summary}`}
      foot={<Answer mark={MARK[outcome]} text={name ? t("mobile.chat.decidedBy", { word, name }) : word} at={r.at} />}
    >
      {a.preview ? <Preview text={a.preview} lines={3} /> : null}
      {r.reason ? (
        <T kind="small" tone="secondary" selectable>
          {t("mobile.chat.quote", { reason: r.reason })}
        </T>
      ) : null}
    </AskFrame>
  )
}

// `mine`: the ids this person may decide (spec 030 D5, D6).
export type AskProps = { readonly agentId: string | null; readonly mine: ReadonlySet<string> }
export function AskCard({ ask, agentId, mine }: { ask: Ask } & AskProps) {
  const { team } = useLink()
  if (ask.kind === "asked") return <Asked ask={ask} agentId={agentId} />
  if (ask.kind === "decided") return <Decided ask={ask} />
  if (!mine.has(ask.approval.id))
    return (
      <T kind="small" tone="muted" accessibilityLiveRegion="polite">
        {t("mobile.chat.waitingOn", { names: waitingOn([ask.approval], team.people).join(", ") })}
      </T>
    )
  return ask.approval.kind === "question" ? <Question approval={ask.approval} /> : <RequestCard approval={ask.approval} withFace={false} />
}

const styles = StyleSheet.create({
  options: { borderRadius: radius.control, borderWidth: 1, borderColor: color.border, overflow: "hidden" },
  option: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: size.touch, paddingVertical: space.s, paddingHorizontal: space.m },
  next: { borderTopWidth: 1, borderTopColor: color.border },
  pressed: { backgroundColor: color.fillFaint },
  input: { minHeight: size.touch, maxHeight: size.touch * 3, paddingVertical: space.s + 2, paddingHorizontal: space.m, borderRadius: radius.control, borderWidth: 1, borderColor: color.borderStrong, backgroundColor: color.field, color: color.text },
  chosen: { flexDirection: "row", alignItems: "flex-start", gap: space.s },
  mark: { width: space.l, height: type.body.lineHeight, alignItems: "center", justifyContent: "center" },
  dot: { width: space.xs, height: space.xs, borderRadius: space.xs / 2, backgroundColor: color.dim },
  own: { gap: 2, paddingVertical: space.s, paddingHorizontal: space.m, borderRadius: radius.control, backgroundColor: color.code }
})
