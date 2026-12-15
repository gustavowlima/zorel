// The sign-in screens: an empty submit stops with a named message, a refusal lands on its own field, an invitation link
// fills the code in, and the backdrop's lighting is pure geometry.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { AuthScreen } from "."
import { send } from "./api"
import { FORMS, KINDS, kindOfPath } from "./forms"
import { dab, FADE_MS, pitch, RAMP, shade, sweep, wave } from "./hive-rules"

// The page also asks the server whether it waits for its first owner (an owner exists here); only the posts are counted.
const STATE = "/auth/state"
const answer = (status: number, body: unknown) =>
  vi.fn(async (url: string) => (url === STATE ? new Response(JSON.stringify({ firstRun: false })) : new Response(JSON.stringify(body), { status })))
const posts = (f: ReturnType<typeof answer>) => f.mock.calls.filter(([url]) => url !== STATE)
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
  expect(posts(post)).toHaveLength(0)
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
  await waitFor(() => expect(posts(post)).toHaveLength(1))
  const body = JSON.parse((posts(post)[0] as unknown as [string, { body: string }])[1].body) as Record<string, string>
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

test("a touch lights cells by distance on one ramp, the edge roughened per cell, a ring lights where it passes", () => {
  const steps = [0, 1, 2, 3, 4].map((d) => dab(d, 0.5))
  expect(steps).toEqual([...steps].sort((a, b) => b - a))
  expect(dab(0, 1)).toBe(1)
  expect(dab(1, 0.9)).toBeGreaterThan(dab(1, 0.1))
  expect(shade(1).step).toBe(RAMP.length - 1)
  expect(shade(0.05).step).toBe(0)
  expect(wave(100, 100, 14, 1)).toBeGreaterThan(wave(100, 130, 14, 1))
  expect(wave(100, 400, 14, 1)).toBeLessThan(0)
  expect(sweep(0, 800, 900).x).toBeLessThan(sweep(1, 800, 900).x)
  expect(FADE_MS).toBeGreaterThan(0)
  expect(pitch(400)).toBe(11)
  expect(pitch(9999)).toBe(18)
})

test("a server waiting for its first owner shows no link to sign in", async () => {
  vi.stubGlobal("location", { ...window.location, search: "?code=ABCD-1234", assign: vi.fn() })
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ firstRun: true }))))
  render(<AuthScreen kind="join" />)
  expect(screen.queryByRole("link")).toBeNull() // no link until the server answers, so none flashes in and out
  await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled())
  await new Promise((r) => setTimeout(r, 20))
  expect(screen.queryByRole("link")).toBeNull()
})

test("with an owner, the sign-up links to sign in", async () => {
  vi.stubGlobal("location", { ...window.location, search: "?code=ABCD-1234", assign: vi.fn() })
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ firstRun: false }))))
  render(<AuthScreen kind="join" />)
  expect((await screen.findByRole("link")).getAttribute("href")).toBe("/login")
})

test("a refused field shakes its input, again on each refusal, and stays still when motion is off", async () => {
  const shake = vi.fn()
  HTMLElement.prototype.animate = shake
  vi.stubGlobal("matchMedia", () => ({ matches: false }))
  window.matchMedia = matchMedia
  vi.stubGlobal("fetch", answer(200, { ok: true }))
  render(<AuthScreen kind="login" />)
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }))
  await waitFor(() => expect(shake).toHaveBeenCalledTimes(1))
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }))
  await waitFor(() => expect(shake).toHaveBeenCalledTimes(2))
  document.documentElement.dataset.motion = "off"
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }))
  await waitFor(() => expect(screen.getByLabelText("E-mail").getAttribute("aria-invalid")).toBe("true"))
  expect(shake).toHaveBeenCalledTimes(2)
  delete document.documentElement.dataset.motion
})
