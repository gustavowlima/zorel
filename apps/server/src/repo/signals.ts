import { and, asc, desc, eq, gt, gte, isNull, lt, or, sql } from "drizzle-orm"
import { Effect } from "effect"
import { preferences, signals, suggestions } from "../schema"
import { now } from "./shared"
import type { Core } from "./core"

export const signalsRepo = ({ db, first }: Core) => ({
  // ---------- signals (spec 033): the central log sources normalize into ----------
  // One row per person + source + kind + key; reading the same item again updates when and what. Answers the row.
  recordSignal: (input: { personId: string; source: string; kind: string; key: string; at: number; payload: Record<string, unknown> }) =>
    Effect.orDie(
      db
        .insert(signals)
        .values({ id: crypto.randomUUID(), ...input, payload: JSON.stringify(input.payload), createdAt: now() })
        .onConflictDoUpdate({ target: [signals.personId, signals.source, signals.kind, signals.key], set: { at: input.at, payload: JSON.stringify(input.payload) } })
        .returning()
        .pipe(Effect.map((rows) => ({ ...rows[0]!, payload: JSON.parse(rows[0]!.payload) as Record<string, unknown> })))
    ),
  // A person's signals at or after `since`, oldest first.
  signalsOf: (personId: string, since: number) =>
    Effect.orDie(
      db
        .select()
        .from(signals)
        .where(and(eq(signals.personId, personId), gte(signals.at, since)))
        .orderBy(asc(signals.at))
        .pipe(Effect.map((rows) => rows.map((r) => ({ ...r, payload: JSON.parse(r.payload) as Record<string, unknown> }))))
    ),
  pruneSignals: (before: number) => Effect.orDie(db.delete(signals).where(lt(signals.at, before)).pipe(Effect.asVoid)),
  // ---------- suggestions (spec 030, 033) ----------
  // A suggestion for a person; the same item again (open, started or hidden) is ignored. Answers whether it was new.
  addSuggestion: (input: { id?: string; ownerId: string; connector: string; source: string; kind: string; sourceKey: string; signalId?: string | null; title: string; detail: string; brief?: string; expiresAt?: number | null }) =>
    Effect.orDie(
      db
        .insert(suggestions)
        .values({ id: crypto.randomUUID(), ...input, state: "open", taskId: null, createdAt: now() })
        .onConflictDoNothing()
        .returning({ id: suggestions.id })
        .pipe(Effect.map((rows) => rows.length > 0))
    ),
  // A person's open, unexpired suggestions, newest first, the five the Hoje list shows.
  suggestionsOf: (ownerId: string) =>
    Effect.orDie(
      db
        .select({ id: suggestions.id, connector: suggestions.connector, kind: suggestions.kind, title: suggestions.title, detail: suggestions.detail, state: suggestions.state, taskId: suggestions.taskId, expiresAt: suggestions.expiresAt, createdAt: suggestions.createdAt })
        .from(suggestions)
        .where(and(eq(suggestions.ownerId, ownerId), eq(suggestions.state, "open"), or(isNull(suggestions.expiresAt), gt(suggestions.expiresAt, now()))))
        .orderBy(desc(suggestions.createdAt))
        .limit(5)
    ),
  // Who turned suggestions on (preference `suggestions:<person>` = "1").
  suggestionsOn: () =>
    Effect.orDie(db.select().from(preferences).where(and(sql`${preferences.key} like 'suggestions:%'`, eq(preferences.value, "1"))).pipe(Effect.map((rows) => rows.map((r) => r.key.slice("suggestions:".length))))),
  suggestion: (id: string) => Effect.orDie(db.select().from(suggestions).where(eq(suggestions.id, id)).pipe(Effect.map(first))),
  setSuggestion: (id: string, set: { state: "started" | "hidden"; taskId?: string | null | undefined }) => Effect.orDie(db.update(suggestions).set(set).where(eq(suggestions.id, id)).pipe(Effect.asVoid)),
})
