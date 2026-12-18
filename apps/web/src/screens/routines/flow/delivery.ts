// Where a routine's result goes, as the editor holds it (apps/desktop routines/flow/delivery.rs): when the person is told,
// where (a notification, Telegram, a page), urgent, look first, where the runs happen, and up to three connector
// destinations. Saved with the steps as the routine's own settings.

export const MAX_DESTINATIONS = 3
export const TELLS = ["something", "every", "brief"] as const
export const RUN_IN = ["own", "chat", "new"] as const
export const CHANNELS = ["notify", "telegram", "page"] as const

/** The routine settings a delivery writes (a part of the engine's routine patch). */
interface DeliveryPatch {
  tell: Delivery["tell"]
  delivery: { channels: string[]; pageId?: string; connectors?: Destination[] }
  urgent: boolean
  lookFirst: boolean
  runIn: Delivery["runIn"]
  runChatId: string | null
}

export interface Destination {
  serverId: string
  tool: string
  args: Record<string, unknown>
  textField: string
  inThread?: boolean
}

export interface Delivery {
  tell: (typeof TELLS)[number]
  channels: string[]
  page: string | null
  urgent: boolean
  lookFirst: boolean
  connectors: Destination[]
  /** Where the runs happen: "own" (the routine's chat), "chat" (`runChat`), or "new" (a chat per run). */
  runIn: (typeof RUN_IN)[number]
  runChat: string | null
}

/** The routine's own settings, as the engine lists a routine. */
interface RoutineSettings {
  tell: string
  delivery: { channels: readonly string[]; pageId?: string; connectors?: ReadonlyArray<Destination> }
  urgent: boolean
  lookFirst: boolean
  runIn?: string
  runChatId?: string | null
}

const oneOf = <T extends string>(list: readonly T[], v: unknown, fallback: T): T => (list.includes(v as T) ? (v as T) : fallback)

export function deliveryOf(r: RoutineSettings): Delivery {
  return {
    tell: oneOf(TELLS, r.tell, "something"),
    channels: [...r.delivery.channels],
    page: r.delivery.pageId ?? null,
    urgent: r.urgent,
    lookFirst: r.lookFirst,
    connectors: (r.delivery.connectors ?? []).map((c) => ({ ...c, args: { ...c.args } })),
    runIn: oneOf(RUN_IN, r.runIn, "own"),
    runChat: r.runChatId ?? null
  }
}

/** A new routine's: tell me when there's something, here (the engine's default). */
export const freshDelivery = (): Delivery => ({ tell: "something", channels: ["notify"], page: null, urgent: false, lookFirst: false, connectors: [], runIn: "own", runChat: null })

/** The routine's patch. `outside`: it runs on what a connector or a script sends (look first only then). */
export function deliveryPatch(d: Delivery, outside: boolean): DeliveryPatch {
  const channels = CHANNELS.filter((c) => d.channels.includes(c))
  const delivery: DeliveryPatch["delivery"] = { channels: [...channels] }
  if (channels.includes("page") && d.page) delivery.pageId = d.page
  if (d.connectors.length > 0) delivery.connectors = d.connectors
  return {
    tell: d.tell,
    delivery,
    urgent: d.urgent,
    lookFirst: outside && d.lookFirst,
    runIn: d.runIn,
    runChatId: d.runIn === "chat" ? d.runChat : null
  }
}

/** Picks "page" without a page, or "a chat" without the chat: Save waits for one. */
export const needsPage = (d: Delivery): boolean => (d.channels.includes("page") && !d.page) || (d.runIn === "chat" && !d.runChat)
