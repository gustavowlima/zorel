// Live editing (spec 045): the binary socket of an artifact and what each participant shows the others. The messages
// themselves are plain `y-protocols` (sync and awareness); only the awareness state has a shape of our own.
import { Schema } from "effect"
import { Id } from "./entities.ts"

/** The socket path: binary frames, one room per artifact. */
export const livePath = (artifactId: string) => `/api/live/${artifactId}`

/** What a participant shows (a person's caret, an agent working). `cursor` and `selection` are the kind's own shape. */
export const Awareness = Schema.Struct({
  kind: Schema.Literals(["person", "agent"]),
  id: Id,
  name: Schema.String,
  hue: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 360 })),
  cursor: Schema.optionalKey(Schema.Unknown),
  selection: Schema.optionalKey(Schema.Unknown),
  working: Schema.optionalKey(Schema.Struct({ target: Schema.String, action: Schema.String, since: Schema.Number }))
}).annotate({ identifier: "Awareness" })
export type Awareness = typeof Awareness.Type
