import { expect, test } from "bun:test"
import { accountName, addressIn, connectorsNamed, tellApart } from "./connector-name"

test("a name asks for the connector called that, else for every account of the service", () => {
  const work = { name: accountName("GitHub", " Work ") }
  const home = { name: accountName("GitHub", "Home") }
  const main = { name: "GitHub" }
  expect(work.name).toBe("GitHub · Work")
  expect(connectorsNamed([work, main], "github")).toEqual([main])
  expect(connectorsNamed([work, home], "GitHub")).toEqual([work, home])
  expect(connectorsNamed([work, home], "github · home")).toEqual([home])
  expect(connectorsNamed([work], "Linear")).toEqual([])
  // However an agent writes it; what is written the same way comes first.
  for (const asked of ["GitHub Work", "github-work", "GitHub (Work)", "GitHub_Work"]) expect(connectorsNamed([main, home, work], asked)).toEqual([work])
  const typed = { name: "GitHub Work" }
  expect(connectorsNamed([work, typed], "github work")).toEqual([typed])
  expect(connectorsNamed([main, { name: "GitHub" }], "GitHub")).toHaveLength(2) // two of one name: neither is picked
  expect(connectorsNamed([{ name: "★" }, { name: "☂" }], "☂")).toEqual([{ name: "☂" }])
})

test("an address asks for the connector at it, whatever its name", () => {
  const demo = { name: "Demo", url: "https://demo.acme.com/mcp" }
  const servers = [{ name: "GitHub", url: "https://api.github.com/mcp/" }, demo, { name: "Local", url: "" }]
  for (const asked of ["https://demo.acme.com/mcp", "HTTPS://demo.acme.com/mcp/", "the MCP at (https://demo.acme.com/mcp)"]) expect(connectorsNamed(servers, asked)).toEqual([demo])
  expect(connectorsNamed(servers, "https://demo.acme.com/other")).toEqual([])
  expect(addressIn("Notion")).toBeUndefined()
})

test("connectors that share a name say whose each is; the others keep theirs", () => {
  const s = (name: string, ownerId: string | null = null, projectId: string | null = null) => ({ name, ownerId, projectId })
  const names = (...servers: ReturnType<typeof s>[]) => tellApart(servers).map((x) => x.name)
  expect(names(s("GitHub", "ana"), s("github"), s("Linear"))).toEqual(["GitHub · personal", "github · team", "Linear"])
  expect(names(s("GitHub"), s("GitHub", null, "p1"), s("GitHub"))).toEqual(["GitHub · team", "GitHub · project", "GitHub · team 2"])
  expect(names(s("GitHub"), s("GitHub", "ana"), s("GitHub · team"))).toEqual(["GitHub · team 2", "GitHub · personal", "GitHub · team"])
  expect(names(s("GitHub"), s("GitHub · Work"))).toEqual(["GitHub", "GitHub · Work"])
})
