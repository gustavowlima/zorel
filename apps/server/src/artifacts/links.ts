// Public links (spec 044 "Public link"): a capability token (256 random bits), kept only as a hash, tied to one
// artifact and a version or "latest", view only, optional expiry and password. Every request reads the row, so a link
// is revoked at once. Only the creator or an admin makes one, and only while an admin allows links at all. Created,
// revoked and opened are audited by ids; the token is never logged or stored. Not found, revoked, expired and "links
// are off" all look the same.
import { ArtifactAccessInvalid, type ArtifactMeta, ArtifactNotFound, ArtifactSharingForbidden } from "@zorel/contracts/artifacts"
import { Context, Data, Effect, Layer } from "effect"
import { Store, type Repository } from "../db"
import { ArtifactReader, type ArtifactReaderShape, type Opened, type Principal } from "./service"
import { ArtifactStorage } from "./storage"
import type { LinkRow } from "./repo"

/** A token that opens nothing: `gone` covers missing, revoked, expired and "links are off" alike; `password` is the one distinct answer, `limited` is too many wrong passwords on this link. */
export class LinkRefused extends Data.TaggedError("LinkRefused")<{ readonly why: "gone" | "password" | "limited" }> {}

export interface LinkMeta {
  readonly id: string
  readonly artifactId: string
  readonly version: number | null
  readonly expiresAt: number | null
  readonly hasPassword: boolean
  readonly createdBy: string
  readonly createdAt: number
  readonly revokedAt: number | null
  readonly uses: number
  readonly lastUsedAt: number | null
}
export interface NewLink { readonly version?: number | undefined; readonly expiresAt?: number | undefined; readonly password?: string | undefined }
export const PUBLIC_PATH = "/api/public/artifacts/"

/** Wrong passwords counted per link: asked before the password is checked, told after a wrong one. */
export interface PasswordGate { readonly blocked: (linkId: string) => boolean; readonly failed: (linkId: string) => void }

export interface LinksShape {
  /** Whether an admin allows public links; readable by any signed-in person (the share dialog shows link creation only when true). */
  enabled(): boolean
  /** The token is in the answer once and nowhere else. */
  create(who: Principal, artifactId: string, input: NewLink): Effect.Effect<{ readonly link: LinkMeta; readonly token: string; readonly path: string }, ArtifactNotFound | ArtifactSharingForbidden | ArtifactAccessInvalid>
  list(who: Principal, artifactId: string): Effect.Effect<ReadonlyArray<LinkMeta>, ArtifactNotFound | ArtifactSharingForbidden>
  revoke(who: Principal, linkId: string): Effect.Effect<void, ArtifactNotFound | ArtifactSharingForbidden>
  /** The artifact again (no `id`), or what belongs to it and nothing else: a picture put on its board or page (its `parentId`). Not counted as an opening. */
  part(token: string, password: string | undefined, id: string | undefined, gate?: PasswordGate): Effect.Effect<{ readonly opened: Opened; readonly linkId: string }, LinkRefused>
  /** What a request with this token may read, or why not. The rate limits are counted by the route, not here. */
  open(token: string, password: string | undefined, gate?: PasswordGate): Effect.Effect<{ readonly opened: Opened; readonly linkId: string }, LinkRefused>
}
export class ArtifactLinks extends Context.Service<ArtifactLinks, LinksShape>()("ArtifactLinks") {}

const sha256 = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest("hex")
const toMeta = (r: LinkRow): LinkMeta => ({ id: r.id, artifactId: r.artifactId, version: r.version, expiresAt: r.expiresAt, hasPassword: r.passwordHash !== null, createdBy: r.createdBy, createdAt: r.createdAt, revokedAt: r.revokedAt, uses: r.uses, lastUsedAt: r.lastUsedAt })
const MIN_PASSWORD = 6

// Bun.password is the edge. A hash that cannot be made is a defect (no link without it); a stored hash that cannot be
// checked is logged and counts as a wrong password.
const hashPassword = (password: string) => Effect.orDie(Effect.tryPromise({ try: () => Bun.password.hash(password), catch: (cause) => new Error("password hash failed", { cause }) }))
const passwordMatches = (password: string, hash: string) =>
  Effect.tryPromise({ try: () => Bun.password.verify(password, hash), catch: (cause) => cause }).pipe(
    Effect.tapError((cause) => Effect.logWarning(`a link password could not be checked: ${String(cause)}`)),
    Effect.orElseSucceed(() => false)
  )

