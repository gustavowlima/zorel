// The sections of part B against a fake engine and a fake shell: what each shows in its states, and what a click sends.
import { setLocale, t } from "@zorel/i18n"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter } from "react-router"
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest"

const fake = vi.hoisted(() => {
  const calls = vi.fn()
  const answer: Record<string, unknown> = {}
  // Every settingsB call is recorded as `name(args)`; its answer comes from `answer[name]` (a function or a value).
  const settingsB = new Proxy({}, {
    get: (_, name: string) => (...args: unknown[]) => {
      calls(name, ...args)
      // A watcher answers with its stop function, not a promise.
      if (name === "watchStatus") return () => {}
      const a = answer[name]
      const value = typeof a === "function" ? (a as (...x: unknown[]) => unknown)(...args) : a
      return value instanceof Promise ? value : value === undefined && !(name in answer) ? Promise.reject(new Error(`no answer for ${name}`)) : Promise.resolve(value)
    }
  })
  return { calls, answer, settingsB }
})

vi.mock("../../../engine", () => ({
  engine: {
    settingsB: fake.settingsB,
    whatsapp: fake.settingsB,
    settings: { preferences: () => (fake.settingsB as unknown as { preferences: () => Promise<unknown> }).preferences(), models: () => Promise.resolve([]), accounts: () => Promise.resolve([]) },
    agents: { list: () => Promise.resolve([]) },
    composer: { models: () => Promise.resolve([]), accounts: () => Promise.resolve([]) },
    changes: () => () => {}
  }
}))
vi.mock("./shell", () => ({
  shell: {
    openUrl: vi.fn(),
    engineOrigin: () => Promise.resolve("http://team.test"),
    teamDevice: vi.fn(() => Promise.resolve(null)),
    isTeamServer: vi.fn(() => Promise.resolve(false)),
    teamPairing: vi.fn(),
    checkServer: vi.fn(() => Promise.resolve("verified")),
    pairServer: vi.fn(() => Promise.resolve({ ok: true })),
    readFile: () => Promise.resolve("---\nname: x\n---\n# Steps"),
    copy: vi.fn()
  }
}))
vi.mock("../shell", () => ({ shell: { openExternal: vi.fn() } }))

import Backups from "./backups"
import Connectors from "./connectors"
import { CATALOG, catalogBody } from "./rules/connectors"
import Phone from "./phone"
import Places from "./places"
import Processes from "./processes"
import Skills from "./skills"
import Team from "./team"
import { shell } from "./shell"
import { paths } from "../../../shell/navigation"

beforeAll(() => setLocale("en"))
beforeEach(() => {
  fake.calls.mockClear()
  for (const k of Object.keys(fake.answer)) delete fake.answer[k]
})
afterEach(cleanup)

const view = (node: React.ReactNode) => render(<MemoryRouter>{node}</MemoryRouter>)
const called = (name: string) => fake.calls.mock.calls.filter((c) => c[0] === name).map((c) => c.slice(1))
const click = (el: HTMLElement) => fireEvent.click(el)

test("Phone: the person's devices, this computer's own row, and Disconnect asks first", async () => {
  fake.answer.devices = { devices: [{ id: "ip", personId: "bia", name: "iPhone de Bia", kind: "phone", createdAt: 1_700_000_000_000 }] }
  fake.answer.revokeDevice = null
  view(<Phone />)
  expect(await screen.findByText("iPhone de Bia")).toBeTruthy()
  click(screen.getByRole("button", { name: "Disconnect iPhone de Bia" }))
  expect(await screen.findByText("Disconnect iPhone de Bia?")).toBeTruthy()
  expect(called("revokeDevice")).toEqual([]) // nothing is sent before the confirmation
  click(screen.getAllByRole("button", { name: "Disconnect" }).at(-1)!)
  await waitFor(() => expect(called("revokeDevice")).toEqual([["ip", true]])) // desktop mode: this computer's own phone link
})

test("Phone: no phone yet says so; a list that cannot be read says so", async () => {
  fake.answer.devices = { devices: [] }
  view(<Phone />)
  expect(await screen.findByText("No phone connected yet.")).toBeTruthy()
  cleanup()
  fake.answer.devices = () => Promise.reject(new Error("down"))
  view(<Phone />)
  expect(await screen.findByText("Couldn't read this")).toBeTruthy()
})

test("Phone: Connect new device asks the name, then shows the QR; no address says what is missing", async () => {
  fake.answer.devices = { devices: [] }
  fake.answer.phonePairing = { code: "K7Q4-M2XB-9TRD", expiresAt: Date.now() + 600_000, qr: JSON.stringify({ v: 1, url: "http://192.168.0.3:4318/s/abc", code: "K7Q4-M2XB-9TRD" }) }
  view(<Phone />)
  await screen.findByText("No phone connected yet.")
  click(screen.getByRole("button", { name: /Connect new device/ }))
  fireEvent.change(await screen.findByLabelText("Device name"), { target: { value: "Work phone" } })
  click(screen.getByRole("button", { name: "Continue" }))
  expect(await screen.findByTestId("phone-qr")).toBeTruthy()
  expect(called("phonePairing")).toEqual([["Work phone"]])
  click(screen.getByRole("button", { name: "Phone can't scan? Type the code" }))
  expect(await screen.findByText("K7Q4-M2XB-9TRD")).toBeTruthy()
})

