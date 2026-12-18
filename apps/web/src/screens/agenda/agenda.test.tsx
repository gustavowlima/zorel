import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { MemoryRouter, Route, Routes } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { agent, routine } from "../tasks/fixtures"
import { bodyOf, startForm } from "./meeting-dialogs"
import { atMinutes, dayOf } from "./time"
import type { AgendaItem } from "./types"

const e = vi.hoisted(() => {
  const fn = () => vi.fn()
  return { list: fn(), create: fn(), update: fn(), google: fn(), connect: fn(), client: fn(), setClient: fn(), clearClient: fn(), routines: fn(), agents: fn(), prefs: fn(), open: fn() }
})

vi.mock("../../engine", () => ({
  engine: {
    changes: () => () => {},
    agents: { list: e.agents },
    tasks: { routines: e.routines, preferences: e.prefs },
    agenda: { list: e.list, createMeeting: e.create, updateMeeting: e.update, google: e.google, googleConnect: e.connect, googleClient: e.client, googleClientSet: e.setClient, setGoogleClient: e.setClient, clearGoogleClient: e.clearClient }
  }
}))
vi.mock("./external", () => ({ openExternal: e.open, GOOGLE_GUIDE_URL: "https://guide.example" }))

import Agenda from "./index"

const noon = () => atMinutes(dayOf(Date.now()), 12 * 60)!
const meeting = (over: Partial<AgendaItem> = {}): AgendaItem => ({ id: "m1", kind: "meeting", title: "Daily", start: noon(), end: noon() + 3_600_000, ...over })
const account = { connector: "Google Calendar", email: "me@x.com" }
const profile = { timeZone: "UTC", quietHours: null, dayStartMinutes: 540, dayStartSet: null, learned: 0 }

