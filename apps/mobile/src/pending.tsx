// What waits on the person, shared by Notificações, Home, the conversation and the Zorel mark (design spec §5.6, §11.1;
// spec 030 FR-002): the open requests and questions of every chat they see, the ones that ended unanswered in the last
// 24 h and the memories an agent wants to keep. The tasks live in TasksProvider (tasks-live.tsx), which also gives the
// one count (requests + questions + Sua vez). Read again when a chat's "waiting" changes, when someone changed the memories, and
// after each decision. Approving is signed by this phone's key (decideApproval) after the system's lock; this file
// only sends; the screens ask for the lock and the confirmation.
import type { Chat, Memory } from "@zorel/contracts"
import type { AgentOverride, Approval } from "@zorel/contracts/events"
import { t } from "@zorel/i18n"
import { Base64Url } from "effect/encoding"
import { getRandomBytes } from "expo-crypto"
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { openChat, useChats } from "./chats"
import { useLink } from "./link"
import { decideApproval, type Fetch } from "./pairing"
import { fetchFor, listMemories, session, setMemoryState, statusOf } from "./server"
import { color, margin, radius, space } from "./theme"
import { T } from "./ui-text"
import { splitMine } from "./view"

const SETTLE_MS = 400
const TOAST_MS = 5000

export type Receipt = { readonly approval: Approval; readonly outcome: "approved" | "denied"; readonly at: number }
type Toast = { readonly text: string; readonly chatId: string }

type PendingValue = {
  readonly loaded: boolean
  readonly failed: boolean
  readonly approvals: ReadonlyArray<Approval> // open, newest first, only the ones that wait on me
  readonly others: ReadonlyArray<Approval> // open ones another person decides: read-only status
  readonly expired: ReadonlyArray<Approval>
  readonly memories: ReadonlyArray<Memory> // proposed (state "pending")
  readonly receipts: ReadonlyArray<Receipt> // decided from this phone, this session
  readonly refresh: () => void
  // Signed by this phone, with the answer when it's a question's, or what the person changed on the agents it proposes. "gone": decided elsewhere, expired, or not the person's to see. Throws when it couldn't send.
  readonly decide: (a: Approval, outcome: "approved" | "denied", said?: { readonly answer?: string | undefined; readonly overrides?: ReadonlyArray<AgentOverride> | undefined }) => Promise<"done" | "gone">
  // Keep or discard a proposed memory (or undo a kept one): "refused" when the server won't take it from a phone.
  readonly settleMemory: (m: Pick<Memory, "id">, state: "active" | "forgotten") => Promise<"done" | "refused">
  readonly toast: (text: string, chatId: string) => void
}

const Ctx = createContext<PendingValue | null>(null)

export function usePending(): PendingValue {
  const v = useContext(Ctx)
  if (!v) throw new Error("usePending outside PendingProvider")
  return v
}

// Of these approvals, the ones I decide and the ones another person does (spec 030 D5, D6): the one rule for the conversation,
// Notificações and the count. `chats` gives each approval's channel (its owners); on a local server all are mine.
export function useWhoDecides<A extends Approval>(approvals: ReadonlyArray<A>, chats: ReadonlyArray<Chat> | undefined): { mine: A[]; others: A[] } {
  const { me } = useLink().team
  return useMemo(() => splitMine(approvals, me, chats), [approvals, me, chats])
}

