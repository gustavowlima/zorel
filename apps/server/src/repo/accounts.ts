import type { AccountUsage } from "@zorel/contracts"
import { and, asc, eq } from "drizzle-orm"
import { Effect } from "effect"
import { agents, chats, providerAccounts } from "../schema.ts"
import { now, defined, type AccountRow } from "./shared.ts"
import type { Core } from "./core.ts"

export const accountsRepo = ({ db, first }: Core) => ({
  // ---------- provider accounts ----------
  accounts: () => Effect.orDie(db.select().from(providerAccounts).orderBy(asc(providerAccounts.createdAt))),
  account: (id: string) => Effect.orDie(db.select().from(providerAccounts).where(eq(providerAccounts.id, id)).pipe(Effect.map(first))),
  // Creates it only if missing (default accounts are seeded on every boot).
  ensureAccount: (a: Omit<AccountRow, "createdAt" | "limitedUntil" | "usage">) =>
    Effect.orDie(db.insert(providerAccounts).values({ ...a, createdAt: now() }).onConflictDoNothing().pipe(Effect.asVoid)),
  updateAccount: (id: string, set: { label?: string; identity?: string | null; limitedUntil?: number | null; usage?: AccountUsage | null }) =>
    Effect.orDie(db.update(providerAccounts).set(defined(set)).where(eq(providerAccounts.id, id)).returning().pipe(Effect.map(first))),
  removeAccount: (id: string) =>
    Effect.orDie(
      db.transaction((tx) =>
        Effect.gen(function* () {
          // Agents and chats that used it fall back to the provider's default account.
          yield* tx.update(agents).set({ accountId: null }).where(eq(agents.accountId, id))
          yield* tx.update(chats).set({ accountId: null }).where(eq(chats.accountId, id))
          yield* tx.delete(providerAccounts).where(eq(providerAccounts.id, id))
        })
      )
    )
})
