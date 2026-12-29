// The programs a person let reach their artifacts (spec 064): one token each, made and revoked in Settings › Integration. A
// token is 256 random bits, shown once and kept as a hash. It opens /mcp and nothing else: it is no session (auth.ts).
import { Api, type Program } from "@zorel/contracts"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { Actor, People } from "#server/access/access"
import { Actions, Audit } from "#server/access/audit"
import { Store, type Repository } from "#server/db"
import type { ProgramRow } from "#server/repo/programs"

const PREFIX = "zorel_mcp_"
const DAY_MS = 86_400_000
const SEEN_EVERY_MS = 60_000
export const sha256 = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest("hex")
export const randomToken = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url")
/** Where people reach this server, and where programs do: the same, unless /mcp has a public name of its own (main.ts sets both). */
export const publicOrigin = () => process.env.ZOREL_ORIGIN ?? ""
export const programOrigin = () => process.env.ZOREL_MCP_ORIGIN ?? publicOrigin()

const viewOf = ({ id, name, write, expiresAt, createdAt, lastUsedAt }: ProgramRow): Program => ({ id, name, write, expiresAt, createdAt, lastUsedAt })

/** A program at work: its row, and the person it acts for with the role they have now. */
export interface ActiveProgram { readonly row: ProgramRow; readonly who: { readonly type: "person"; readonly id: string; readonly role: "owner" | "admin" | "member" } }

/** Still good: not expired, and its person is still on the team. Asked at every request, so revoking counts at once. */
const active = (row: ProgramRow | undefined) =>
  Effect.gen(function* () {
    if (!row || (row.expiresAt !== null && row.expiresAt <= Date.now())) return undefined
    const role = (yield* People).role?.(row.personId)
    return role && ({ row, who: { type: "person", id: row.personId, role } } satisfies ActiveProgram)
  })

export const programById = (store: Repository, id: string) => Effect.flatMap(store.program(id), active)

export const programOf = (store: Repository, authorization: string | undefined) =>
  Effect.gen(function* () {
    const token = /^Bearer (zorel_mcp_[\w-]{43})$/i.exec(authorization ?? "")?.[1]
    const found = token ? yield* Effect.flatMap(store.programByHash(sha256(token)), active) : undefined
    if (found && Date.now() - (found.row.lastUsedAt ?? 0) > SEEN_EVERY_MS) yield* store.touchProgram(found.row.id, Date.now())
    return found
  })

export const ProgramsRoutes = HttpApiBuilder.group(Api, "programs", (h) =>
  Effect.gen(function* () {
    const store = yield* Store
    const audit = yield* Audit
    return h
      .handle("list", () => Effect.flatMap(Actor, (me) => Effect.map(store.programsOf(me.id), (rows) => rows.map(viewOf))))
      .handle("create", ({ payload: { name, write, days } }) =>
        Effect.gen(function* () {
          const me = yield* Actor
          const token = `${PREFIX}${randomToken()}`
          const at = Date.now()
          const row: ProgramRow = { id: crypto.randomUUID(), personId: me.id, name, tokenHash: sha256(token), write, expiresAt: days === null ? null : at + days * DAY_MS, createdAt: at, lastUsedAt: null }
          yield* store.addProgram(row)
          yield* audit.record(Actions.programCreated, { target: row, actor: { type: "user", id: me.id }, after: { write, days } })
          return { program: viewOf(row), token, url: `${programOrigin()}/mcp` }
        })
      )
      .handle("revoke", ({ params }) =>
        Effect.gen(function* () {
          const me = yield* Actor
          const gone = yield* store.removeProgram(params.id, me.id)
          if (!gone) return yield* new HttpApiError.NotFound()
          yield* audit.record(Actions.programRevoked, { target: gone, actor: { type: "user", id: me.id } })
        })
      )
  })
)
