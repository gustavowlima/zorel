// A service may be connected more than once, one account each: every account is a connector of its own (its key or
// sign-in, its access, its grants), told apart by its name: "GitHub", then "GitHub · Work". The agents read the account
// in the names of its tools (GitHub_Work__create_issue).
const BETWEEN = " · "

/** The name of one account of a service: "GitHub · Work". */
export const accountName = (service: string, account: string) => `${service}${BETWEEN}${account.trim()}`
// The service a connector's name says: "GitHub" for "GitHub · Work"; a name with no account is the service itself.
const serviceOf = (name: string) => name.split(BETWEEN)[0]!

// An agent writes "GitHub Work" or "github-work" for "GitHub · Work": only letters and digits count.
const plain = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() || name.trim().toLowerCase()

/** The address in what an agent asked for, when the person gave it an MCP server by its URL: such a connector has whatever name they choose. */
export const addressIn = (asked: string): string | undefined => /https?:\/\/[^\s"'`<>(),]+/i.exec(asked)?.[0]
const sameAddress = (a: string, b: string) => a.toLowerCase().replace(/\/+$/, "") === b.toLowerCase().replace(/\/+$/, "")

/** The connectors a name asks for: the ones at that address; the one called that; else every account of the service it names. */
export function connectorsNamed<S extends { readonly name: string; readonly url?: string }>(servers: ReadonlyArray<S>, asked: string): ReadonlyArray<S> {
  const at = addressIn(asked)
  const there = at ? servers.filter((s) => s.url && sameAddress(s.url, at)) : []
  if (there.length > 0) return there
  const want = plain(asked)
  const exact = servers.filter((s) => s.name.toLowerCase() === asked.trim().toLowerCase())
  if (exact.length > 0) return exact
  const called = servers.filter((s) => plain(s.name) === want)
  return called.length > 0 ? called : servers.filter((s) => plain(serviceOf(s.name)) === want)
}

/** Connectors that share a name, each told by whose it is ("GitHub · personal", "GitHub · team"): the team can't see that a person has one of that name too. */
export function tellApart<S extends { readonly name: string; readonly ownerId: string | null; readonly projectId: string | null }>(servers: ReadonlyArray<S>): ReadonlyArray<S> {
  const taken = new Set(servers.map((s) => plain(s.name)))
  return servers.map((s) => {
    if (servers.filter((x) => plain(x.name) === plain(s.name)).length < 2) return s
    const whose = accountName(s.name, s.ownerId ? "personal" : s.projectId ? "project" : "team")
    let name = whose
    for (let n = 2; taken.has(plain(name)); n++) name = `${whose} ${n}`
    taken.add(plain(name))
    return { ...s, name }
  })
}