test("Phone: a computer with no network address says what is missing", async () => {
  fake.answer.devices = { devices: [] }
  fake.answer.phonePairing = () => Promise.reject(Object.assign(new Error("409"), { body: { error: "no_network" } }))
  view(<Phone />)
  await screen.findByText("No phone connected yet.")
  click(screen.getByRole("button", { name: /Connect new device/ }))
  click(await screen.findByRole("button", { name: "Continue" }))
  expect(await screen.findByText(/needs an internet address/)).toBeTruthy()
})

const skill = (id: string, title: string, state: string) => ({ id, kind: "skill", title, text: `Steps for ${title}`, state, scope: "user", origin: "manual", chatId: null, agents: [], createdAt: 1, confirmedAt: 1 })

test("Skills: archived ones fold into one line until Show; a Zorel skill opens for editing and Save sends the change", async () => {
  fake.answer.memories = [skill("m1", "Write tests", "active"), skill("m2", "Old recipe", "forgotten")]
  fake.answer.fileSkills = []
  fake.answer.chats = []
  fake.answer.projects = []
  fake.answer.skillVersions = []
  fake.answer.patchSkill = skill("m1", "Write better tests", "active")
  fake.answer.preferences = { nativeSkills: false }
  view(<Skills />)
  expect(await screen.findByTestId("skill-m1")).toBeTruthy()
  expect(screen.queryByTestId("skill-m2")).toBeNull()
  click(screen.getByTestId("skills-archived-toggle"))
  expect(await screen.findByTestId("skill-m2")).toBeTruthy()
  click(screen.getByTestId("skill-m1"))
  click(await screen.findByTestId("skill-edit"))
  fireEvent.change(await screen.findByLabelText("Title"), { target: { value: "Write better tests" } })
  click(screen.getByTestId("skill-save"))
  await waitFor(() => expect(called("patchSkill")).toEqual([["m1", { title: "Write better tests", text: "Steps for Write tests" }]]))
})

test("Skills: the computer's skills fold by source (one summary line each) until the source is opened", async () => {
  const file = (name: string, source: string, enabled: boolean) => ({ path: `/skills/${name}/SKILL.md`, name, description: `About ${name}`, source, enabled, agents: [] })
  fake.answer.memories = []
  fake.answer.fileSkills = [file("ai-sdk", "claude", false), file("analyze-logs", "claude", true), file("deploy", "plugin", false)]
  fake.answer.chats = []
  fake.answer.projects = []
  fake.answer.preferences = { nativeSkills: false }
  view(<Skills />)
  expect(await screen.findByTestId("skill-source-claude")).toBeTruthy()
  expect(screen.getByTestId("skill-source-plugin")).toBeTruthy()
  expect(screen.queryByTestId("file-skill-row-/skills/ai-sdk/SKILL.md")).toBeNull()
  click(within(screen.getByTestId("skill-source-claude")).getByRole("button", { expanded: false }))
  expect(await screen.findByTestId("file-skill-row-/skills/ai-sdk/SKILL.md")).toBeTruthy()
  expect(screen.queryByTestId("file-skill-row-/skills/deploy/SKILL.md")).toBeNull()
})

test("Processes: a list that cannot be read offers Try again; a shell and a server can be closed and stopped", async () => {
  fake.answer.processes = () => Promise.reject(new Error("down"))
  fake.answer.processHistory = []
  fake.answer.chats = []
  fake.answer.projects = []
  view(<Processes />)
  expect(await screen.findByText("Couldn't read this")).toBeTruthy()
  cleanup()
  fake.answer.processes = {
    connections: [],
    sessions: [],
    servers: [{ chatIds: ["c1"], command: "bun dev", cpu: 1, folder: "/app", memory: 1, nested: false, pid: 42, ports: [5173], projectId: null }],
    terminals: [{ busy: true, chatId: "c1", cpu: 0, id: "t1", label: null, memory: 0, n: 1 }],
    usage: { cores: 8, cpu: 1, memory: 1, parts: [], totalMemory: 2 }
  }
  fake.answer.stopServer = null
  fake.answer.closeTerminal = null
  view(<Processes />)
  expect(await screen.findByTestId("process-open-server-42")).toBeTruthy() // a server opens its page from its name
  click(screen.getByTestId("stop-42"))
  click(screen.getByTestId("close-terminal-t1"))
  await waitFor(() => expect(called("stopServer")).toEqual([[42]]))
  expect(called("closeTerminal")).toEqual([["c1", "t1"]])
})

