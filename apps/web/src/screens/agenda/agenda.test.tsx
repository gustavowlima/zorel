import { EngineError } from "@zorel/client"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { MemoryRouter, Route, Routes } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { agent, routine } from "../tasks/fixtures"
import { startForm } from "./meeting-dialogs"
import { addDays, atMinutes, dayOf } from "./time"
import type { AgendaItem } from "./types"

const e = vi.hoisted(() => {
  const fn = () => vi.fn()
  return { changes: fn(), list: fn(), create: fn(), update: fn(), remove: fn(), google: fn(), connect: fn(), client: fn(), setClient: fn(), clearClient: fn(), routines: fn(), agents: fn(), prefs: fn(), open: fn(), reserveLogin: fn(), meetingSettings: fn(), meetingList: fn(), meetingStart: fn(), meetingRetry: fn(), meetingDetail: fn(), meetingLeave: fn(), meetingRename: fn(), saveNotes: fn(), reviseNotes: fn(), generateNotes: fn(), setItemsStatus: fn(), removeRecord: fn(), models: fn(), startNow: fn(), conference: fn(), addConference: fn() }
})

vi.mock("../../engine", () => ({
  engine: {
    changes: e.changes,
    agents: { list: e.agents, models: e.models },
    meetings: { settings: e.meetingSettings, list: e.meetingList, start: e.meetingStart, retry: e.meetingRetry, detail: e.meetingDetail, rename: e.meetingRename, saveNotes: e.saveNotes, reviseNotes: e.reviseNotes, generateNotes: e.generateNotes, setItemsStatus: e.setItemsStatus, removeRecord: e.removeRecord, leave: e.meetingLeave },
    tasks: { routines: e.routines, preferences: e.prefs },
    agenda: { list: e.list, startMeetingNow: e.startNow, meetingConference: e.conference, addMeetingConference: e.addConference, createMeeting: e.create, updateMeeting: e.update, deleteMeeting: e.remove, google: e.google, googleConnect: e.connect, googleClient: e.client, googleClientSet: e.setClient, setGoogleClient: e.setClient, clearGoogleClient: e.clearClient }
  }
}))
vi.mock("./external", () => ({ openExternal: e.open, reserveGoogleLogin: e.reserveLogin, GOOGLE_GUIDE_URL: "https://guide.example" }))

vi.mock("../browser/browser-panel", () => ({
  BrowserPanel: ({ meetingAccount }: { meetingAccount: { onSaved: (verified: boolean) => void; onRejected: () => void } }) => (
    <>
      <button type="button" onClick={() => meetingAccount.onSaved(true)}>Save simulated session</button>
      <button type="button" onClick={() => meetingAccount.onSaved(false)}>Save unverified session</button>
      <button type="button" onClick={meetingAccount.onRejected}>Simulate Google blocking sign-in</button>
    </>
  )
}))

import { clearResourceCache } from "../../state/resource"
import Agenda from "./index"

const noon = () => atMinutes(dayOf(Date.now()), 12 * 60)!
const ongoing = () => ({ start: Date.now(), end: Date.now() + 3_600_000 })
const meeting = (over: Partial<AgendaItem> = {}): AgendaItem => ({ id: "m1", kind: "meeting", title: "Daily", start: noon(), end: noon() + 3_600_000, ...over })
const account = { connector: "Google Calendar", email: "me@x.com" }
const profile = { timeZone: "UTC", quietHours: null, dayStartMinutes: 540, dayStartSet: null, learned: 0 }

beforeEach(() => {
  clearResourceCache()
  setLocale("en")
  localStorage.clear()
  e.reserveLogin.mockReset()
  e.changes.mockReturnValue(() => {})
  e.list.mockResolvedValue({ account, items: [meeting()] })
  e.meetingList.mockResolvedValue([])
  e.meetingSettings.mockResolvedValue({ enabled: true, canEdit: false })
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
const show = (url = "/agenda") =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="agenda" element={<Agenda />} />
        <Route path="routines/:id" element={<p>routine opened</p>} />
      </Routes>
    </MemoryRouter>
  )

test("the Agenda offers account setup to the owner and hides the shortcut after saving", async () => {
  e.meetingSettings.mockResolvedValue({ enabled: true, canEdit: true, accountConfigured: false })
  show()
  fireEvent.click(await screen.findByRole("button", { name: "Authenticate Zorel Notes" }))
  const dialog = within(await screen.findByRole("dialog", { name: "Authenticate Zorel Notes" }))
  fireEvent.click(dialog.getByRole("button", { name: "Save simulated session" }))
  expect(await screen.findByText("Zorel Notes connected to Google.")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Authenticate Zorel Notes" })).toBeNull()
})

test("the Agenda confirms a saved session separately from a verified connection", async () => {
  e.meetingSettings.mockResolvedValue({ enabled: true, canEdit: true, accountConfigured: false })
  show()
  fireEvent.click(await screen.findByRole("button", { name: "Authenticate Zorel Notes" }))
  const dialog = within(await screen.findByRole("dialog", { name: "Authenticate Zorel Notes" }))
  fireEvent.click(dialog.getByRole("button", { name: "Save unverified session" }))
  expect(await screen.findByText("Session saved. The bot will check access when joining the meeting.")).toBeTruthy()
  expect(screen.queryByText("Zorel Notes connected to Google.")).toBeNull()
})

test("the account dialog replaces the browser with Google sign-in help after a rejection", async () => {
  e.meetingSettings.mockResolvedValue({ enabled: true, canEdit: true, accountConfigured: false })
  show()
  fireEvent.click(await screen.findByRole("button", { name: "Authenticate Zorel Notes" }))
  fireEvent.click(await screen.findByRole("button", { name: "Simulate Google blocking sign-in" }))
  const dialog = within(await screen.findByRole("dialog", { name: "Google blocked sign-in" }))
  expect(dialog.getByRole("link", { name: "Google sign-in help" })).toBeTruthy()
  expect(dialog.queryByRole("button", { name: "Save simulated session" })).toBeNull()
})

test("the open Agenda offers reauthentication when the saved session stops working", async () => {
  e.meetingSettings.mockResolvedValue({ enabled: true, canEdit: true, accountConfigured: true })
  show()
  await screen.findByTestId("agenda-block-m1")
  e.meetingSettings.mockResolvedValue({ enabled: true, canEdit: true, accountConfigured: false, accountNeedsSignIn: true })
  act(() => e.changes.mock.lastCall?.[0]({ list: "agenda" }))
  expect(await screen.findByText("Google requires a new sign-in for Zorel Notes.")).toBeTruthy()
  fireEvent.click(await screen.findByRole("button", { name: "Reauthenticate Zorel Notes" }))
  expect(await screen.findByRole("dialog", { name: "Authenticate Zorel Notes" })).toBeTruthy()
})

test.each([
  { enabled: true, canEdit: true, accountConfigured: true },
  { enabled: true, canEdit: true },
])("the Agenda omits account setup when it is already configured or unavailable", async (settings) => {
  e.meetingSettings.mockResolvedValue(settings)
  show()
  await screen.findByTestId("agenda-block-m1")
  expect(screen.queryByRole("button", { name: "Authenticate Zorel Notes" })).toBeNull()
})

test("the week shows a meeting as a block and the next meeting in the strip with Join", async () => {
  e.list.mockResolvedValue({ account, items: [meeting({ ...ongoing(), link: "meet.google.com/abc" })] })
  show()
  expect(await screen.findByTestId("agenda-block-m1")).toBeTruthy()
  const strip = screen.getByTestId("agenda-strip")
  expect(within(strip).getByText("Daily")).toBeTruthy()
  expect(within(strip).getByText("Google Meet")).toBeTruthy()
  fireEvent.click(within(strip).getByRole("button", { name: "Join" }))
  expect(e.open).toHaveBeenCalledWith("https://meet.google.com/abc")
  expect(screen.getByText("Google Calendar")).toBeTruthy()
})

test("overlapping meetings sit side by side, narrow ones saying only when they start", async () => {
  e.list.mockResolvedValue({ account, items: [meeting(), meeting({ id: "m2", title: "Review" })] })
  show()
  const first = await screen.findByTestId("agenda-block-m1")
  const second = screen.getByTestId("agenda-block-m2")
  expect(first.style.left).not.toBe(second.style.left)
  expect(first.style.width).toBe(second.style.width)
  expect(within(first).getByText("12:00 PM")).toBeTruthy()
  expect(first.getAttribute("aria-label")).toBe("Daily: 12:00 PM – 01:00 PM")
})

test("a crowded week column keeps two meetings and lists the others behind +N", async () => {
  e.list.mockResolvedValue({ account, items: [1, 2, 3, 4].map((n) => meeting({ id: `m${n}`, title: `Talk ${n}` })) })
  show()
  await screen.findByTestId("agenda-block-m2")
  expect(screen.queryByTestId("agenda-block-m3")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "2 more events" }))
  const list = within(await screen.findByRole("dialog", { name: "2 more events" }))
  expect(list.getByRole("button", { name: /Talk 3/ })).toBeTruthy()
  fireEvent.click(list.getByRole("button", { name: /Talk 4/ }))
  expect(await screen.findByRole("dialog", { name: /Talk 4/ })).toBeTruthy()
  expect(screen.queryByRole("dialog", { name: "2 more events" })).toBeNull()
})