beforeEach(() => {
  setLocale("en")
  localStorage.clear()
  e.list.mockResolvedValue({ account, items: [meeting()] })
  e.routines.mockResolvedValue([routine({ id: "r1", agentId: "a1" })])
  e.agents.mockResolvedValue([agent("a1")])
  e.prefs.mockResolvedValue({ timeProfile: profile })
  e.create.mockResolvedValue(meeting())
  e.update.mockResolvedValue(meeting())
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

// "Connect your calendar" is offered on every visit: each time the screen mounts, the first answer without an account asks again.
const show = () =>
  render(
    <MemoryRouter initialEntries={["/agenda"]}>
      <Routes>
        <Route path="agenda" element={<Agenda />} />
        <Route path="routines/:id" element={<p>routine opened</p>} />
      </Routes>
    </MemoryRouter>
  )

test("the week shows a meeting as a block and the next meeting in the strip with Join", async () => {
  e.list.mockResolvedValue({ account, items: [meeting({ link: "meet.google.com/abc" })] })
  show()
  expect(await screen.findByTestId("agenda-block-m1")).toBeTruthy()
  const strip = screen.getByTestId("agenda-strip")
  expect(within(strip).getByText("Daily")).toBeTruthy()
  expect(within(strip).getByText("Google Meet")).toBeTruthy()
  fireEvent.click(within(strip).getByRole("button", { name: "Join" }))
  expect(e.open).toHaveBeenCalledWith("https://meet.google.com/abc")
  expect(screen.getByText(/Google Calendar · only you see this/)).toBeTruthy()
})

test("while another week loads, the calendar stays where it is and only a small ring says so", async () => {
  show()
  await screen.findByTestId("agenda-strip")
  e.list.mockReturnValue(new Promise(() => {}))
  fireEvent.click(screen.getByRole("button", { name: "Next week" }))
  expect(await screen.findByRole("status", { name: "Loading" })).toBeTruthy()
  expect(screen.getByTestId("agenda-strip")).toBeTruthy()
  expect(screen.queryByTestId("agenda-block-m1")).toBeNull()
})

test("the strip steps through the meetings and stays inside the list", async () => {
  // Relative to now, not to noon: a meeting that has already ended is not where the strip opens.
  const first = Date.now() + 3_600_000
  const second = first + 86_400_000
  e.list.mockResolvedValue({ account, items: [meeting({ id: "m1", title: "First", start: first, end: first + 3_600_000 }), meeting({ id: "m2", title: "Second", start: second, end: second + 3_600_000 })] })
  show()
  const strip = await screen.findByTestId("agenda-strip")
  const next = () => within(strip).getByRole("button", { name: "Next meeting" })
  const prev = () => within(strip).getByRole("button", { name: "Previous meeting" })
  // The strip opens on the first meeting that has not ended.
  expect(within(strip).getByText("First")).toBeTruthy()
  expect(prev().hasAttribute("disabled")).toBe(true)
  fireEvent.click(next())
  expect(within(strip).getByText("Second")).toBeTruthy()
  expect(next().hasAttribute("disabled")).toBe(true)
})

test("a routine's run is a block with the agent's face that opens the routine, and Routines can be hidden", async () => {
  e.list.mockResolvedValue({ account, items: [meeting(), { id: "run1", kind: "routine", title: "Morning brief", start: noon(), end: noon(), routineId: "r1" }] })
  show()
  fireEvent.click(await screen.findByTestId("agenda-block-run1"))
  expect(await screen.findByText("routine opened")).toBeTruthy()
  cleanup()
  show()
  await screen.findByTestId("agenda-block-run1")
  fireEvent.click(screen.getByRole("button", { name: /Routines: shown/ }))
  fireEvent.click(await screen.findByRole("menuitem", { name: /Show routines/ }))
  await waitFor(() => expect(screen.queryByTestId("agenda-block-run1")).toBeNull())
  expect(screen.getByTestId("agenda-block-m1")).toBeTruthy()
  expect(localStorage.getItem("zorel.agendaRoutines")).toBe("hidden")
})

test("the arrows move the window by a week and Today comes back", async () => {
  show()
  await screen.findByTestId("agenda-block-m1")
  const first = e.list.mock.calls[0]!
  fireEvent.click(screen.getByRole("button", { name: "Next week" }))
  await waitFor(() => expect(e.list).toHaveBeenCalledTimes(2))
  expect(e.list.mock.calls[1]![0]).toBeGreaterThan(first[0] as number)
  expect(e.list.mock.calls[1]![1] - e.list.mock.calls[1]![0]).toBeGreaterThanOrEqual(7 * 86_400_000 - 3_600_000)
  fireEvent.click(screen.getByRole("button", { name: "Today" }))
  await waitFor(() => expect(e.list.mock.calls.at(-1)![0]).toBe(first[0]))
})

test("the window never exceeds the 31 days the engine allows, even for a month with a time change", async () => {
  localStorage.setItem("zorel.agendaSpan", "month")
  show()
  await screen.findByRole("grid")
  const [from, to] = e.list.mock.calls[0] as [number, number]
  expect(to - from).toBeLessThanOrEqual(31 * 86_400_000)
  expect(to).toBeGreaterThan(from)
})

test("the month lists each day's items and a day number opens that day", async () => {
  localStorage.setItem("zorel.agendaSpan", "month")
  show()
  const chip = await screen.findByTitle(/Daily/)
  expect(chip).toBeTruthy()
  const day = Number(dayOf(Date.now()).slice(8))
  fireEvent.click(screen.getAllByRole("button", { name: /^Open / })[day - 1]!)
  await waitFor(() => expect(localStorage.getItem("zorel.agendaSpan")).toBe("day"))
})

test("a read that fails says so and tries again", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {})
  e.list.mockRejectedValueOnce(new Error("down"))
  show()
  expect((await screen.findByText("Couldn't read your agenda"))).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Try again" }))
  expect(await screen.findByTestId("agenda-block-m1")).toBeTruthy()
})

test("a meeting's detail says when, who and what they answered, and Edit opens the form", async () => {
  e.list.mockResolvedValue({ account, items: [meeting({ link: "https://zoom.us/j/1", people: [{ email: "me@x.com" }, { email: "ana@x.com", name: "Ana", answer: "declined" }, { email: "rui@x.com", answer: "accepted" }] })] })
  show()
  fireEvent.click(await screen.findByTestId("agenda-block-m1"))
  const dialog = await screen.findByRole("dialog", { name: "Daily" })
  expect(within(dialog).getByText("you, Ana: declined, rui@x.com")).toBeTruthy()
  fireEvent.click(within(dialog).getByRole("button", { name: "Join the call" }))
  expect(e.open).toHaveBeenCalledWith("https://zoom.us/j/1")
  fireEvent.click(within(dialog).getByRole("button", { name: "Edit" }))
  const form = await screen.findByRole("dialog", { name: "Edit meeting" })
  expect((within(form).getByLabelText("People") as HTMLInputElement).value).toBe("me@x.com, ana@x.com, rui@x.com")
})

