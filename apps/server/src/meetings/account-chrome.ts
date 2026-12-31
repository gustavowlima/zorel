import { randomBytes } from "node:crypto"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { Effect, Schedule } from "effect"
import type { PanelFrame } from "@zorel/contracts/browser"
import { VIEWPORT, installChromium } from "#server/browser/browser"
import { egressProxy } from "#server/browser/egress-proxy"
import { signedInMeetingCookies } from "./account"

const LOGIN_URL = "https://accounts.google.com/ServiceLogin?hl=en&continue=https%3A%2F%2Fmyaccount.google.com%2F"
const GOOGLE_HOSTS = ["google.com", "gstatic.com", "googleusercontent.com"]
const allowGoogle = (host: string) => GOOGLE_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`))
export const SIGN_IN_FPS = 18
const size = `${VIEWPORT.width}x${VIEWPORT.height}`
const accountTitle = /^(Google Account|Conta do Google)(?:\s*[-–—]\s*Google Chrome)?$/i
const x11Keys: Record<string, string> = { Enter: "Return", Backspace: "BackSpace", PageUp: "Page_Up", PageDown: "Page_Down", Space: "space" }
const rejectedTitle = /^(Couldn.t sign you in|Não foi possível fazer login)(?:\s*[-–—].*)?$/i

type CommandError = "desktop_unavailable" | "browser_unavailable"
const attempt = <A>(run: (signal: AbortSignal) => Promise<A>, reason: CommandError = "browser_unavailable") =>
  Effect.tryPromise({ try: run, catch: () => reason })

function xAuthority() {
  // Xvfb chooses its display automatically. An empty display number matches that display.
  const field = (value: Buffer) => Buffer.concat([Buffer.from([0, value.length]), value])
  return Buffer.concat([
    Buffer.from([255, 255]), field(Buffer.alloc(0)), field(Buffer.alloc(0)),
    field(Buffer.from("MIT-MAGIC-COOKIE-1")), field(randomBytes(16))
  ])
}

async function stop(process: Pick<Bun.Subprocess, "kill" | "exited" | "exitCode">) {
  if (process.exitCode !== null) return true
  process.kill("SIGTERM")
  if (await Promise.race([process.exited.then(() => true), Bun.sleep(5000).then(() => false)])) return true
  process.kill("SIGKILL")
  await process.exited
  return false
}

export const openNativeMeetingSignIn = () => Effect.gen(function* () {
  const virtualDisplay = Bun.which("Xvfb")
  const input = Bun.which("xdotool")
  const capture = Bun.which("ffmpeg")
  if (!virtualDisplay || !input || !capture) return yield* Effect.fail("desktop_unavailable" as const)

  const { chromium } = require(process.env.ZOREL_PLAYWRIGHT || "playwright-core") as typeof import("playwright-core")
  const chrome = Bun.which("google-chrome") ?? Bun.which("chromium") ?? chromium.executablePath()
  // The agents' browser is a headless one: this needs a whole Chromium, downloaded once.
  if (!existsSync(chrome)) yield* installChromium("chromium").pipe(Effect.provide(BunServices.layer), Effect.mapError(() => "browser_unavailable" as const))
  const directory = yield* Effect.acquireRelease(attempt(() => mkdtemp(join(tmpdir(), "zorel-meet-login-"))),
    (path) => Effect.ignore(attempt(() => rm(path, { recursive: true, force: true }))))
  const auth = join(directory, "Xauthority")
  const profile = join(directory, "profile")
  yield* attempt(async () => {
    await writeFile(auth, xAuthority(), { mode: 0o600 })
    await mkdir(join(profile, "Default"), { recursive: true, mode: 0o700 })
    await writeFile(join(profile, "Default", "Preferences"), JSON.stringify({
      credentials_enable_service: false,
      profile: { password_manager_enabled: false }
    }), { mode: 0o600 })
  })
  const xvfb = yield* Effect.acquireRelease(
    attempt(async () => Bun.spawn([virtualDisplay, "-displayfd", "1", "-screen", "0", `${size}x24`, "-nolisten", "tcp", "-auth", auth],
      { stdin: "ignore", stdout: "pipe", stderr: "ignore" }), "desktop_unavailable"),
    (child) => Effect.ignore(attempt(() => stop(child)))
  )
  const display = yield* attempt(async () => {
    const reader = xvfb.stdout.getReader()
    try {
      const first = await reader.read()
      const number = new TextDecoder().decode(first.value).trim()
      if (!/^\d+$/.test(number)) throw Error("display")
      return `:${number}`
    } finally { reader.releaseLock() }
  }, "desktop_unavailable").pipe(Effect.timeoutOrElse({ duration: "4 seconds", orElse: () => Effect.fail("desktop_unavailable" as const) }))
  const env = {
    PATH: process.env.PATH, HOME: process.env.HOME, LANG: process.env.LANG,
    XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS,
    DISPLAY: display, XAUTHORITY: auth
  }
  const proxy = yield* egressProxy(undefined, undefined, allowGoogle)
  const args = [
    "--no-first-run", "--no-default-browser-check", "--disable-background-mode", "--allow-browser-signin=false",
    "--disable-dev-shm-usage", "--proxy-bypass-list=<-loopback>", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"
  ]
  const browser = yield* Effect.acquireRelease(
    attempt(async () => Bun.spawn([chrome, ...args, `--user-data-dir=${profile}`, `--proxy-server=${proxy}`,
      "--ozone-platform=x11", "--window-position=0,0", `--window-size=${VIEWPORT.width},${VIEWPORT.height}`, "--kiosk", `--app=${LOGIN_URL}`],
    { stdin: "ignore", stdout: "ignore", stderr: "ignore", env })),
    (child) => Effect.ignore(attempt(() => stop(child)))
  )

  const run = (argv: string[], stdin?: Blob) => attempt(async (signal) => {
    const child = Bun.spawn(argv, { env, signal, timeout: 3500, killSignal: "SIGKILL", stdin: stdin ?? "ignore", stdout: "pipe", stderr: "ignore" })
    const [bytes, code] = await Promise.all([new Response(child.stdout).bytes(), child.exited])
    if (code !== 0) throw Error("browser window")
    return bytes
  })
  const title = run([input, "getwindowfocus", "getwindowname"]).pipe(
    Effect.map((bytes) => new TextDecoder().decode(bytes).trim()), Effect.orElseSucceed(() => "")
  )
  const captureProcess = yield* Effect.acquireRelease(attempt(async () => Bun.spawn([
    capture, "-loglevel", "error", "-f", "x11grab", "-framerate", String(SIGN_IN_FPS), "-video_size", size,
    "-i", display, "-an", "-threads", "1", "-c:v", "mjpeg", "-q:v", "5", "-f", "image2pipe", "pipe:1"
  ], { env, stdin: "ignore", stdout: "pipe", stderr: "ignore" })), (child) => Effect.ignore(attempt(() => stop(child))))
  let latest: Buffer | undefined
  yield* Effect.forkScoped(Effect.ignore(attempt(async () => {
    // FFmpeg emits consecutive JPEGs. Keep just the newest complete image.
    let pending = Buffer.alloc(0)
    for await (const chunk of captureProcess.stdout) {
      pending = Buffer.concat([pending, chunk])
      for (let end = pending.indexOf(Buffer.from([0xff, 0xd9]), 2); end !== -1; end = pending.indexOf(Buffer.from([0xff, 0xd9]), 2)) {
        latest = pending.subarray(0, end + 2)
        pending = pending.subarray(end + 2)
      }
      if (pending.length > 4 * 1024 * 1024) throw Error("Oversized Chrome frame")
    }
  })))

  const position = (x: number, y: number) => ["mousemove", String(Math.round(x * (VIEWPORT.width - 1))), String(Math.round(y * (VIEWPORT.height - 1)))]
  const drive = (frame: PanelFrame) => {
    switch (frame.t) {
      case "click":
        return run([input, ...position(frame.x, frame.y), "click", "--repeat", frame.clicks === 2 ? "2" : "1", frame.button === "right" ? "3" : "1"])
      case "drag":
        return run([input, ...position(frame.x, frame.y), ...(frame.do === "move" ? [] : [`mouse${frame.do}`, "1"])])
      case "wheel": {
        const direction = frame.dy ? (frame.dy > 0 ? "5" : "4") : frame.dx ? (frame.dx > 0 ? "7" : "6") : undefined
        return direction ? run([input, ...position(frame.x, frame.y), "click", direction]) : Effect.void
      }
      case "key": {
        const [key, modifier] = frame.key.split("+").reverse()
        const name = x11Keys[key!] ?? key!.replace(/^Arrow/, "")
        const prefix = modifier === "Shift" ? "shift+" : modifier ? "ctrl+" : ""
        return run([input, "key", "--clearmodifiers", prefix + name])
      }
      case "text":
        return run([input, "type", "--clearmodifiers", "--delay", "0", "--file", "-"], new Blob([frame.text]))
      default:
        return Effect.void
    }
  }

  const save = Effect.gen(function* () {
    if (!accountTitle.test(yield* title)) return undefined
    if (!(yield* attempt(() => stop(browser)))) return yield* Effect.fail("browser_unavailable" as const)
    // The operator's Chrome had no automation connection. Read its closed profile in a separate,
    // sandboxed context and retain only the account cookies in the vault.
    const context = yield* Effect.acquireRelease(attempt(() => chromium.launchPersistentContext(profile, {
      executablePath: chrome, headless: true, chromiumSandbox: true, proxy: { server: proxy, bypass: "<-loopback>" },
      args, env, timeout: 10_000
    })), (context) => Effect.ignore(attempt(() => context.close())))
    const cookies = yield* attempt(async () => signedInMeetingCookies({ cookies: await context.cookies() }))
    if (!cookies) return yield* Effect.fail("browser_unavailable" as const)
    return cookies
  }).pipe(Effect.scoped)

  yield* title.pipe(
    Effect.flatMap((name) => name ? Effect.void : Effect.fail("browser_unavailable" as const)),
    Effect.retry({ times: 15, schedule: Schedule.spaced("200 millis") })
  )

  return {
    isClosed: () => browser.exitCode !== null || captureProcess.exitCode !== null,
    picture: Effect.sync(() => latest),
    drive,
    save,
    rejected: Effect.map(title, (value) => rejectedTitle.test(value))
  }
})