export function PendingProvider({ children }: { children: ReactNode }) {
  const { device, live, statuses, report } = useLink()
  const { chats } = useChats()
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState<ReadonlyArray<Approval>>([])
  const [expired, setExpired] = useState<ReadonlyArray<Approval>>([])
  const [memories, setMemories] = useState<ReadonlyArray<Memory>>([])
  const [receipts, setReceipts] = useState<ReadonlyArray<Receipt>>([])
  const [shown, setShown] = useState<Toast | undefined>(undefined)
  const deviceRef = useRef(device)
  deviceRef.current = device

  const loadRequests = useCallback(() => {
    if (!live) return
    Promise.all([live.approvals(), live.expired()]).then(
      ([now, gone]) => {
        setOpen([...now].sort((a, b) => b.createdAt - a.createdAt))
        setExpired([...gone].sort((a, b) => (b.decidedAt ?? b.expiresAt) - (a.decidedAt ?? a.expiresAt)))
        setLoaded(true)
        setFailed(false)
      },
      () => setFailed(true)
    )
  }, [live])

  const loadMemories = useCallback(() => {
    const d = deviceRef.current
    if (!d) return
    listMemories(d).then((all) => setMemories(all.filter((m) => m.state === "pending")), report)
  }, [report])

  const refresh = useCallback(() => {
    loadRequests()
    loadMemories()
  }, [loadRequests, loadMemories])

  // On a new connection (back in front, a renewed session): everything again; memories also when someone changed them.
  useEffect(() => {
    if (!live) return
    refresh()
    return live.changes((c) => {
      if (c.list === "memories") loadMemories()
    })
  }, [live, refresh, loadMemories])

  // A chat started or stopped waiting on the person: its requests changed.
  const waiting = Object.values(statuses)
    .filter((s) => s.state === "waiting")
    .map((s) => `${s.chatId}:${s.updatedAt}`)
    .sort()
    .join(",")
  useEffect(() => {
    if (!live) return
    const timer = setTimeout(loadRequests, SETTLE_MS)
    return () => clearTimeout(timer)
  }, [waiting, live, loadRequests])

  const decide = useCallback(
    async (a: Approval, outcome: "approved" | "denied", { answer, overrides }: { readonly answer?: string | undefined; readonly overrides?: ReadonlyArray<AgentOverride> | undefined } = {}) => {
      const d = deviceRef.current
      if (!d) throw new Error("zorel: no device")
      const s = await session(d)
      const result = await decideApproval(d, s, a.id, outcome, fetchFor(d) as unknown as Fetch, Base64Url.encode(getRandomBytes(18)), undefined, answer, a.actionHash, overrides && JSON.stringify(overrides))
      setOpen((all) => all.filter((x) => x.id !== a.id))
      if (result === "done") setReceipts((all) => [{ approval: a, outcome, at: Date.now() }, ...all])
      loadRequests()
      return result
    },
    [loadRequests]
  )

  const settleMemory = useCallback(async (m: Pick<Memory, "id">, state: "active" | "forgotten") => {
    const d = deviceRef.current
    if (!d) throw new Error("zorel: no device")
    try {
      await setMemoryState(d, m.id, state)
      setMemories((all) => all.filter((x) => x.id !== m.id))
      return "done" as const
    } catch (e) {
      const status = statusOf(e)
      // A phone's session not allowed to change memories: decided on the computer instead.
      if (status === 401 || status === 403 || status === 404) return "refused" as const
      throw e
    }
  }, [])

  const toast = useCallback((text: string, chatId: string) => setShown({ text, chatId }), [])
  useEffect(() => {
    if (!shown) return
    const timer = setTimeout(() => setShown(undefined), TOAST_MS)
    return () => clearTimeout(timer)
  }, [shown])

  const { mine: approvals, others } = useWhoDecides(open, chats)
  const value = useMemo<PendingValue>(
    () => ({
      loaded,
      failed,
      approvals,
      others,
      expired,
      memories,
      receipts,
      refresh,
      decide,
      settleMemory,
      toast
    }),
    [loaded, failed, approvals, others, expired, memories, receipts, refresh, decide, settleMemory, toast]
  )
  return (
    <Ctx.Provider value={value}>
      {children}
      {shown && <ToastView toast={shown} onClose={() => setShown(undefined)} />}
    </Ctx.Provider>
  )
}

// "Approved. Ana goes on." with Open, at the bottom for a few seconds; read out as it appears.
function ToastView({ toast, onClose }: { toast: Toast; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  return (
    <View accessibilityLiveRegion="polite" accessibilityRole="alert" style={[styles.toast, { bottom: insets.bottom + space.l }]}>
      <T kind="body" style={styles.grow}>
        {toast.text}
      </T>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("mobile.pending.open")}
        hitSlop={space.m}
        onPress={() => {
          onClose()
          openChat(toast.chatId, "pending")
        }}
      >
        <T kind="body" strong="semibold" tone="accentText">
          {t("mobile.pending.open")}
        </T>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  toast: {
    position: "absolute",
    left: margin.card,
    right: margin.card,
    flexDirection: "row",
    alignItems: "center",
    gap: space.m,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    borderRadius: radius.button,
    backgroundColor: color.float,
    borderWidth: 1,
    borderColor: color.borderStrong
  },
  grow: { flex: 1 }
})
