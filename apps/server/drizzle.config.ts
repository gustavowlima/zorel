import { defineConfig } from "drizzle-kit"

export default defineConfig({
  dialect: "sqlite",
  schema: "./src/schema.ts", // re-exports the ./src/schema/ folder (pointing at the folder too would count each table twice)
  out: "./drizzle"
})