export const buildLinks = (d: { readonly store: Repository; readonly reader: ArtifactReaderShape; readonly linksOn: () => boolean }): LinksShape => {
  const mayManage = (who: Principal, meta: ArtifactMeta) => who.type === "person" && ((meta.ownerType === "person" && meta.ownerId === who.id) || who.role !== "member")
  const audit = (action: string, actorId: string, linkId: string, artifactId: string, what: string) =>
    Effect.ignore(
      d.store.addAudit({ id: crypto.randomUUID(), at: Date.now(), action, actorType: actorKind(actorId), actorId, targetType: "artifact", targetId: artifactId, targetName: "", outcome: "success", reason: null, changes: [{ field: "link", before: null, after: `${linkId}:${what}` }] })
    )
  const actorKind = (id: string) => (id.startsWith("link:") ? "api" : "user")
  const manage = (p: Principal, artifactId: string) =>
    Effect.gen(function* () {
      const meta = yield* d.reader.get(p, artifactId) // view first: not allowed is not-found
      if (!mayManage(p, meta)) return yield* Effect.fail(new ArtifactSharingForbidden())
      return meta
    })

  const gone = new LinkRefused({ why: "gone" })
  /** The link a token names, once every check passed. */
  const linkOf = (token: string, password: string | undefined, gate?: PasswordGate) =>
    Effect.gen(function* () {
      const row = token.length > 0 && token.length <= 128 ? yield* d.store.linkByHash(sha256(token)) : undefined
      if (!row || row.revokedAt !== null || (row.expiresAt !== null && row.expiresAt <= Date.now()) || !d.linksOn()) return yield* Effect.fail(gone)
      if (row.passwordHash !== null) {
        if (gate?.blocked(row.id)) return yield* Effect.fail(new LinkRefused({ why: "limited" }))
        if (password === undefined) return yield* Effect.fail(new LinkRefused({ why: "password" })) // asking what is needed is not a guess
        if (!(yield* passwordMatches(password, row.passwordHash))) {
          gate?.failed(row.id)
          return yield* Effect.fail(new LinkRefused({ why: "password" }))
        }
      }
      return row
    })

  return {
    enabled: d.linksOn,
    create: (p, artifactId, input) =>
      Effect.gen(function* () {
        const meta = yield* manage(p, artifactId)
        if (!d.linksOn()) return yield* Effect.fail(new ArtifactSharingForbidden())
        if (input.version !== undefined) {
          if (meta.source !== "own") return yield* Effect.fail(new ArtifactAccessInvalid({ message: "only a saved version can be named" }))
          yield* Effect.catchTag(d.reader.version(p, artifactId, input.version), "artifact.not_found", () => Effect.fail(new ArtifactAccessInvalid({ message: "that version does not exist" })))
        }
        if (input.expiresAt !== undefined && input.expiresAt <= Date.now()) return yield* Effect.fail(new ArtifactAccessInvalid({ message: "the expiry is in the past" }))
        if (input.password !== undefined && input.password.length < MIN_PASSWORD) return yield* Effect.fail(new ArtifactAccessInvalid({ message: "the password is too short" }))
        const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url")
        const row = {
          id: crypto.randomUUID(), artifactId, tokenHash: sha256(token), version: input.version ?? null,
          passwordHash: input.password !== undefined ? yield* hashPassword(input.password!) : null,
          expiresAt: input.expiresAt ?? null, createdBy: p.id, createdAt: Date.now(), revokedAt: null, uses: 0, lastUsedAt: null
        } satisfies LinkRow
        yield* d.store.insertLink(row)
        yield* audit("artifact.link_created", p.id, row.id, artifactId, input.version === undefined ? "latest" : `v${input.version}`)
        return { link: toMeta(row), token, path: `${PUBLIC_PATH}${token}` }
      }),
    list: (p, artifactId) => Effect.flatMap(manage(p, artifactId), () => Effect.map(d.store.linksOf(artifactId), (rows) => rows.map(toMeta))),
    revoke: (p, linkId) =>
      Effect.gen(function* () {
        const row = yield* d.store.link(linkId)
        if (!row) return yield* Effect.fail(new ArtifactNotFound())
        yield* manage(p, row.artifactId)
        yield* d.store.revokeLink(linkId, Date.now())
        yield* audit("artifact.link_revoked", p.id, linkId, row.artifactId, "revoked")
      }),
    open: (token, password, gate) =>
      Effect.gen(function* () {
        const row = yield* linkOf(token, password, gate)
        const opened = yield* Effect.mapError(d.reader.openShared(row.artifactId, row.version ?? undefined), () => gone)
        yield* d.store.countLinkUse(row.id, Date.now())
        yield* audit("artifact.link_opened", `link:${row.id}`, row.id, row.artifactId, "opened")
        return { opened, linkId: row.id }
      }),
    part: (token, password, id, gate) =>
      Effect.gen(function* () {
        const row = yield* linkOf(token, password, gate)
        const opened = yield* Effect.mapError(id === undefined ? d.reader.openShared(row.artifactId, row.version ?? undefined) : d.reader.openShared(id), () => gone)
        if (id !== undefined && opened.meta.parentId !== row.artifactId) return yield* Effect.fail(gone)
        return { opened, linkId: row.id }
      })
  }
}

export const ArtifactLinksLive = Layer.effect(
  ArtifactLinks,
  Effect.gen(function* () {
    const store = yield* Store
    const reader = yield* ArtifactReader
    const storage = yield* ArtifactStorage
    return buildLinks({ store, reader, linksOn: storage.publicLinks })
  })
)
