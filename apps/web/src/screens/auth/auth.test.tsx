// The sign-in screens: an empty submit stops with a named message, a refusal lands on its own field, an invitation link
// fills the code in, and the lattice puts the Z where the logo has it.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { AuthScreen } from "."
import { send } from "./api"
import { FORMS, KINDS, kindOfPath } from "./forms"
import { centre, dab, FADE_MS, pitch, RAMP, shade, sweep, wave, zCells } from "./hive-rules"

const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }))
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

beforeEach(() => {
  vi.stubGlobal("location", { ...window.location, search: "", assign: vi.fn() })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test("an empty submit sends nothing and names the field", async () => {
  const post = answer(200, { ok: true })
  vi.stubGlobal("fetch", post)
  render(<AuthScreen kind="login" />)
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }))
  expect(await screen.findByText("E-mail is required.")).toBeTruthy()
  expect(post).not.toHaveBeenCalled()
})

test("a refusal lands on the field it is about, and nothing is cleared", async () => {
  vi.stubGlobal("fetch", answer(401, { error: "bad_login" }))
  render(<AuthScreen kind="login" />)
  type("E-mail", "bia@x.test")
  type("Password", "not-the-password-1")
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }))
  expect(await screen.findByText("Wrong e-mail or password.")).toBeTruthy()
  expect((screen.getByLabelText("E-mail") as HTMLInputElement).value).toBe("bia@x.test")
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Password")))
})

test("a sign-in that works goes to the app", async () => {
  vi.stubGlobal("fetch", answer(200, { ok: true }))
  render(<AuthScreen kind="login" />)
  type("E-mail", "bia@x.test")
  type("Password", "a-long-enough-password")
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }))
  await waitFor(() => expect(location.assign).toHaveBeenCalledWith("/"))
})

test("an invitation link is the code: no field for it, and it goes with the form", async () => {
  vi.stubGlobal("location", { ...window.location, search: "?code=ABCD-1234", assign: vi.fn() })
  const post = answer(200, { ok: true })
  vi.stubGlobal("fetch", post)
  render(<AuthScreen kind="join" />)
  expect(screen.queryByLabelText("Invitation code")).toBeNull()
  type("Your name", "Bia")
  type("E-mail", "bia@x.test")
  type("Password", "a-long-enough-password")
  fireEvent.click(screen.getByRole("button", { name: "Create my account" }))
  await waitFor(() => expect(post).toHaveBeenCalled())
  const body = JSON.parse((post.mock.calls[0] as unknown as [string, { body: string }])[1].body) as Record<string, string>
  expect(body.code).toBe("ABCD-1234")
})

test("a sign-up opened without its link says so and offers no form", () => {
  render(<AuthScreen kind="join" />)
  expect(screen.getByText("This page opens from an invitation link. Ask your admin for one.")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Create my account" })).toBeNull()
})

test("the password counts toward its minimum and can be shown", () => {
  vi.stubGlobal("location", { ...window.location, search: "?code=ABCD-1234", assign: vi.fn() })
  render(<AuthScreen kind="join" />)
  type("Password", "short")
  expect(screen.getByText("5 of 12 characters")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Show" }))
  expect((screen.getByLabelText("Password") as HTMLInputElement).type).toBe("text")
})

test("send: a network failure and an unknown error read as the form's own", async () => {
  expect(await send("login", {}, vi.fn(async () => { throw new Error("offline") }) as never)).toEqual({ ok: false, error: "network" })
  expect(await send("login", {}, answer(500, { error: "boom" }) as never)).toEqual({ ok: false, error: "server_error" })
})

test("paths open their screen; every form has a title, a button and a way to the next", () => {
  expect(KINDS.map((k) => kindOfPath(`/${k}`))).toEqual([...KINDS])
  expect(kindOfPath("/")).toBeUndefined()
  for (const k of KINDS) expect(FORMS[k].links.length).toBeGreaterThan(0)
})

test("the Z is the logo's seven cells: three on top, the diagonal between, three below, all on the grid", () => {
  const s = 14
  const z = zCells(s, 10, 20)
  expect(z).toHaveLength(7)
  expect(z.slice(0, 3).map((c) => c.x)).toEqual(z.slice(4).map((c) => c.x))
  expect(z[3]!.x).toBeCloseTo((z[1]!.x + z[2]!.x) / 2)
  expect(z[0]).toMatchObject(centre(s, 10, 20))
})

test("a touch lights cells by distance on one ramp, the edge roughened per cell, a ring lights where it passes", () => {
  const steps = [0, 1, 2, 3, 4].map((d) => dab(d, 0.5))
  expect(steps).toEqual([...steps].sort((a, b) => b - a))
  expect(dab(0, 1)).toBe(1)
  expect(dab(1, 0.9)).toBeGreaterThan(dab(1, 0.1))
  expect(shade(1).fill).toBe(RAMP[RAMP.length - 1])
  expect(shade(0.05).fill).toBe(RAMP[0])
  expect(wave(100, 100, 14, 1)).toBeGreaterThan(wave(100, 130, 14, 1))
  expect(wave(100, 400, 14, 1)).toBeLessThan(0)
  expect(sweep(0, 800, 900).x).toBeLessThan(sweep(1, 800, 900).x)
  expect(FADE_MS).toBeGreaterThan(0)
  expect(pitch(400)).toBe(11)
  expect(pitch(9999)).toBe(18)
})