test("Connectors: a list that failed offers Try again; Playwright connects as a command and is tested at once", async () => {
  fake.answer.signedIn = { signedIn: [], refused: [], accounts: {} }
  fake.answer.google = { configured: false, connected: false, email: null }
  fake.answer.servers = () => Promise.reject(new Error("down"))
  view(<Connectors />)
  expect(await screen.findByText("Couldn't read this")).toBeTruthy()
  expect(screen.queryByTestId("conn-add-playwright")).toBeNull() // nothing reads as not connected before the answer
  cleanup()
  fake.answer.servers = []
  fake.answer.addServer = { id: "s9" }
  fake.answer.testServer = { tools: [{ name: "browser_click", description: "Click", cls: "write" }], error: null }
  view(<Connectors />)
  click(await screen.findByTestId("conn-explore"))
  click(await screen.findByTestId("conn-all-dev")) // Playwright sits past the first rows of its category
  click(await screen.findByTestId("conn-add-playwright"))
  await waitFor(() => expect(called("addServer")[0]?.[0]).toMatchObject({ command: "npx", args: ["-y", "@playwright/mcp@latest"], mode: "approve", auth: "none", projectId: null }))
  await waitFor(() => expect(called("testServer")).toEqual([["s9"]]))
})

test("Connectors: the catalog is on the page by category, folds its tail into one card, and a search shows every match", async () => {
  fake.answer.signedIn = { signedIn: [], refused: [], accounts: {} }
  fake.answer.google = { configured: false, connected: false, email: null }
  fake.answer.servers = []
  view(<Connectors />)
  click(await screen.findByTestId("conn-explore"))
  expect(await screen.findByRole("region", { name: "Development" })).toBeTruthy()
  expect(screen.getByTestId("conn-add-github")).toBeTruthy()
  expect(screen.queryByTestId("conn-add-playwright")).toBeNull() // the seventh of seven: behind the last card
  click(screen.getByTestId("conn-all-dev"))
  expect(screen.getByTestId("conn-add-playwright")).toBeTruthy()
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "linear" } })
  expect(await screen.findByTestId("conn-add-linear")).toBeTruthy()
  expect(screen.queryByTestId("conn-add-github")).toBeNull()
})

test("Connectors: a row opens the connector's page with prompts and how it connects; Connect works from there", async () => {
  fake.answer.signedIn = { signedIn: [], refused: [], accounts: {} }
  fake.answer.google = { configured: false, connected: false, email: null }
  fake.answer.servers = []
  fake.answer.addServer = { id: "s2" }
  fake.answer.testServer = { tools: [], error: null }
  view(<Connectors />)
  click(await screen.findByTestId("conn-explore"))
  click(await screen.findByTestId("conn-all-dev"))
  click(await screen.findByTestId("conn-open-context7"))
  const page = await screen.findByTestId("conn-page-context7")
  expect(within(page).getByText("What is the current API for virtualized lists in this framework?")).toBeTruthy()
  expect(within(page).getByText(/needs no sign-in and no key/)).toBeTruthy()
  expect(within(page).getByText("Upstash")).toBeTruthy()
  click(within(page).getByTestId("conn-add-context7"))
  await waitFor(() => expect(called("addServer")[0]?.[0]).toMatchObject({ name: "Context7", auth: "none" }))
})

test("Connectors: an OAuth connector opens the provider's page and waits for the sign-in", async () => {
  fake.answer.signedIn = { signedIn: [], refused: [], accounts: {} }
  fake.answer.google = { configured: false, connected: false, email: null }
  fake.answer.servers = []
  fake.answer.addServer = { id: "s1" }
  fake.answer.signInServer = { authorizeUrl: "https://auth.test/x" }
  view(<Connectors />)
  click(await screen.findByTestId("conn-explore"))
  click(await screen.findByTestId("conn-add-linear"))
  await waitFor(() => expect(shell.openUrl).toHaveBeenCalledWith("https://auth.test/x"))
})

test("Connectors: what an agent asked for opens ready: an address in the custom form, a service of the store on its page", async () => {
  fake.answer.signedIn = { signedIn: [], refused: [], accounts: {} }
  fake.answer.google = { configured: false, connected: false, email: null }
  fake.answer.servers = []
  fake.answer.addServer = { id: "s1" }
  fake.answer.signInServer = { authorizeUrl: "https://auth.test/demo" }
  const at = (service: string) => render(<MemoryRouter initialEntries={[paths.connect(service)]}><Connectors /></MemoryRouter>)
  at("https://demo.acme.com/mcp")
  expect(((await screen.findByLabelText("Name")) as HTMLInputElement).value).toBe("demo.acme.com")
  click(screen.getByTestId("mcp-create"))
  await waitFor(() => expect(shell.openUrl).toHaveBeenCalledWith("https://auth.test/demo"))
  expect(called("addServer")[0]?.[0]).toMatchObject({ name: "demo.acme.com", url: "https://demo.acme.com/mcp", auth: "oauth" })
  expect(called("signInServer")).toEqual([["s1"]])
  expect(screen.queryByTestId("mcp-create")).toBeNull()
  cleanup()
  at("linear")
  expect(await screen.findByText(t("connectors.about.linear"))).toBeTruthy()
  expect(screen.queryByTestId("mcp-create")).toBeNull()
})

