// The sign-in screens: an empty submit stops with a named message, a refusal lands on its own field, an invitation link
// fills the code in, and whoever signed in here before is asked only for the password.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { AuthScreen } from "."
import { send } from "./api"
import { FORMS, KINDS, kindOfPath } from "./forms"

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
  localStorage.clear()
  vi.unstubAllGlobals()
})

test("an empty submit sends nothing and names the field", async () => {
  const post = answer(200, { ok: true })
  vi.stubGlobal("fetch", post)
  render(<AuthScreen kind="login" />)
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }))
  expect(await screen.findByText("E-mail is required.")).toBeTruthy()
  expect(posts(post)).toHaveLength(0)
  expect(screen.queryByRole("meter")).toBeNull()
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
  await waitFor(() => expect(location.assign).toHaveBeenCalledWith("/")) // it goes on a moment after the answer: not past this test
})

test("a sign-up opened without its link says so and offers no form", () => {
  render(<AuthScreen kind="join" />)
  expect(screen.getByText("This page opens from an invitation link. Ask your admin for one.")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Create my account" })).toBeNull()
})

test("a new password shows its strength and can be shown", () => {
  vi.stubGlobal("location", { ...window.location, search: "?code=ABCD-1234", assign: vi.fn() })
  render(<AuthScreen kind="join" />)
  type("Password", "short")
  expect(screen.getByRole("meter").getAttribute("aria-valuetext")).toBe("Very weak")
  expect(screen.getByLabelText("Password").getAttribute("aria-describedby")?.split(" ")).toContain(screen.getByText("Use 12 or more characters").id)
  fireEvent.click(screen.getByRole("button", { name: "Show" }))
  expect((screen.getByLabelText("Password") as HTMLInputElement).type).toBe("text")
})

test("reset asks for an e-mail only when the account has none, and the meter uses it", async () => {
  vi.stubGlobal("fetch", answer(400, { error: "bad_email" }))
  render(<AuthScreen kind="reset" />)
  expect(screen.queryByLabelText("E-mail")).toBeNull()
  type("Reset code", "ABCD-1234")
  type("Password", "joaopedro-7391-zq") // gitleaks:allow
  fireEvent.click(screen.getByRole("button", { name: "Set password" }))
  expect(await screen.findByText(/This account has no e-mail yet/)).toBeTruthy()
  type("E-mail", "joaopedro@x.test")
  type("Password", "joaopedro-7391-zq")
  expect(screen.getByRole("meter").getAttribute("aria-valuetext")).toBe("Weak")
  expect(screen.getByText("Don't use your name or e-mail")).toBeTruthy()
})

test("a forgotten password: the way to a code, then the sign-in with the account's own e-mail filled in", async () => {
  vi.stubGlobal("fetch", answer(200, { ok: true, email: "bia@x.test" }))
  const login = render(<AuthScreen kind="login" />)
  fireEvent.click(await screen.findByRole("button", { name: "Forgot my password" }))
  expect(screen.getByText(/An owner or admin makes one/)).toBeTruthy()
  expect(screen.getByRole("link", { name: "I have a code" }).getAttribute("href")).toBe("/reset")
  login.unmount()
  vi.stubGlobal("location", { ...window.location, search: "?code=ABCD-1234", assign: vi.fn() })
  const reset = render(<AuthScreen kind="reset" />)
  expect(screen.getByText(/zorel\spair/)).toBeTruthy()
  expect((screen.getByLabelText("Reset code") as HTMLInputElement).value).toBe("ABCD-1234")
  type("Password", "a-long-enough-password")
  fireEvent.click(screen.getByRole("button", { name: "Set password" }))
  await waitFor(() => expect(location.assign).toHaveBeenCalledWith("/login"))
  reset.unmount()
  render(<AuthScreen kind="login" />)
  expect(screen.getByText("Password set. Sign in with bia@x.test.")).toBeTruthy()
  expect((screen.getByLabelText("E-mail") as HTMLInputElement).value).toBe("bia@x.test")
  type("Password", "a-long-enough-password")
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }))
  await waitFor(() => expect(location.assign).toHaveBeenCalledWith("/"))
  expect(sessionStorage.length).toBe(0)
})

test("who signed in here before is greeted and asked only for the password, until they switch", async () => {
  const post = answer(200, { ok: true, name: "Bia Souza" })
  vi.stubGlobal("fetch", post)
  const first = render(<AuthScreen kind="login" />)
  type("E-mail", "bia@x.test")
  type("Password", "a-long-enough-password")
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }))
  await waitFor(() => expect(location.assign).toHaveBeenCalledWith("/"))
  expect(localStorage.getItem("zorel.last-person")).not.toContain("a-long-enough-password")
  first.unmount()
  render(<AuthScreen kind="login" />)
  expect(screen.getByRole("heading", { name: "Good to see you, Bia" })).toBeTruthy()
  expect(screen.queryByLabelText("E-mail")).toBeNull()
  type("Password", "a-long-enough-password")
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }))
  await waitFor(() => expect(posts(post)).toHaveLength(2))
  expect(JSON.parse((posts(post)[1] as unknown as [string, { body: string }])[1].body)).toMatchObject({ email: "bia@x.test" })
  fireEvent.click(screen.getByRole("button", { name: "Switch" }))
  expect(screen.getByLabelText("E-mail")).toBeTruthy()
  expect(localStorage.getItem("zorel.last-person")).toBeNull()
  await waitFor(() => expect(location.assign).toHaveBeenCalledTimes(2))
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
