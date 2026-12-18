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
import Channels from "./channels"
import Connectors from "./connectors"
import Phone from "./phone"
import Places from "./places"
import Processes from "./processes"
import Skills from "./skills"
import Team from "./team"
import { shell } from "./shell"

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
  click(await screen.findByTestId("conn-add-playwright"))
  await waitFor(() => expect(called("addServer")[0]?.[0]).toMatchObject({ command: "npx", args: ["-y", "@playwright/mcp@latest"], mode: "approve", auth: "none", projectId: null }))
  await waitFor(() => expect(called("testServer")).toEqual([["s9"]]))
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
  expect(screen.getByTestId("code-ana")).toBeTruthy()
  expect(screen.queryByTestId("code-me")).toBeNull() // not myself
  const make = screen.getByTestId("invite-make") as HTMLButtonElement
  expect(make.disabled).toBe(true) // no e-mail yet
  fireEvent.change(screen.getByLabelText("Their e-mail"), { target: { value: "bia@x" } })
  expect(make.disabled).toBe(true) // not an address
  fireEvent.change(screen.getByLabelText("Their e-mail"), { target: { value: "Dan@X.test" } })
  click(make)
  expect(await screen.findByText("ABCD-EFGH-JKMN")).toBeTruthy()
  expect(called("invite")).toEqual([["member", "Dan@X.test"]])
  cleanup()
  fake.answer.team = { me: { id: "ana", role: "member" }, name: null, members, invitations: [] }
  view(<Team />)
  await screen.findByText("Bia")
  expect(screen.queryByTestId("invite-make")).toBeNull()
})

test("Channels: the bot's key is saved without staying on screen, and pairing shows the command to send", async () => {
  fake.answer.telegram = { tokenSet: false, fromEnv: false, users: 0, agentId: null, chosen: false, pairing: null }
  fake.answer.setTelegramToken = null
  view(<Channels />)
  const field = await screen.findByLabelText("Bot key")
  fireEvent.change(field, { target: { value: " 123:abc " } })
  click(screen.getByTestId("telegram-save"))
  await waitFor(() => expect(called("setTelegramToken")).toEqual([["123:abc"]]))
  cleanup()
  fake.answer.telegram = { tokenSet: true, fromEnv: false, users: 2, agentId: "a1", chosen: true, pairing: { code: "XY12", until: 1 } }
  view(<Channels />)
  expect(await screen.findByText("/pair XY12")).toBeTruthy()
  expect(screen.getByTestId("telegram-unpair")).toBeTruthy()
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