test("Connectors: a custom one refuses half an address, and a pasted .env fills a row per line", async () => {
  fake.answer.signedIn = { signedIn: [], refused: [], accounts: {} }
  fake.answer.google = { configured: false, connected: false, email: null }
  fake.answer.servers = []
  fake.answer.addServer = { id: "s1" }
  fake.answer.testServer = { tools: [], error: null }
  render(<MemoryRouter initialEntries={[paths.connect("docs")]}><Connectors /></MemoryRouter>)
  fireEvent.change(await screen.findByLabelText("Address"), { target: { value: "docs.test/mcp" } })
  click(screen.getByTestId("mcp-create"))
  expect(await screen.findByText(/starting with https/)).toBeTruthy()
  expect(called("addServer")).toEqual([])
  fireEvent.change(screen.getByLabelText("Address"), { target: { value: "https://docs.test/mcp" } })
  click(screen.getByRole("radio", { name: "Key" }))
  expect(((await screen.findByLabelText("Name 1")) as HTMLInputElement).value).toBe("Authorization")
  fireEvent.paste(screen.getByLabelText("Name 1"), { clipboardData: { getData: () => "# keys\nA=1\nB=x=y\n" } })
  expect((screen.getByLabelText("Value 2") as HTMLInputElement).value).toBe("x=y")
  click(screen.getByTestId("mcp-create"))
  await waitFor(() => expect(called("addServer")[0]?.[0]).toMatchObject({ url: "https://docs.test/mcp", env: { A: "1", B: "x=y" } }))
})

test("Connectors: a sign-in that fails to start says so", async () => {
  fake.answer.signedIn = { signedIn: [], refused: [], accounts: {} }
  fake.answer.google = { configured: false, connected: false, email: null }
  fake.answer.servers = []
  fake.answer.addServer = { id: "s1" }
  fake.answer.signInServer = () => Promise.reject(new Error("down"))
  vi.spyOn(console, "error").mockImplementation(() => {})
  view(<Connectors />)
  click(await screen.findByTestId("conn-explore"))
  click(await screen.findByTestId("conn-add-linear"))
  expect(await screen.findByText(t("connectors.failed"))).toBeTruthy()
})

test("Connectors: with Zorel's own Google client, the person can still type theirs", async () => {
  fake.answer.signedIn = { signedIn: [], refused: [], accounts: {} }
  fake.answer.google = { configured: true, connected: false, email: null }
  fake.answer.servers = []
  fake.answer.googleClient = { configured: true, clientId: "zorel", redirectUri: "x", fromEnv: true, cloud: false, team: false, canEdit: true }
  view(<Connectors />)
  click(await screen.findByTestId("conn-explore"))
  click(await screen.findByTestId("conn-open-google-calendar"))
  click(await screen.findByTestId("google-client"))
  const id = (await screen.findByLabelText(t("google.clientId"))) as HTMLInputElement
  expect([id.value, id.disabled]).toEqual(["", false])
  expect(screen.getByText(t("google.setupLedeOwn"))).toBeTruthy()
})

test("Team: an admin changes roles and invites; a member sees only the people", async () => {
  const members = [{ userId: "me", name: "Bia", role: "admin", since: 1 }, { userId: "ana", name: "Ana", role: "member", since: 2 }]
  fake.answer.team = { me: { id: "me", role: "admin" }, name: null, members, invitations: [{ id: "i1", role: "member", email: "ana@x.test", expiresAt: 1 }] }
  fake.answer.devices = { devices: [] }
  fake.answer.invite = { code: "ABCD-EFGH-JKMN", link: "zorel://pair?x" }
  view(<Team />)
  expect(await screen.findByText("Bia (you)")).toBeTruthy()
  expect(screen.getByRole("button", { name: "Actions for Ana" })).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Actions for Bia" })).toBeNull() // not myself
  click(screen.getByTestId("invite-open"))
  const make = screen.getByTestId("invite-make") as HTMLButtonElement
  expect(make.disabled).toBe(true) // no e-mail yet
  fireEvent.change(screen.getByLabelText("Their e-mail"), { target: { value: "bia@x" } })
  expect(make.disabled).toBe(true) // not an address
  fireEvent.change(screen.getByLabelText("Their e-mail"), { target: { value: "Dan@X.test" } })
  click(make)
  expect(await screen.findByText("ABCD-EFGH-JKMN")).toBeTruthy()
  expect(called("invite")).toEqual([["member", "Dan@X.test"]])
  expect(screen.getByRole("dialog", { name: "Invite for Dan@X.test" })).toBeTruthy()
  expect(screen.getByText("zorel://pair?x")).toBeTruthy()
  cleanup()
  fake.answer.team = { me: { id: "ana", role: "member" }, name: null, members, invitations: [] }
  view(<Team />)
  await screen.findByText("Bia")
  expect(screen.queryByTestId("invite-open")).toBeNull()
})

const LOJA = { id: "n1", name: "Shop", phone: "5511987654321", state: "connected", problem: null, qr: null, dailyMessages: 50, dailyContacts: 5, pauseMinutes: 60, messagesToday: 3, contactsToday: 0 }
const NO_BOT = { tokenSet: false, fromEnv: false, users: 0, agentId: null, chosen: false, pairing: null }
/** Connectors with nothing connected, and both of Zorel's own ways to talk on offer. */
const plain = () => Object.assign(fake.answer, { signedIn: { signedIn: [], refused: [], accounts: {} }, google: { configured: false, connected: false, email: null }, servers: [], telegram: NO_BOT, overview: { available: true, numbers: [], chats: [] } })

