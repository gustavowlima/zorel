// Programs (spec 064): the tokens with which any AI that speaks MCP reaches the person's artifacts.
import { MadeProgram, type NewProgram, Program } from "@zorel/contracts"
import { Schema } from "effect"
import type { Client } from "../client"

export const programsApi = (client: Client) => ({
  list: () => client.get("/api/programs", Schema.Array(Program)),
  /** The answer holds the token: the only time it is shown. */
  create: (program: NewProgram) => client.post("/api/programs", program, MadeProgram),
  revoke: (id: string) => client.remove(`/api/programs/${encodeURIComponent(id)}`)
})
