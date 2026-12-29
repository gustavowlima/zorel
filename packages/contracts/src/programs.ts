// Programs (spec 064): any AI that speaks MCP reaching a person's artifacts with a token of its own.
// The token shows once, when it is made; only its hash is kept.
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiError, HttpApiGroup } from "effect/http-api"
import { Id, Millis, Name } from "./entities"

export const Program = Schema.Struct({
  id: Id,
  name: Schema.String,
  write: Schema.Boolean, // false: it only lists and reads
  expiresAt: Schema.NullOr(Millis), // null: until revoked
  createdAt: Millis,
  lastUsedAt: Schema.NullOr(Millis)
}).annotate({ identifier: "Program" })
export type Program = typeof Program.Type

/** `days`: how long the token lasts; null: until revoked. */
export const NewProgram = Schema.Struct({ name: Name, write: Schema.Boolean, days: Schema.NullOr(Schema.Literals([90, 365])) }).annotate({ identifier: "NewProgram" })
export type NewProgram = typeof NewProgram.Type

/** The one answer that carries the token, and the address it is for. */
export const MadeProgram = Schema.Struct({ program: Program, token: Schema.String, url: Schema.String }).annotate({ identifier: "MadeProgram" })
export type MadeProgram = typeof MadeProgram.Type

export const ProgramsGroup = HttpApiGroup.make("programs")
  .add(HttpApiEndpoint.get("list", "/api/programs", { success: Schema.Array(Program) }))
  .add(HttpApiEndpoint.post("create", "/api/programs", { payload: NewProgram, success: MadeProgram }))
  .add(HttpApiEndpoint.delete("revoke", "/api/programs/:id", { params: { id: Id }, error: HttpApiError.NotFound }))