test("Connectors: linking WhatsApp from the store warns first, then shows the code; a limit out of bounds isn't saved", async () => {
  plain()
  let numbers: unknown[] = []
  fake.answer.overview = () => ({ available: true, numbers, chats: [] })
  fake.answer.addNumber = () => {
    numbers = [{ ...LOJA, phone: null, state: "linking", qr: { code: "2@x", expires: 1 } }]
    return numbers[0]
  }
  fake.answer.updateNumber = LOJA
  view(<Connectors />)
  click(await screen.findByTestId("conn-explore"))
  click(await screen.findByTestId("conn-add-whatsapp"))
  expect(await screen.findByText(/can block a number/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText("Name of the number"), { target: { value: " Shop " } })
  click(screen.getByRole("button", { name: "Show the QR code" }))
  expect(await screen.findByRole("img", { name: "QR code to link WhatsApp" })).toBeTruthy()
  expect(called("addNumber")).toEqual([["Shop"]])
  cleanup()
  numbers = [LOJA]
  view(<Connectors />)
  expect(await screen.findByText(/3 of 50 messages today/)).toBeTruthy()
  click(screen.getByRole("button", { name: "More actions: Shop" }))
  click(await screen.findByRole("menuitem", { name: "Limits" }))
  fireEvent.change(await screen.findByLabelText("Messages a day"), { target: { value: "900" } })
  expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.change(screen.getByLabelText("Messages a day"), { target: { value: "80" } })
  click(screen.getByRole("button", { name: "Save" }))
  await waitFor(() => expect(called("updateNumber")).toEqual([["n1", { dailyMessages: 80, dailyContacts: 5, pauseMinutes: 60 }]]))
})

test("Connectors: the Telegram bot's key is saved without staying on screen, and pairing shows the command to send", async () => {
  plain()
  fake.answer.setTelegramToken = null
  view(<Connectors />)
  click(await screen.findByTestId("conn-explore"))
  click(await screen.findByTestId("conn-add-telegram"))
  const field = await screen.findByLabelText("Telegram key")
  fireEvent.change(field, { target: { value: " 123:abc " } })
  click(screen.getByTestId("token-go-telegram"))
  await waitFor(() => expect(called("setTelegramToken")).toEqual([["123:abc"]]))
  cleanup()
  fake.answer.telegram = { tokenSet: true, fromEnv: false, users: 2, agentId: "a1", chosen: true, pairing: { code: "XY12", until: 1 } }
  view(<Connectors />)
  expect(await screen.findByText("/pair XY12")).toBeTruthy()
  expect(screen.getByTestId("telegram-unpair")).toBeTruthy()
})

test("Connectors: 'Link a number' opens WhatsApp's page in the store, and it isn't offered where it can't be linked", async () => {
  plain()
  const at = () => render(<MemoryRouter initialEntries={[paths.connect("whatsapp")]}><Connectors /></MemoryRouter>)
  at()
  expect(within(await screen.findByTestId("conn-page-whatsapp")).getByText(/can block a number/)).toBeTruthy()
  cleanup()
  fake.answer.overview = { available: false, numbers: [], chats: [] }
  view(<Connectors />)
  click(await screen.findByTestId("conn-explore"))
  expect(await screen.findByTestId("conn-add-telegram")).toBeTruthy()
  expect(screen.queryByTestId("conn-add-whatsapp")).toBeNull()
})

test("Places: an invite is checked against its server; a wrong server cannot be connected", async () => {
  const FP = "R4ELcVLBUcuyZhe0axjRdImTY2qWzdEQoD7tf1EtSvY"
  vi.mocked(shell.checkServer).mockResolvedValueOnce("wrongServer")
  view(<Places />)
  click(screen.getByTestId("add-server"))
  fireEvent.change(await screen.findByLabelText("Invite"), { target: { value: `zorel://pair?url=https://a.example&code=ABCDEFGHJKMN&fp=${FP}` } })
  expect((await screen.findByTestId("invite-line")).textContent).toMatch(/isn't the server that made the invite/)
  expect((screen.getByTestId("add-server-connect") as HTMLButtonElement).disabled).toBe(true)
})

test("Places: a code typed by hand pairs with the address; an invite's name is asked when the shell says so", async () => {
  vi.mocked(shell.pairServer).mockResolvedValueOnce({ ok: false, reason: "nameNeeded" })
  view(<Places />)
  click(screen.getByTestId("add-server"))
  click(await screen.findByTestId("add-server-by-hand"))
  fireEvent.change(await screen.findByLabelText("Address"), { target: { value: "https://team.example.com" } })
  fireEvent.change(screen.getByLabelText("Code"), { target: { value: "K7Q4-M2XB-9TRD" } })
  click(screen.getByTestId("add-server-connect"))
  expect(await screen.findByLabelText("Your name")).toBeTruthy()
  expect(shell.pairServer).toHaveBeenCalledWith({ origin: "https://team.example.com", code: "K7Q4-M2XB-9TRD", person: null, fp: undefined })
})

test("Backups: two subscriptions of one provider show the terms, and the list is saved only once they are accepted", async () => {
  const failover = [{ model: "claude-cli/sonnet", accountId: "work" }, { model: "claude-cli/opus", accountId: "home" }]
  fake.answer.preferences = { failoverTermsAcceptedAt: null, failover }
  fake.answer.acceptFailoverTerms = {}
  fake.answer.setFailover = {}
  view(<Backups />)
  expect(await screen.findByTestId("failover-terms")).toBeTruthy()
  expect(called("setFailover")).toEqual([]) // nothing is saved while the terms wait
  click(screen.getByTestId("failover-terms-accept"))
  await waitFor(() => expect(called("setFailover")).toEqual([[failover]]))
  await waitFor(() => expect(screen.queryByTestId("failover-terms")).toBeNull())
})

test("Backups: an empty default list says that an agent without its own stops when its model fails", async () => {
  fake.answer.preferences = { failoverTermsAcceptedAt: 1, failover: [] }
  view(<Backups />)
  expect(await screen.findByText(/No default backups/)).toBeTruthy()
  expect(screen.queryByTestId("failover-terms")).toBeNull()
})

test("Phone on a team server with no device of its own (the browser) lists the person's devices at /api/devices, not the desktop's phone link", async () => {
  const { shell } = await import("./shell")
  vi.mocked(shell.isTeamServer).mockResolvedValueOnce(true)
  fake.answer.devices = { devices: [] }
  fake.calls.mockClear()
  view(<Phone />)
  await screen.findByText("No phone connected yet.")
  expect(fake.calls).toHaveBeenCalledWith("devices", false)
  expect(fake.calls).not.toHaveBeenCalledWith("devices", true)
})

const teamServer = (id: string, ownerId: string | null, over: Record<string, unknown> = {}) => ({ id, projectId: null, ownerId, name: "Mine", command: "npx", args: ["x"], url: "", envKeys: [], mode: "approve", auth: "none", enabled: true, createdAt: 1, ...over })
const teamOf = (role: string) => ({ me: { id: "ana", role }, name: null, members: [], invitations: [] })

test("Connectors on a team, as a member: each row says whose it is, the team's can't be changed, and a new one is hers alone", async () => {
  const context7 = CATALOG.find((c) => c.id === "context7")!
  fake.answer.team = teamOf("member")
  fake.answer.signedIn = { signedIn: [], refused: [], accounts: {} }
  fake.answer.google = { configured: false, connected: false, email: null }
  fake.answer.servers = [teamServer("t1", null, { ...catalogBody(context7), name: "Context7" }), teamServer("p1", "ana")]
  fake.answer.addServer = { id: "s2" }
  fake.answer.testServer = { tools: [], error: null }
  view(<Connectors />)
  const row = await screen.findByTestId("conn-context7")
  expect(within(row).getByText("Team")).toBeTruthy()
  expect(within(await screen.findByTestId("mcp-p1")).getByText("Personal")).toBeTruthy()
  click(await screen.findByRole("tab", { name: "Mine" })) // the tabs filter the list
  expect(screen.queryByTestId("conn-context7")).toBeNull()
  expect(screen.getByTestId("mcp-p1")).toBeTruthy()
  click(await screen.findByRole("tab", { name: "The team's" }))
  expect(await screen.findByTestId("conn-context7")).toBeTruthy()
  expect(screen.queryByTestId("mcp-p1")).toBeNull()
  click(await screen.findByRole("tab", { name: "All" }))
  click(within(await screen.findByTestId("mcp-p1")).getByTestId("mcp-gear-p1"))
  expect(await screen.findByRole("menuitem", { name: "Remove" })).toBeTruthy() // her own: removable
  fireEvent.keyDown(document.activeElement!, { key: "Escape" })

  click(within(await screen.findByTestId("conn-context7")).getByTestId("conn-gear-context7"))
  expect(await screen.findByRole("menuitem", { name: "Test connection" })).toBeTruthy()
  expect(screen.queryByRole("menuitem", { name: "Disconnect" })).toBeNull() // the team's: not hers to remove

  click(await screen.findByTestId("conn-explore"))
  click(await screen.findByTestId("conn-add-huggingface"))
  await waitFor(() => expect(called("addServer")[0]?.[0]).toMatchObject({ name: "Hugging Face", personal: true }))
})

test("Connectors on a team, as a member: nothing that runs a command on the server is offered", async () => {
  fake.answer.team = teamOf("member")
  fake.answer.signedIn = { signedIn: [], refused: [], accounts: {} }
  fake.answer.google = { configured: false, connected: false, email: null }
  fake.answer.servers = [teamServer("p1", "ana")]
  view(<Connectors />)
  click(await screen.findByTestId("conn-explore"))
  expect(await screen.findByTestId("conn-add-huggingface")).toBeTruthy()
  expect(screen.queryByTestId("conn-add-playwright")).toBeNull()
  fireEvent.keyDown(document.activeElement!, { key: "Escape" })
  click(await screen.findByTestId("mcp-add-custom"))
  expect(await screen.findByText(/Only an admin can add a connector that runs a command/)).toBeTruthy()
  expect(screen.getByPlaceholderText("https://mcp.example.com/mcp")).toBeTruthy() // an address is what it asks for
  expect(screen.queryByText("This computer")).toBeNull()
})

test("Connectors on a team: a custom connector that needs a key asks each person for their own until they have connected", async () => {
  fake.answer.team = teamOf("member")
  fake.answer.signedIn = { signedIn: [], refused: [], accounts: {} }
  fake.answer.google = { configured: false, connected: false, email: null }
  fake.answer.servers = [teamServer("k1", null, { name: "Docs", url: "https://docs.test/mcp", command: "", args: [], envKeys: ["Authorization"] })]
  fake.answer.connectServer = null
  view(<Connectors />)
  click(await screen.findByTestId("mcp-key-k1"))
  const field = await screen.findByLabelText("Authorization")
  fireEvent.change(field, { target: { value: "Bearer mine" } })
  click(await screen.findByTestId("keys-go-k1"))
  await waitFor(() => expect(called("connectServer")[0]).toEqual(["k1", { Authorization: "Bearer mine" }]))
})

test("Connectors: a custom one is a row like the others: its state, one Manage menu for access, test and remove, and a switch", async () => {
  fake.answer.team = teamOf("admin")
  fake.answer.signedIn = { signedIn: ["c1"], refused: [], accounts: {} }
  fake.answer.google = { configured: false, connected: false, email: null }
  fake.answer.servers = [teamServer("c1", null, { name: "Doop", url: "https://doop.test/mcp", command: "", args: [], auth: "oauth", mode: "auto" }), teamServer("c2", null, { name: "Other", url: "https://other.test/mcp", command: "", args: [], auth: "oauth" })]
  fake.answer.patchServer = null
  view(<Connectors />)
  const row = within(await screen.findByTestId("mcp-c1"))
  expect(row.getByText(t("connectors.connected"))).toBeTruthy()
  expect(row.queryByTestId("mcp-sign-c1")).toBeNull()
  expect(row.getByText(t("mcp.modeHints.auto"))).toBeTruthy()
  expect(within(screen.getByTestId("mcp-c2")).getByTestId("mcp-sign-c2")).toBeTruthy() // never signed in: the way in is on the row
  click(row.getByTestId("mcp-gear-c1"))
  click(await screen.findByRole("menuitem", { name: t("mcp.modes.read") }))
  await waitFor(() => expect(called("patchServer")[0]).toEqual(["c1", { mode: "read" }]))
})

test("Connectors on a team, as an admin: new connectors are theirs until they choose the team's", async () => {
  fake.answer.team = teamOf("admin")
  fake.answer.signedIn = { signedIn: [], refused: [], accounts: {} }
  fake.answer.google = { configured: false, connected: false, email: null }
  fake.answer.servers = []
  fake.answer.addServer = { id: "s2" }
  fake.answer.testServer = { tools: [], error: null }
  view(<Connectors />)
  click(await screen.findByTestId("conn-explore"))
  click(await screen.findByTestId("conn-add-huggingface"))
  await waitFor(() => expect(called("addServer")).toHaveLength(1))
  expect(called("addServer")[0]?.[0]).toMatchObject({ personal: true })

  click(await screen.findByRole("tab", { name: "The team's" })) // the team's tab is open when the store opens: new ones are the team's
  click(await screen.findByTestId("conn-explore"))
  click(await screen.findByTestId("conn-add-vercel"))
  await waitFor(() => expect(called("addServer")).toHaveLength(2))
  expect(called("addServer")[1]?.[0]).not.toHaveProperty("personal")
})

test("Connectors on a desktop (no team): no choice, and a connector is made as it always was", async () => {
  fake.answer.signedIn = { signedIn: [], refused: [], accounts: {} }
  fake.answer.google = { configured: false, connected: false, email: null }
  fake.answer.servers = []
  fake.answer.addServer = { id: "s2" }
  fake.answer.testServer = { tools: [], error: null }
  view(<Connectors />)
  expect(screen.queryByRole("tab", { name: "Mine" })).toBeNull() // no tabs on a desktop
  click(await screen.findByTestId("conn-explore"))
  click(await screen.findByTestId("conn-add-huggingface"))
  await waitFor(() => expect(called("addServer")).toHaveLength(1))
  expect(called("addServer")[0]?.[0]).not.toHaveProperty("personal")
})

const account = (id: string, app: string, name: string, over: Record<string, unknown> = {}) => teamServer(id, null, { ...catalogBody(CATALOG.find((c) => c.id === app)!), envKeys: app === "github" ? ["Authorization"] : [], name, ...over })

test("Connectors: a connected service takes another account, from its menu or the store, with a name of its own", async () => {
  fake.answer.signedIn = { signedIn: ["g1"], refused: [], accounts: {} }
  fake.answer.google = { configured: false, connected: false, email: null }
  fake.answer.servers = [account("g1", "github", "GitHub")]
  fake.answer.addServer = { id: "g2" }
  fake.answer.testServer = { tools: [], error: null }
  view(<Connectors />)
  click(await screen.findByTestId("conn-gear-github"))
  click(await screen.findByRole("menuitem", { name: "Add another account" }))
  const go = await screen.findByTestId("token-go-github")
  fireEvent.change(screen.getByLabelText("GitHub key"), { target: { value: "ghp_two" } })
  expect((go as HTMLButtonElement).disabled).toBe(true) // which account it is has to be said
  fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "Work" } })
  click(go)
  await waitFor(() => expect(called("addServer")[0]?.[0]).toMatchObject({ name: "GitHub · Work", env: { Authorization: "Bearer ghp_two" } }))
  expect(called("connectServer")).toEqual([]) // the first account's key stays

  click(await screen.findByTestId("conn-explore"))
  expect((await screen.findByTestId("conn-add-github")).getAttribute("aria-label")).toBe("Add a GitHub account")
  click(screen.getByRole("radio", { name: "Connected" })) // the filter: only what is connected
  expect(screen.getByTestId("conn-open-github")).toBeTruthy()
  expect(screen.queryByTestId("conn-open-linear")).toBeNull()
  click(screen.getByRole("radio", { name: "Available" }))
  expect(screen.queryByTestId("conn-open-github")).toBeNull()
  expect(screen.getByTestId("conn-open-linear")).toBeTruthy()
})