test("an Agenda change reloads the period that is already open", async () => {
  show()
  expect(await screen.findByTestId("agenda-block-m1")).toBeTruthy()
  e.list.mockResolvedValue({ account, items: [meeting({ id: "changed", title: "Changed in Google" })] })
  act(() => e.changes.mock.calls[0]?.[0]({ list: "agenda" }))
  expect(await screen.findByTestId("agenda-block-changed")).toBeTruthy()
  expect(screen.queryByTestId("agenda-block-m1")).toBeNull()
})

test("ended meetings remain on the calendar without appearing in the upcoming strip", async () => {
  const end = Date.now() - 60_000
  e.list.mockResolvedValue({ account, items: [meeting({ start: end - 30 * 60_000, end })] })
  show()
  expect(await screen.findByTestId("agenda-block-m1")).toBeTruthy()
  expect(screen.queryByTestId("agenda-strip")).toBeNull()
})

test("while another week loads, the calendar stays where it is and only a small ring says so", async () => {
  e.list.mockResolvedValue({ account, items: [meeting(ongoing())] })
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
  fireEvent.click(within(dialog).getByRole("button", { name: "Event actions" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Edit" }))
  const form = await screen.findByRole("dialog", { name: "Edit meeting" })
  const guests = within(form).getByRole("list", { name: "Guests" })
  expect(within(guests).getAllByRole("listitem").map((row) => row.textContent)).toEqual(["me@x.com", "ana@x.com", "rui@x.com"])
  expect(within(form).getByLabelText("People")).toHaveProperty("value", "")
})

test("the detail menu confirms deletion and refreshes the calendar after Google accepts it", async () => {
  const item = meeting({ recurring: true })
  e.list.mockResolvedValue({ account: { ...account, tasks: "ready" }, items: [item] })
  e.remove.mockResolvedValue(undefined)
  show()
  fireEvent.click(await screen.findByTestId("agenda-block-m1"))
  const detail = await screen.findByRole("dialog", { name: "Daily" })
  fireEvent.click(within(detail).getByRole("button", { name: "Event actions" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }))
  const confirm = within(await screen.findByRole("dialog", { name: "Delete meeting" }))
  expect(confirm.getByText(/Remove this occurrence/)).toBeTruthy()
  expect(e.remove).not.toHaveBeenCalled()
  e.list.mockResolvedValue({ account: { ...account, tasks: "ready" }, items: [] })
  fireEvent.click(confirm.getByRole("button", { name: "Delete" }))
  await waitFor(() => expect(screen.queryByTestId("agenda-block-m1")).toBeNull())
  expect(e.remove).toHaveBeenCalledExactlyOnceWith(item.id)
})

test("the calendar context menu opens with the context key and allows cancelling deletion", async () => {
  e.list.mockResolvedValue({ account: { ...account, tasks: "ready" }, items: [meeting()] })
  show()
  fireEvent.keyDown(await screen.findByTestId("agenda-block-m1"), { key: "F10", shiftKey: true })
  const menu = within(await screen.findByRole("menu", { name: "Event actions" }))
  expect(menu.getByRole("menuitem", { name: "Edit" })).toBeTruthy()
  fireEvent.click(menu.getByRole("menuitem", { name: "Delete" }))
  const confirm = within(await screen.findByRole("dialog", { name: "Delete meeting" }))
  fireEvent.click(confirm.getByRole("button", { name: "Cancel" }))
  expect(e.remove).not.toHaveBeenCalled()
  expect(screen.getByTestId("agenda-block-m1")).toBeTruthy()
})

test("an existing Google event can add a Meet link without changing the form", async () => {
  const item = meeting({ location: "Studio", description: "Weekly review" })
  const link = "https://meet.google.com/abc-defg-hij"
  e.list.mockResolvedValue({ account: { ...account, tasks: "ready" }, items: [item] })
  e.addConference.mockResolvedValue({ status: "pending", item: { ...item, meetPending: true } })
  e.conference.mockResolvedValue({ status: "ready", item: { ...item, link } })
  show()
  fireEvent.click(await screen.findByTestId("agenda-block-m1"))
  const detail = await screen.findByRole("dialog", { name: "Daily" })
  expect(within(detail).getByText("Studio")).toBeTruthy()
  expect(await within(detail).findByText("Weekly review")).toBeTruthy()
  fireEvent.click(within(detail).getByRole("button", { name: "Generate Google Meet link" }))
  expect(await within(detail).findByRole("button", { name: "Google Meet is preparing the link." })).toBeTruthy()
  await waitFor(() => expect(within(detail).getByRole("button", { name: "Join the call" })).toBeTruthy(), { timeout: 3500 })
  expect(e.addConference).toHaveBeenCalledOnce()
  expect(e.addConference).toHaveBeenCalledWith(item.id)
  expect(e.update).not.toHaveBeenCalled()
})

test("scheduling a Google meeting sends location, description and recurrence", async () => {
  e.list.mockResolvedValue({ account: { ...account, tasks: "ready" }, items: [meeting()] })
  show()
  await screen.findByTestId("agenda-block-m1")
  fireEvent.click(screen.getByRole("button", { name: "New meeting" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Schedule a meeting" }))
  const form = await screen.findByRole("dialog", { name: "New meeting" })
  fireEvent.change(within(form).getByLabelText("Title"), { target: { value: "Review" } })
  fireEvent.change(within(form).getByLabelText("Location"), { target: { value: "Studio" } })
  fireEvent.click(within(form).getByRole("button", { name: "Add a description or agenda" }))
  const description = await within(form).findByRole("textbox", { name: "Description" }) as HTMLElement & { editor: import("@tiptap/core").Editor }
  act(() => { description.editor.commands.setContent("<p><strong>Weekly review</strong></p>") })
  fireEvent.click(within(form).getByRole("button", { name: /Repeat/ }))
  fireEvent.click(await screen.findByRole("option", { name: "Weekly" }))
  fireEvent.click(within(form).getByRole("button", { name: "Create" }))
  await waitFor(() => expect(e.create).toHaveBeenCalledWith(expect.objectContaining({
    title: "Review", location: "Studio", description: "<p><strong>Weekly review</strong></p>", repeat: "weekly"
  })))
})

test("all-day scheduling replaces the time controls and keeps the manual call link", async () => {
  e.list.mockResolvedValue({ account: { ...account, tasks: "ready" }, items: [meeting()] })
  show()
  await screen.findByTestId("agenda-block-m1")
  fireEvent.click(screen.getByRole("button", { name: "New meeting" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Schedule a meeting" }))
  const form = within(await screen.findByRole("dialog", { name: "New meeting" }))
  fireEvent.change(form.getByLabelText("Title"), { target: { value: "Offsite" } })
  expect(form.getByRole("button", { name: "Time zone" })).toBeTruthy()
  fireEvent.click(form.getByRole("switch", { name: "All day" }))
  expect(form.queryByRole("button", { name: "Time zone" })).toBeNull()
  expect(form.getByText("End date")).toBeTruthy()
  fireEvent.click(form.getByRole("button", { name: /Video call/ }))
  fireEvent.click(await screen.findByRole("option", { name: "Use a meeting link" }))
  fireEvent.change(form.getByLabelText("Call link"), { target: { value: "https://zoom.us/j/1" } })
  fireEvent.click(form.getByRole("button", { name: "Create" }))
  await waitFor(() => expect(e.create).toHaveBeenCalledWith(expect.objectContaining({
    title: "Offsite", dateRange: { start: dayOf(Date.now()), end: addDays(dayOf(Date.now()), 1) }, link: "https://zoom.us/j/1"
  })))
})

test("guests are appended in order, deduplicated and removed before saving", async () => {
  show()
  fireEvent.click(await screen.findByRole("button", { name: "New meeting" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Schedule a meeting" }))
  const form = within(await screen.findByRole("dialog", { name: "New meeting" }))
  fireEvent.change(form.getByLabelText("Title"), { target: { value: "Review" } })
  const input = form.getByLabelText("People")
  fireEvent.change(input, { target: { value: "missing-address" } })
  fireEvent.keyDown(input, { key: "Enter" })
  expect(await form.findByText("Enter a valid email address.")).toBeTruthy()
  expect(e.create).not.toHaveBeenCalled()

  fireEvent.change(input, { target: { value: "first@example.com, second@example.com" } })
  fireEvent.keyDown(input, { key: "Enter" })
  expect(input).toHaveProperty("value", "")
  fireEvent.change(input, { target: { value: "FIRST@example.com; third@example.com" } })
  fireEvent.click(form.getByRole("button", { name: "Add guest" }))
  const guests = within(form.getByRole("list", { name: "Guests" }))
  expect(guests.getAllByRole("listitem").map((row) => row.textContent)).toEqual(["first@example.com", "second@example.com", "third@example.com"])
  fireEvent.click(guests.getByRole("button", { name: "Remove second@example.com" }))
  fireEvent.click(form.getByRole("button", { name: "Create" }))
  await waitFor(() => expect(e.create).toHaveBeenCalledWith(expect.objectContaining({ people: ["first@example.com", "third@example.com"] })))
})

test("a new meeting posts what was typed; the calendar's refusal stays in the dialog", async () => {
  show()
  fireEvent.click(await screen.findByRole("button", { name: "New meeting" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Schedule a meeting" }))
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

test("editing only the title leaves a large existing guest list out of the update", async () => {
  const people = Array.from({ length: 101 }, (_, index) => ({ email: `guest${index}@example.com` }))
  e.list.mockResolvedValue({ account, items: [meeting({ people })] })
  show()
  fireEvent.click(await screen.findByTestId("agenda-block-m1"))
  fireEvent.click(within(await screen.findByRole("dialog", { name: "Daily" })).getByRole("button", { name: "Event actions" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Edit" }))
  const form = within(await screen.findByRole("dialog", { name: "Edit meeting" }))
  fireEvent.change(form.getByLabelText("Title"), { target: { value: "Updated" } })
  fireEvent.click(form.getByRole("button", { name: "Save" }))
  await waitFor(() => expect(e.update).toHaveBeenCalledOnce())
  const patch = e.update.mock.calls[0]?.[1]
  expect(patch.title).toBe("Updated")
  expect(patch).not.toHaveProperty("people")
})

test("removing the final guest explicitly clears the list when saving", async () => {
  e.list.mockResolvedValue({ account, items: [meeting({ people: [{ email: "guest@example.com" }] })] })
  show()
  fireEvent.click(await screen.findByTestId("agenda-block-m1"))
  fireEvent.click(within(await screen.findByRole("dialog", { name: "Daily" })).getByRole("button", { name: "Event actions" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Edit" }))
  const form = within(await screen.findByRole("dialog", { name: "Edit meeting" }))
  fireEvent.click(form.getByRole("button", { name: "Remove guest@example.com" }))
  fireEvent.click(form.getByRole("button", { name: "Save" }))
  await waitFor(() => expect(e.update).toHaveBeenCalledWith("m1", expect.objectContaining({ people: [] })))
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

test("with no account the first answer offers to connect on every visit, and a failed account says so in plain words with a retry", async () => {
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
  clearResourceCache()
  e.list.mockResolvedValue({ account: { ...account, connector: "Notion", error: '{"code":"internal","message":"Tell the user…"}' }, items: [] })
  show()
  expect((await screen.findByRole("alert")).textContent).toBe("Couldn't read your calendar on Notion. Try again, or check the connection in Settings › Connectors.")
  expect(screen.queryByText(/Tell the user/)).toBeNull()
  expect(screen.queryByRole("button", { name: "Reconnect Google" })).toBeNull()
  e.list.mockResolvedValue({ account: { ...account, connector: "Notion" }, items: [] })
  fireEvent.click(screen.getByRole("button", { name: "Try again" }))
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
  expect(screen.getByText("Notion")).toBeTruthy()
  cleanup()
  e.list.mockResolvedValue({ account: { ...account, tasks: "failed", error: "Google Calendar sign-in expired. Connect again." }, items: [] })
  show()
  expect(await screen.findByRole("button", { name: "Reconnect Google" })).toBeTruthy()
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

test("with no client of their own, Connect goes through Zorel Cloud and shows the connection toast", async () => {
  e.list.mockResolvedValue({ account: null, items: [] })
  e.client.mockResolvedValue({ configured: true, clientId: "cloud", redirectUri: "x", fromEnv: false, cloud: true, team: false, canEdit: true })
  e.connect.mockResolvedValue({ authorizeUrl: "https://accounts.google.com/x" })
  e.google.mockResolvedValue({ configured: true, connected: false, email: null })
  await showFresh()
  fireEvent.click(await screen.findByRole("button", { name: "Connect" }))
  await waitFor(() => expect(e.open).toHaveBeenCalledWith("https://accounts.google.com/x"))
  expect(await screen.findByText("Finish signing in in your browser…")).toBeTruthy()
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

test("the Agenda hides Google tasks in every view while keeping all-day events", async () => {
  const day = dayOf(Date.now())
  const dateRange = { start: day, end: addDays(day, 1) }
  e.list.mockResolvedValue({
    account: { ...account, tasks: "ready" },
    items: [
      meeting({ id: "task:one", kind: "googleTask", title: "Send keys", dateRange }),
      meeting({ id: "all-day", title: "Team retreat", dateRange })
    ]
  })
  show()
  expect(await screen.findByRole("button", { name: "Team retreat" })).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Send keys" })).toBeNull()
  const views = screen.getByRole("radiogroup", { name: "Agenda view" })
  fireEvent.click(within(views).getByRole("radio", { name: "Day" }))
  expect(await within(screen.getByRole("group", { name: "All day" })).findByRole("button", { name: "Team retreat" })).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Send keys" })).toBeNull()
  fireEvent.click(within(views).getByRole("radio", { name: "Month" }))
  expect(await within(await screen.findByRole("grid")).findByRole("button", { name: "Team retreat" })).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Send keys" })).toBeNull()
})

test("the Agenda shows one notice for missing Google permissions and offers reconnection", async () => {
  e.list.mockResolvedValue({ account: { ...account, primaryOnly: true, tasks: "permission" }, items: [] })
  show()
  expect(await screen.findByText("Only the primary Google calendar is visible.")).toBeTruthy()
  expect(screen.queryByText(/No events|Allow read access/)).toBeNull()
  expect(screen.getByRole("button", { name: "Reconnect Google" })).toBeTruthy()
})

test("closing the Google tab unlocks reconnect, and Cancel stops a new attempt", async () => {
  const authorizeUrl = "https://accounts.google.com/x"
  const first = { closed: false, location: { replace: vi.fn() }, close: vi.fn() }
  const second = { closed: false, location: { replace: vi.fn() }, close: vi.fn() }
  e.reserveLogin.mockReturnValueOnce(first).mockReturnValueOnce(second)
  e.list.mockResolvedValue({ account: { ...account, primaryOnly: true, tasks: "permission" }, items: [] })
  e.client.mockResolvedValue({ configured: true, clientId: "cloud", redirectUri: "x", fromEnv: false, cloud: true, team: false, canEdit: true })
  e.google.mockResolvedValue({ configured: true, connected: true, email: account.email, connectionId: "unchanged" })
  e.connect.mockResolvedValue({ authorizeUrl })
  show()

  const reconnect = await screen.findByRole("button", { name: "Reconnect Google" }) as HTMLButtonElement
  fireEvent.click(reconnect)
  const waiting = await screen.findByText("Finish signing in in your browser…")
  expect(waiting.closest('[role="status"]')).toBeTruthy()
  expect(first.location.replace).toHaveBeenCalledWith(authorizeUrl)
  expect(reconnect.disabled).toBe(true)
  first.closed = true
  await waitFor(() => expect(reconnect.disabled).toBe(false), { timeout: 3500 })
  expect(screen.queryByText("Finish signing in in your browser…")).toBeNull()

  fireEvent.click(reconnect)
  await screen.findByText("Finish signing in in your browser…")
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
  expect(second.close).toHaveBeenCalled()
  expect(reconnect.disabled).toBe(false)
})

test("reconnecting through a limited Cloud authorization explains the blocker before opening Google", async () => {
  e.list.mockResolvedValue({ account: { ...account, primaryOnly: true, tasks: "permission" }, items: [] })
  e.client.mockResolvedValue({ configured: true, clientId: "cloud", redirectUri: "x", fromEnv: false, cloud: true, team: false, canEdit: true })
  e.google.mockResolvedValue({ configured: true, connected: true, email: account.email })
  e.connect.mockResolvedValue({ authorizeUrl: "https://accounts.google.com/x", limited: true })
  show()
  fireEvent.click(await screen.findByRole("button", { name: "Reconnect Google" }))
  expect(await screen.findByText("Zorel Cloud can currently connect only to your primary Google calendar.")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Reconnect Google" })).toBeNull()
  expect(screen.queryByText("Only the primary Google calendar is visible.")).toBeNull()
  expect(e.open).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: /google client/i }))
  expect(await screen.findByRole("dialog", { name: "Your Google client" })).toBeTruthy()
})

test("the Agenda sends Zorel Notes from a Meet event and opens tracking directly", async () => {
  const url = "https://meet.google.com/abc-defg-hij"
  const call = { id: "call", state: "ended", title: "Daily", failure: null, createdAt: noon() }
  e.list.mockResolvedValue({ account, items: [meeting({ link: url })] })
  e.meetingStart.mockResolvedValue(call)
  e.meetingDetail.mockResolvedValue({ meeting: call, segments: [{ seq: 0, startMs: 2000, text: "Publish the page." }], items: [] })
  show()
  fireEvent.click(await screen.findByTestId("agenda-block-m1"))
  fireEvent.click(within(await screen.findByRole("dialog", { name: "Daily" })).getByRole("button", { name: "Send Zorel Notes" }))
  expect(await screen.findByText("Publish the page.")).toBeTruthy()
  expect(screen.queryByRole("dialog")).toBeNull()
  expect(e.meetingStart).toHaveBeenCalledExactlyOnceWith({ url, title: "Daily" })
  expect(e.meetingDetail).toHaveBeenCalledWith("call", 0)
})

test("a refusal to send Zorel Notes stays in the event dialog", async () => {
  e.list.mockResolvedValue({ account, items: [meeting({ link: "https://meet.google.com/abc-defg-hij" })] })
  e.meetingStart.mockRejectedValueOnce(new Error("offline"))
  show()
  fireEvent.click(await screen.findByTestId("agenda-block-m1"))
  const detail = within(await screen.findByRole("dialog", { name: "Daily" }))
  fireEvent.click(detail.getByRole("button", { name: "Send Zorel Notes" }))
  expect(await detail.findByRole("alert")).toBeTruthy()
  expect(detail.getByRole("button", { name: "Send Zorel Notes" })).toHaveProperty("disabled", false)
  expect(e.meetingDetail).not.toHaveBeenCalled()
})

test("sending by an external link shows an empty, dismissible form", async () => {
  const url = "https://meet.google.com/abc-defg-hij"
  e.meetingStart.mockResolvedValue({ id: "call", state: "joining", title: "", failure: null, createdAt: noon() })
  show()
  const open = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "New meeting" }))
    fireEvent.click(await screen.findByRole("menuitem", { name: "Send Zorel Notes" }))
    return within(await screen.findByRole("dialog", { name: "Meeting bot" }))
  }
  const first = await open()
  expect(first.getByLabelText("Google Meet link")).toHaveProperty("value", "")
  fireEvent.click(first.getByRole("button", { name: "Close" }))
  expect(screen.queryByRole("dialog", { name: "Meeting bot" })).toBeNull()
  expect(e.meetingStart).not.toHaveBeenCalled()
  const form = await open()
  fireEvent.change(form.getByLabelText("Google Meet link"), { target: { value: url } })
  fireEvent.click(form.getByRole("button", { name: "Send Zorel Notes" }))
  const toast = (await screen.findByText("Request sent.")).closest('[role="status"]') as HTMLElement
  fireEvent.click(within(toast).getByRole("button", { name: "Close" }))
  expect(screen.queryByText("Request sent.")).toBeNull()
  expect(screen.getAllByRole("button", { name: "Meeting history" })).toHaveLength(1)
  expect(e.meetingStart).toHaveBeenCalledExactlyOnceWith({ url })
})

test("sending with an expired Zorel Notes session asks for reauthentication", async () => {
  e.meetingSettings.mockResolvedValue({ enabled: true, canEdit: true, accountConfigured: true })
  e.meetingStart.mockRejectedValueOnce(new EngineError("sign-in required", {
    _tag: "MeetingStartConflict", reason: "signin_required"
  }))
  show()
  fireEvent.click(await screen.findByRole("button", { name: "New meeting" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Send Zorel Notes" }))
  const form = within(await screen.findByRole("dialog", { name: "Meeting bot" }))
  fireEvent.change(form.getByLabelText("Google Meet link"), { target: { value: "https://meet.google.com/abc-defg-hij" } })
  e.meetingSettings.mockResolvedValue({ enabled: true, canEdit: true, accountConfigured: false, accountNeedsSignIn: true })
  fireEvent.click(form.getByRole("button", { name: "Send Zorel Notes" }))
  // The sign-in opens at once, over what was being sent.
  const dialog = within(await screen.findByRole("dialog", { name: "Authenticate Zorel Notes" }))
  expect(form.getByText(/has to be signed in to Google/)).toBeTruthy()
  expect(screen.queryByText("Request sent.")).toBeNull()
  fireEvent.click(dialog.getByRole("button", { name: "Save simulated session" }))
  expect(await screen.findByRole("dialog", { name: "Meeting bot" })).toBeTruthy()
})

test("with nobody signed in, sending Zorel Notes starts by the sign-in, then asks for the link", async () => {
  e.meetingSettings.mockResolvedValue({ enabled: true, canEdit: true, accountConfigured: false })
  show()
  expect(await screen.findByText("Zorel Notes only joins meetings after you sign it in to Google.")).toBeTruthy()
  fireEvent.click(await screen.findByRole("button", { name: "New meeting" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Send Zorel Notes" }))
  expect(screen.queryByRole("dialog", { name: "Meeting bot" })).toBeNull()
  fireEvent.click(within(await screen.findByRole("dialog", { name: "Authenticate Zorel Notes" })).getByRole("button", { name: "Save simulated session" }))
  expect(await screen.findByRole("dialog", { name: "Meeting bot" })).toBeTruthy()
})

test("the meeting detail explains a Meet refusal and stops showing circular progress", async () => {
  const failed = { id: "refused", state: "failed", title: "Weekly sync", failure: "refused", createdAt: noon(), startedAt: null }
  e.meetingList.mockResolvedValue([failed])
  e.meetingDetail.mockResolvedValue({ meeting: failed, segments: [], items: [] })
  show("/agenda?requests=refused")
  const label = await screen.findByText("Google Meet denied entry")
  const status = label.closest('[role="status"]')!
  expect(within(status as HTMLElement).getByText(/Check the meeting’s guest access/)).toBeTruthy()
  expect(status.querySelector(".zr-spinner")).toBeNull()
})

test("retrying a failed meeting opens the new attempt and shows a toast", async () => {
  const failed = { id: "failed", state: "failed", title: "Weekly sync", failure: "page_not_recognised", createdAt: noon(), startedAt: null }
  const next = { ...failed, id: "retry", state: "joining", failure: null }
  e.meetingList.mockResolvedValue([failed])
  e.meetingDetail.mockImplementation(async (id: string) => ({ meeting: id === failed.id ? failed : next, segments: [], items: [] }))
  e.meetingRetry.mockResolvedValue(next)
  show("/agenda?requests=failed")
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }))
  expect(e.meetingRetry).toHaveBeenCalledExactlyOnceWith("failed")
  expect(await screen.findByText("Request sent.")).toBeTruthy()
  await waitFor(() => expect(e.meetingDetail).toHaveBeenCalledWith("retry", 0))
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
})

test("the requests view shows admission status and can cancel while details are unavailable", async () => {
  const waiting = { id: "waiting", state: "waiting_room", title: "Weekly sync", failure: null, createdAt: noon(), startedAt: null }
  e.meetingList.mockResolvedValue([waiting])
  e.meetingDetail.mockRejectedValueOnce(new Error("offline"))
  e.meetingLeave.mockResolvedValue(undefined)
  show()
  fireEvent.click(await screen.findByRole("button", { name: "Meeting history" }))
  expect(await screen.findByText("Waiting for someone to admit Zorel Notes")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Weekly sync" }))
  expect(await screen.findByText(/Couldn't update the meeting details/)).toBeTruthy()
  expect(screen.getByText(/Ask the host to accept/).closest('[role="status"]')?.querySelector(".zr-spinner")).toBeTruthy()

  const ended = { ...waiting, state: "ended", ending: "asked" }
  e.meetingList.mockResolvedValue([ended])
  e.meetingDetail.mockResolvedValue({ meeting: ended, segments: [], items: [] })
  fireEvent.click(screen.getByRole("button", { name: "Cancel request" }))
  expect(e.meetingLeave).toHaveBeenCalledWith("waiting")
  expect(await screen.findByText("Cancelled")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Cancel request" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Meeting history" }))
  expect(await screen.findByRole("heading", { name: "Meeting history" })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Agenda" })).toBeTruthy()
})

test("meeting history keeps its layout during the first load and uses the last results on return", async () => {
  const waiting = { id: "waiting", state: "waiting_room", title: "Weekly sync", failure: null, createdAt: noon() }
  let finishLoad!: (meetings: unknown[]) => void
  e.meetingList.mockReturnValueOnce(new Promise((resolve) => { finishLoad = resolve }))
  show()
  fireEvent.click(await screen.findByRole("button", { name: "Meeting history" }))

  expect(screen.getByRole("heading", { name: "In progress" })).toBeTruthy()
  expect(screen.getByRole("heading", { name: "Recent meetings" })).toBeTruthy()
  expect(screen.queryByText("No requests in progress.")).toBeNull()
  expect(screen.getByRole("button", { name: "Agenda" })).toBeTruthy()
  await waitFor(() => expect(e.meetingList).toHaveBeenCalledTimes(1))
  finishLoad([waiting])
  expect(await screen.findByText("Weekly sync")).toBeTruthy()

  fireEvent.click(screen.getByRole("button", { name: "Agenda" }))
  expect(await screen.findByTestId("agenda-block-m1")).toBeTruthy()
  e.meetingList.mockReturnValueOnce(new Promise(() => {}))
  fireEvent.click(screen.getByRole("button", { name: "Meeting history" }))
  expect(screen.getByText("Weekly sync")).toBeTruthy()
  expect(screen.queryByText("Loading")).toBeNull()
  await waitFor(() => expect(e.meetingList).toHaveBeenCalledTimes(2))
})

test("history hides the empty active group and searches meeting titles without accents", async () => {
  const call = { state: "ended", failure: null, createdAt: noon() }
  e.meetingList.mockResolvedValue([{ ...call, id: "one", title: "Revisão" }, { ...call, id: "two", title: "Daily" }])
  show()
  fireEvent.click(await screen.findByRole("button", { name: "Meeting history" }))
  await screen.findByRole("button", { name: "Daily" })
  expect(screen.queryByRole("heading", { name: "In progress" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Search meetings" }))
  fireEvent.change(screen.getByRole("searchbox", { name: "Search meetings" }), { target: { value: "revisao" } })
  expect(screen.getByRole("button", { name: "Revisão" })).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Daily" })).toBeNull()
})

test("meeting details find transcript phrases and save Markdown after reviewing an AI suggestion", async () => {
  const call = { id: "call", state: "ended", title: "Daily", failure: null, createdAt: noon() }
  e.meetingList.mockResolvedValue([call])
  e.meetingDetail.mockResolvedValue({ meeting: call, notesMarkdown: "Original notes.", items: [], segments: [
    { seq: 0, startMs: 2000, speaker: "Lia", text: "Revisão do calendário" },
    { seq: 1, startMs: 4000, speaker: "Lia", text: "Publicar a página" },
    { seq: 2, startMs: 6000, speaker: null, text: "Podemos publicar amanhã." }
  ] })
  e.models.mockResolvedValue([
    { id: "claude-cli/sonnet", name: "Sonnet", provider: "claude-cli", kind: "subscription", available: true },
    { id: "claude-cli/opus", name: "Opus", provider: "claude-cli", kind: "subscription", available: true }
  ])
  e.reviseNotes.mockRejectedValueOnce(new EngineError("provider failed", {
    _tag: "MeetingNotesRevisionFailed", reason: "billing", until: null
  }))
  e.reviseNotes.mockResolvedValue({ markdown: "## Decisions\n\n- Keep the calendar." })
  e.saveNotes.mockImplementation(async (_id: string, value: { markdown: string }) => ({ markdown: value.markdown }))
  show("/agenda?requests=call")
  await screen.findByText("Original notes.")
  expect(screen.getAllByText("Lia")).toHaveLength(2) // who was there, and one turn for what was said in a row
  expect(screen.getByText("Unknown speaker")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Search transcript" }))
  fireEvent.change(screen.getByRole("searchbox", { name: "Search transcript" }), { target: { value: "revisao" } })
  expect(screen.getByText("1 of 1")).toBeTruthy()
  expect(screen.queryByText(/Publicar a página/)).toBeNull()

  const field = await screen.findByLabelText("Edit Markdown") as HTMLElement & { editor: import("@tiptap/core").Editor }
  act(() => { field.editor.commands.setContent("<p><strong>Edited notes</strong></p>") })
  fireEvent.click(screen.getByRole("button", { name: "Revise with AI" }))
  expect(await screen.findByRole("button", { name: /choose model.*Sonnet/i })).toBeTruthy()
  fireEvent.change(await screen.findByLabelText("What should change?"), { target: { value: "List decisions" } })
  fireEvent.click(screen.getByRole("button", { name: "Generate suggestion" }))
  expect((await screen.findByRole("alert")).textContent).toContain("insufficient credits or a billing issue")
  expect(screen.getByLabelText("What should change?")).toHaveProperty("value", "List decisions")
  fireEvent.click(screen.getByRole("button", { name: "Generate suggestion" }))
  expect(await screen.findByRole("heading", { name: "Suggested notes" })).toBeTruthy()
  expect(e.reviseNotes).toHaveBeenCalledWith("call", { model: "claude-cli/sonnet", markdown: "**Edited notes**\n", instruction: "List decisions" })
  // the typed edit saves by itself; the suggestion is not saved until it is applied
  await waitFor(() => expect(e.saveNotes).toHaveBeenCalledWith("call", { previous: "Original notes.", markdown: "**Edited notes**\n" }), { timeout: 4000 })
  expect(e.saveNotes).not.toHaveBeenCalledWith("call", expect.objectContaining({ markdown: "## Decisions\n\n- Keep the calendar." }))
  fireEvent.click(screen.getByRole("button", { name: "Apply to draft" }))
  expect(screen.getByRole("heading", { name: "Decisions" })).toBeTruthy()
  // notes save by themselves a moment after the last change
  await waitFor(() => expect(e.saveNotes).toHaveBeenCalledWith("call", { previous: "**Edited notes**\n", markdown: "## Decisions\n\n- Keep the calendar." }), { timeout: 4000 })
  expect(await screen.findByText("Saved")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull()
  expect(screen.getByLabelText("Edit Markdown").textContent).toContain("Keep the calendar.")
})

test("a citation shows when it was said, and pressing it marks that speech in the transcript", async () => {
  const call = { id: "call", state: "ended", title: "Daily", failure: null, createdAt: noon(), startedAt: noon(), endedAt: noon() + 45 * 60_000 }
  e.meetingList.mockResolvedValue([call])
  e.meetingDetail.mockResolvedValue({ meeting: call, notesMarkdown: "- Ship on Friday [↗](zorel:segment/2,3)\n- Cited nowhere [↗](zorel:segment/99)", items: [], segments: [
    { seq: 0, startMs: 2000, speaker: "Lia", text: "Bom dia." },
    { seq: 1, startMs: 1_649_000, speaker: "Caio", text: "Publicamos na sexta." },
    { seq: 2, startMs: 1_660_000, speaker: "Lia", text: "Combinado." }
  ] })
  const scrolled = vi.fn()
  const original = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView")
  Object.defineProperty(Element.prototype, "scrollIntoView", { value: function (this: Element) { scrolled(this.textContent) }, configurable: true })
  try {
    show("/agenda?requests=call")
    const notes = await screen.findByLabelText("Edit Markdown")
    await waitFor(() => expect(notes.querySelector("[data-time]")?.getAttribute("data-time")).toBe("27:29 +1"))
    expect(notes.querySelectorAll("[data-time]")).toHaveLength(1) // a line that is not there has no time to show
    expect(screen.getByText("Lia, Caio")).toBeTruthy()
    expect(screen.getByText(/^45/)).toBeTruthy()
    // a search would hide what was cited: it closes
    fireEvent.click(screen.getByRole("button", { name: "Search transcript" }))
    fireEvent.change(screen.getByRole("searchbox", { name: "Search transcript" }), { target: { value: "bom dia" } })
    expect(screen.queryByText("Publicamos na sexta.")).toBeNull()
    fireEvent.click(notes.querySelector("[data-time]")!)
    expect(screen.queryByRole("searchbox", { name: "Search transcript" })).toBeNull()
    expect(screen.getByText("Publicamos na sexta.").className).toContain("bg-accent-soft")
    expect(scrolled).toHaveBeenLastCalledWith("Publicamos na sexta.")
    // pressed again after scrolling away: shown again
    const before = scrolled.mock.calls.length
    fireEvent.click(notes.querySelector("[data-time]")!)
    expect(scrolled.mock.calls.length).toBe(before + 1)
  } finally {
    if (original) Object.defineProperty(Element.prototype, "scrollIntoView", original)
    else Reflect.deleteProperty(Element.prototype, "scrollIntoView")
  }
})

test("a finished transcript opens at its start; one still going opens at its end", async () => {
  const height = Object.getOwnPropertyDescriptor(Element.prototype, "scrollHeight")
  Object.defineProperty(Element.prototype, "scrollHeight", { get: () => 900, configurable: true })
  try {
    for (const [state, top] of [["ended", 0], ["in_call", 900]] as const) {
      const call = { id: "call", state, title: "Daily", failure: null, createdAt: noon() }
      e.meetingList.mockResolvedValue([call])
      e.meetingDetail.mockResolvedValue({ meeting: call, notesMarkdown: "Notes.", items: [], segments: [{ seq: 0, startMs: 2000, speaker: "Lia", text: "Bom dia." }] })
      show("/agenda?requests=call")
      expect((await screen.findByText("Bom dia.")).closest(".fade-scroll")).toHaveProperty("scrollTop", top)
      cleanup()
    }
  } finally {
    if (height) Object.defineProperty(Element.prototype, "scrollHeight", height)
  }
})

test("a meeting is renamed from its title, once, and a refusal puts the old name back", async () => {
  const call = { id: "call", state: "ended", title: "Daily", failure: null, createdAt: noon() }
  e.meetingList.mockResolvedValue([call])
  e.meetingDetail.mockResolvedValue({ meeting: call, notesMarkdown: "Notes.", items: [], segments: [] })
  e.meetingRename.mockResolvedValueOnce({ ...call, title: "Launch" }).mockRejectedValueOnce(new Error("offline"))
  show("/agenda?requests=call")
  expect(await screen.findByRole("heading", { level: 1, name: "Daily" })).toBeTruthy() // the breadcrumb says which meeting
  const rename = async (from: string, to: string) => {
    fireEvent.click(await screen.findByRole("button", { name: from }))
    const field = screen.getByLabelText("Meeting title")
    fireEvent.change(field, { target: { value: to } })
    fireEvent.keyDown(field, { key: "Enter" })
    fireEvent.blur(field)
  }
  await rename("Daily", " Launch ")
  await waitFor(() => expect(e.meetingRename).toHaveBeenCalledWith("call", "Launch"))
  expect(e.meetingRename).toHaveBeenCalledTimes(1)
  await rename("Launch", "Other")
  expect((await screen.findByRole("alert")).textContent).toContain("Couldn't rename the meeting. Try again.")
  expect(screen.queryByRole("button", { name: "Other" })).toBeNull()
})

test("Start now waits for the Meet link after creating a single calendar event", async () => {
  const item = meeting({ id: "instant", title: "Quick meeting" })
  e.startNow.mockResolvedValue({ item, status: "pending" })
  e.conference.mockResolvedValue({ item: { ...item, link: "https://meet.google.com/abc-defg-hij" }, status: "ready" })
  show("/agenda?requests=")
  fireEvent.click(await screen.findByRole("button", { name: "New meeting" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Start now" }))
  const open = await screen.findByRole("button", { name: "Open Google Meet" })
  expect(screen.getByLabelText("Google Meet link")).toHaveProperty("value", "https://meet.google.com/abc-defg-hij")
  fireEvent.click(open)
  expect(e.open).toHaveBeenCalledWith("https://meet.google.com/abc-defg-hij")
  expect(e.startNow).toHaveBeenCalledTimes(1)
  expect(e.startNow).toHaveBeenCalledWith({ title: "Quick meeting", requestId: expect.stringMatching(/^[a-f0-9]{32}$/) })
  expect(e.conference).toHaveBeenCalledWith("instant")
  const writeText = vi.fn().mockResolvedValue(undefined)
  const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
  try {
    const dialog = screen.getByRole("dialog", { name: "Meeting created" })
    fireEvent.click(within(dialog).getByRole("button", { name: "Copy" }))
    expect(writeText).toHaveBeenCalledWith("https://meet.google.com/abc-defg-hij")
    expect(await within(dialog).findByRole("button", { name: "Copied" })).toBeTruthy()
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }))
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Meeting created" })).toBeNull())
  } finally {
    if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard)
    else Reflect.deleteProperty(navigator, "clipboard")
  }
})

test("a finished meeting without notes offers to write them; the notes appear when the model is done", async () => {
  const call = { id: "call", state: "ended", title: "Daily", failure: null, createdAt: noon() }
  const segments = [{ seq: 0, startMs: 2000, speaker: "Lia", text: "Vamos publicar amanhã." }]
  e.meetingList.mockResolvedValue([call])
  e.meetingDetail.mockResolvedValue({ meeting: call, notesMarkdown: null, items: [], segments })
  e.generateNotes.mockResolvedValue({ meeting: call, notesMarkdown: "## Summary\n\nPublish tomorrow.", items: [], segments: [] })
  show("/agenda?requests=call")
  fireEvent.click(await screen.findByRole("button", { name: "Write notes" }))
  await waitFor(() => expect(e.generateNotes).toHaveBeenCalledWith("call"))
  await screen.findByText("Publish tomorrow.")
  expect(screen.queryByRole("button", { name: "Write notes" })).toBeNull()
})

test("while the server writes the notes the screen says so and offers nothing, and a failed run says it failed", async () => {
  const call = { id: "call", state: "ended", title: "Daily", failure: null, createdAt: noon() }
  const segments = [{ seq: 0, startMs: 2000, speaker: "Lia", text: "Vamos publicar amanhã." }]
  e.meetingList.mockResolvedValue([call])
  e.meetingDetail.mockResolvedValue({ meeting: call, notesMarkdown: null, items: [], segments, notesStatus: "generating" })
  show("/agenda?requests=call")
  expect((await screen.findAllByText("Writing the notes…")).length).toBeGreaterThan(0)
  expect(screen.queryByRole("button", { name: "Write notes" })).toBeNull()
})

test("a run that failed says so and lets the person try again", async () => {
  const call = { id: "call", state: "ended", title: "Daily", failure: null, createdAt: noon() }
  e.meetingList.mockResolvedValue([call])
  e.meetingDetail.mockResolvedValue({ meeting: call, notesMarkdown: null, items: [], segments: [{ seq: 0, startMs: 2000, speaker: "Lia", text: "Oi." }], notesStatus: "failed" })
  show("/agenda?requests=call")
  expect((await screen.findByText("Couldn't write the notes. Try again.")).getAttribute("role")).toBe("alert")
  expect(screen.getByRole("button", { name: "Write notes" })).toBeTruthy()
})

test("the Actions tab lists the points of a meeting and dismisses one", async () => {
  const call = { id: "call", state: "ended", title: "Daily", failure: null, createdAt: noon() }
  const items = [
    { id: "i1", meetingId: "call", kind: "action", text: "Send the deck", owner: "Bia", due: null, segments: [0], status: "open" },
    { id: "i2", meetingId: "call", kind: "decision", text: "Ship on Friday", owner: null, due: null, segments: [1], status: "open" }
  ]
  e.meetingList.mockResolvedValue([call])
  e.meetingDetail.mockResolvedValue({ meeting: call, notesMarkdown: "Notes.", items, segments: [] })
  e.setItemsStatus.mockResolvedValue({ meeting: call, notesMarkdown: "Notes.", items: [{ ...items[0], status: "dismissed" }, items[1]], segments: [] })
  show("/agenda?requests=call")
  await screen.findByText("Notes.")
  fireEvent.click(screen.getByRole("tab", { name: /^Actions/ }))
  expect(await screen.findByText("Send the deck")).toBeTruthy()
  expect(screen.queryByText("Ship on Friday")).toBeNull() // decisions stay in the notes
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }))
  await waitFor(() => expect(e.setItemsStatus).toHaveBeenCalledWith("call", ["i1"], "dismissed"))
  expect(await screen.findByRole("button", { name: "Restore" })).toBeTruthy()
})

test("a finished meeting is deleted from the history only after the dialog confirms", async () => {
  const call = { id: "call", state: "ended", title: "Daily", failure: null, createdAt: noon() }
  e.meetingList.mockResolvedValueOnce([call]).mockResolvedValue([])
  e.removeRecord.mockResolvedValue(undefined)
  show("/agenda?requests=")
  fireEvent.click(await screen.findByRole("button", { name: /^More actions for/ }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Delete meeting" }))
  expect(e.removeRecord).not.toHaveBeenCalled()
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }))
  await waitFor(() => expect(e.removeRecord).toHaveBeenCalledWith("call"))
})

test("Start now with no calendar connected offers to connect instead of retrying", async () => {
  e.startNow.mockRejectedValue({ body: { message: "Google Calendar isn't connected." } })
  e.google.mockResolvedValue({ connected: false })
  show("/agenda?requests=")
  fireEvent.click(await screen.findByRole("button", { name: "New meeting" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Start now" }))
  const dialog = await screen.findByRole("dialog", { name: "Start now" })
  expect(await within(dialog).findByRole("button", { name: "Connect" })).toBeTruthy()
  expect(within(dialog).queryByRole("button", { name: "Try again" })).toBeNull()
  expect(within(dialog).queryByText("Google Calendar isn't connected.")).toBeNull()
})
