import { expect, test } from "bun:test"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"

// A connector belongs to the team or to one person (`ownerId`). Every lookup that serves a person goes through the scoped
// repo calls (`mcpServersOf`, `mcpServerOf`, `mcpServersFor`) or `Connections`; this test fails when a new file reaches
// the table or the unscoped lookup without being listed here, so forgetting the owner is a red test, not a leak.

const SRC = import.meta.dir

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : sources(path)
    return name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.endsWith(".d.ts") ? [path] : []
  })
}
const files = sources(SRC).map((path) => ({ file: relative(SRC, path), text: readFileSync(path, "utf8") }))
const using = (pattern: RegExp) => files.filter(({ text }) => pattern.test(text)).map(({ file }) => file).sort()

/** Files that may read every connector, whoever owns it, and why. */
const UNSCOPED: Record<string, string> = {
  "repo/mcp.ts": "defines the unscoped lookups",
  "connectors/connections.ts": "revoking a person's sign-ins on every connector when they leave",
  "secrets.ts": "preloads every connector's secrets at boot, before any person asks",
  "storage/bundle.ts": "import dedupes by name across the whole team's connectors; export lists only the team's (ownerId null)",
  "http/routes.ts": "an OAuth return finds the connector by its callback url; it signs in the person who started it, not the owner",
  "http/settings.ts": "the process list names each connector's process for an admin; a personal one shows as 'Personal connector'",
  "main.ts": "a person who leaves has their open connections to every connector closed, the team's included",
  "http/projects.ts": "removing a project cleans up the connectors bound to it, whoever owns them"
}

test("only the listed files read connectors without a person (unscopedMcpServer / unscopedMcpServers)", () => {
  expect(using(/\bunscopedMcpServers?\b/)).toEqual(Object.keys(UNSCOPED).sort())
})

test("the connectors table is touched only by the repository and the schema", () => {
  const importsTable = /import\s*(?:type\s*)?\{[^}]*\bmcpServers\b[^}]*\}\s*from\s*["'](?:(?:\.\.?\/)+|#server\/)schema["']/
  expect(using(importsTable).filter((file) => !file.startsWith("repo/") && file !== "schema.ts")).toEqual([])
})