test("Connectors: several accounts are one group; each is tested, renamed and reconnected on its own", async () => {
  fake.answer.signedIn = { signedIn: ["g1", "g2"], refused: [], accounts: {} }
  fake.answer.google = { configured: false, connected: false, email: null }
  fake.answer.servers = [account("g1", "github", "GitHub", { createdAt: 1 }), account("g2", "github", "GitHub · Work", { createdAt: 2, mode: "read" })]
  fake.answer.testServer = { tools: [], error: null }
  fake.answer.patchServer = null
  fake.answer.connectServer = null
  view(<Connectors />)
  const group = within(await screen.findByTestId("conn-github"))
  expect(group.getByText("2 accounts")).toBeTruthy()
  expect(screen.getByText(/· 1$/)).toBeTruthy() // one connected service
  expect(within(group.getByTestId("conn-account-g1")).getByText("Main account")).toBeTruthy()
  expect(within(group.getByTestId("conn-account-g2")).getByText("Work")).toBeTruthy()

  click(group.getByTestId("conn-gear-g2"))
  click(await screen.findByRole("menuitem", { name: t("connectors.reconnect") }))
  fireEvent.change(await screen.findByLabelText("GitHub key"), { target: { value: "ghp_new" } })
  click(screen.getByTestId("token-go-github"))
  await waitFor(() => expect(called("connectServer")).toEqual([["g2", { Authorization: "Bearer ghp_new" }]]))

  click(group.getByTestId("conn-gear-g1"))
  click(await screen.findByRole("menuitem", { name: "Rename account" }))
  const name = await screen.findByLabelText("Account name")
  fireEvent.change(name, { target: { value: "work" } })
  expect(screen.getByText("Another account has this name.")).toBeTruthy()
  expect((screen.getByTestId("account-rename") as HTMLButtonElement).disabled).toBe(true)
  fireEvent.change(name, { target: { value: "Home" } })
  click(screen.getByTestId("account-rename"))
  await waitFor(() => expect(called("patchServer")[0]).toEqual(["g1", { name: "GitHub · Home" }]))
})