test("a new meeting posts what was typed; the calendar's refusal stays in the dialog", async () => {
  show()
  fireEvent.click(await screen.findByRole("button", { name: "New meeting" }))
  const dialog = await screen.findByRole("dialog", { name: "New meeting" })
  fireEvent.click(within(dialog).getByRole("button", { name: "Create" }))
  expect((await within(dialog).findByRole("alert")).textContent).toBe("Give the meeting a title")
  fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "Review" } })
  fireEvent.change(within(dialog).getByLabelText("People"), { target: { value: "a@x.com, a@x.com" } })
  vi.spyOn(console, "error").mockImplementation(() => {})
  e.create.mockRejectedValueOnce(Object.assign(new Error("x"), { body: { _tag: "AgendaFailed", message: "Calendar is read-only" } }))
  fireEvent.click(within(dialog).getByRole("button", { name: "Create" }))
  expect((await within(dialog).findByRole("alert")).textContent).toBe("Calendar is read-only")
  fireEvent.click(within(dialog).getByRole("button", { name: "Create" }))
  await waitFor(() => expect(e.create).toHaveBeenCalledTimes(2))
  const body = e.create.mock.calls[1]![0]
  expect(body).toMatchObject({ title: "Review", people: ["a@x.com"] })
  expect(body.end).toBeGreaterThan(body.start)
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "New meeting" })).toBeNull())
})

test("a new meeting starts at the next full hour for an hour, and an edit keeps the meeting's own times", () => {
  const now = atMinutes("2026-11-12", 10 * 60 + 20, "UTC")!
  expect(startForm(null, now, "UTC")).toEqual({ day: "2026-11-12", start: 11 * 60, end: 12 * 60 })
  const late = atMinutes("2026-11-12", 23 * 60 + 40, "UTC")!
  expect(startForm(null, late, "UTC")).toEqual({ day: "2026-11-12", start: 23 * 60, end: 24 * 60 - 15 })
  const item = meeting({ start: atMinutes("2026-11-12", 9 * 60 + 10, "UTC")!, end: atMinutes("2026-11-12", 9 * 60 + 40, "UTC")! })
  expect(startForm(item, now, "UTC")).toEqual({ day: "2026-11-12", start: 550, end: 580 })
  const overnight = meeting({ start: atMinutes("2026-11-12", 22 * 60, "UTC")!, end: atMinutes("2026-11-13", 2 * 60, "UTC")! })
  expect(startForm(overnight, now, "UTC").end, "cut at the end of its first day").toBe(24 * 60 - 15)
})

test("a new meeting sends only what was typed and an edit sends every field", () => {
  expect(bodyOf("T", 1, 2, "", "", false)).toEqual({ title: "T", start: 1, end: 2 })
  expect(bodyOf("T", 1, 2, "a@x.com, b@x.com", "meet.x/y", false)).toEqual({ title: "T", start: 1, end: 2, people: ["a@x.com", "b@x.com"], link: "meet.x/y" })
  expect(bodyOf("T", 1, 2, "", "", true), "a cleared field clears").toEqual({ title: "T", start: 1, end: 2, people: [], link: "" })
})

// ---- the calendar account ----

const asNewSession = async () => {
  vi.resetModules()
  ;(await import("./google")).poll.ms = 150 // the fresh module's own poll
  return (await import("./index")).default
}
const showFresh = async () => {
  const Fresh = await asNewSession()
  return render(
    <MemoryRouter>
      <Fresh />
    </MemoryRouter>
  )
}