test("Connectors: a sign-in that was still good says it was renewed and how to change the account", async () => {
  fake.answer.signedIn = { signedIn: ["l1"], refused: [], accounts: {} }
  fake.answer.google = { configured: false, connected: false, email: null }
  fake.answer.servers = [account("l1", "linear", "Linear")]
  fake.answer.signInServer = { authorizeUrl: null }
  view(<Connectors />)
  const reconnect = async () => {
    click(await screen.findByTestId("conn-gear-linear"))
    click(await screen.findByRole("menuitem", { name: t("connectors.reconnect") }))
  }
  await reconnect()
  const said = await screen.findByText(/^The Linear sign-in was still valid/)
  expect(said.closest("[role=status]")).toBeTruthy()
  fake.answer.signInServer = { authorizeUrl: "https://linear.test/authorize" }
  await reconnect() // the browser opens this time: the notice is over
  await waitFor(() => expect(screen.queryByText(/^The Linear sign-in was still valid/)).toBeNull())
})

test("Connectors: one more account of a service with a sign-in says its name first, then opens the browser", async () => {
  fake.answer.signedIn = { signedIn: ["l1"], refused: [], accounts: {} }
  fake.answer.google = { configured: false, connected: false, email: null }
  fake.answer.servers = [account("l1", "linear", "Linear")]
  fake.answer.addServer = { id: "l2" }
  fake.answer.signInServer = { authorizeUrl: "https://linear.test/authorize" }
  view(<Connectors />)
  click(await screen.findByTestId("conn-explore"))
  click(await screen.findByTestId("conn-add-linear"))
  fireEvent.change(await screen.findByLabelText("Account name"), { target: { value: "Acme" } })
  click(screen.getByTestId("token-go-linear"))
  await waitFor(() => expect(called("signInServer")).toEqual([["l2"]]))
  expect(called("addServer")[0]?.[0]).toMatchObject({ name: "Linear · Acme", auth: "oauth" })
})