test("with no account the first answer offers to connect on every visit, and a failed account says what the calendar said", async () => {
  e.list.mockResolvedValue({ account: null, items: [] })
  show()
  expect(await screen.findByRole("dialog", { name: "Connect your calendar" })).toBeTruthy()
  expect(screen.getByText("Coming soon")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Not now" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  cleanup()
  // A second visit asks again: dismissing it does not stick for the session.
  show()
  expect(await screen.findByRole("dialog", { name: "Connect your calendar" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Not now" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  cleanup()
  e.list.mockResolvedValue({ account: { ...account, error: "token expired" }, items: [] })
  show()
  expect(await screen.findByText(/Your calendar didn't answer: token expired/)).toBeTruthy()
})

test("Connect with no Google client set up asks for it, saves it, then signs in and waits for the account", async () => {
  e.list.mockResolvedValue({ account: null, items: [] })
  e.client.mockResolvedValue({ configured: false, clientId: null, redirectUri: "http://127.0.0.1:1/cb", fromEnv: false, cloud: false, team: false, canEdit: true })
  e.setClient.mockResolvedValue({})
  e.connect.mockResolvedValue({ authorizeUrl: "https://accounts.google.com/o/oauth2/auth?x=1" })
  e.google.mockResolvedValueOnce({ configured: true, connected: false, email: null }).mockResolvedValue({ configured: true, connected: true, email: "me@x.com" })
  await showFresh()
  fireEvent.click(await screen.findByRole("button", { name: "Connect" }))
  const setup = await screen.findByRole("dialog", { name: "Your Google client" })
  expect(within(setup).getByText("http://127.0.0.1:1/cb")).toBeTruthy()
  expect((within(setup).getByLabelText("Client secret") as HTMLInputElement).type).toBe("password")
  fireEvent.change(within(setup).getByLabelText("Client ID"), { target: { value: " id-1 " } })
  fireEvent.change(within(setup).getByLabelText("Client secret"), { target: { value: "s3" } })
  fireEvent.click(within(setup).getByRole("button", { name: "Save" }))
  await waitFor(() => expect(e.setClient).toHaveBeenCalledWith("id-1", "s3"))
  await waitFor(() => expect(e.open).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/auth?x=1"))
  expect(await screen.findByText("Finish signing in in your browser…")).toBeTruthy()
  const reads = e.list.mock.calls.length
  // Connected: the agenda reads again.
  await waitFor(() => expect(e.list.mock.calls.length).toBeGreaterThan(reads))
})

test("a team member cannot set the team's client and is told to ask an admin", async () => {
  e.list.mockResolvedValue({ account: null, items: [] })
  e.client.mockResolvedValue({ configured: false, clientId: null, redirectUri: "x", fromEnv: false, cloud: false, team: true, canEdit: false })
  await showFresh()
  fireEvent.click(await screen.findByRole("button", { name: "Connect" }))
  expect(await screen.findByText("Ask an admin to set up Google for the team.")).toBeTruthy()
})

test("with Zorel's own client, Connect goes straight to Google", async () => {
  e.list.mockResolvedValue({ account: null, items: [] })
  e.client.mockResolvedValue({ configured: true, clientId: "zorel", redirectUri: "x", fromEnv: true, cloud: false, team: false, canEdit: true })
  e.connect.mockResolvedValue({ authorizeUrl: "https://accounts.google.com/x" })
  e.google.mockResolvedValue({ configured: true, connected: true, email: "me@x.com" })
  await showFresh()
  fireEvent.click(await screen.findByRole("button", { name: "Connect" }))
  await waitFor(() => expect(e.open).toHaveBeenCalledWith("https://accounts.google.com/x"))
  expect(screen.queryByRole("dialog", { name: "Your Google client" })).toBeNull()
})

test("with no client of their own, Connect goes through Zorel Cloud, with a line saying so and no setup dialog", async () => {
  e.list.mockResolvedValue({ account: null, items: [] })
  e.client.mockResolvedValue({ configured: true, clientId: "cloud", redirectUri: "x", fromEnv: false, cloud: true, team: false, canEdit: true })
  e.connect.mockResolvedValue({ authorizeUrl: "https://accounts.google.com/x" })
  e.google.mockResolvedValue({ configured: true, connected: false, email: null })
  await showFresh()
  fireEvent.click(await screen.findByRole("button", { name: "Connect" }))
  await waitFor(() => expect(e.open).toHaveBeenCalledWith("https://accounts.google.com/x"))
  expect(screen.getByText(/goes through Zorel Cloud/)).toBeTruthy()
  expect(screen.queryByRole("dialog", { name: "Your Google client" })).toBeNull()
})

test("a refused sign-in shows the engine's words", async () => {
  e.list.mockResolvedValue({ account: null, items: [] })
  e.client.mockResolvedValue({ configured: true, clientId: "id", redirectUri: "x", fromEnv: false, cloud: false, team: false, canEdit: true })
  e.connect.mockRejectedValue(Object.assign(new Error("x"), { body: { _tag: "AgendaFailed", message: "No client id" } }))
  vi.spyOn(console, "error").mockImplementation(() => {})
  await showFresh()
  fireEvent.click(await screen.findByRole("button", { name: "Connect" }))
  expect((await screen.findByText("No client id"))).toBeTruthy()
})
