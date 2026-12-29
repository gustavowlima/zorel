import { BunServices } from "@effect/platform-bun"
import { mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect, type Scope, Semaphore } from "effect"
import type { Browser, BrowserContext, Page } from "playwright-core"
import { installChromium, VIEWPORT } from "#server/browser/browser"
import { openScheme } from "#server/browser/browser-guard"
import { egressProxy } from "#server/browser/egress-proxy"
import { meetingKey, type MeetingFailure } from "@zorel/contracts"
import { isMeetingSignInOrigin, signedInMeetingCookies } from "./account"
import { CallFailed, type Control } from "./bot"
import { installMeetingTap } from "./tap"

export const LABELS = {
  guest: /^(Continue as (?:a )?guest|Continuar como convidado)$/i,
  join: /^(Join now|Ask to join|Participar agora|Pedir para participar|Solicitar participação)$/i,
  leave: /^(Leave call|Leave meeting|Sair da chamada|Sair da reunião)$/i,
  microphone: /^(Turn off microphone|Mute microphone|Desativar (?:o )?microfone|Silenciar (?:o )?microfone)/i,
  camera: /^(Turn off camera|Desativar (?:a )?câmera)/i,
  chat: /^(Chat with everyone|In-call messages|Show chat|Chat|Conversar com todos|Mensagens na chamada|Mostrar chat|Bate-papo)$/i,
  chatBox: /^(Send a message|Enviar uma mensagem|Enviar mensagem)/i,
  present: /^(Present now|Share screen|Apresentar agora|Compartilhar tela)/i,
  participants: /^(People|Show everyone|Participants|Pessoas|Mostrar todos|Participantes)/i,
  name: /^(Your name|Name|Seu nome|Nome)$/i,
  refuse: /your request to join was denied|someone denied your request|you can['’]t join this (?:video )?(?:call|meeting)|não (?:é possível|foi possível|pode) participar dest[ae] (?:videochamada|reunião|chamada)|seu pedido para participar foi (?:recusado|negado)/i,
  exit: /you left the meeting|return to home screen|you.ve been removed|meeting ended|você saiu da (?:reunião|chamada)|a reunião terminou/i,
  login: /sign in to join|sign in to continue|faça login para (?:participar|continuar)/i,
  captcha: /verify you are human|prove you.re not a robot|unusual traffic|confirme que você é humano|tráfego incomum/i,
  waiting: /asking to (?:join|be let in)|you.ll join (?:the call )?when|wait until (?:a|the) (?:meeting )?host|pedindo para participar|aguarde até que (?:um|o) organizador|você (?:vai participar|participará) da chamada quando/i,
  preparing: /you.ll be able to join in just a moment|you can join shortly|você poderá participar em breve/i
} as const

export const attempt = <A>(f: () => Promise<A>, reason: MeetingFailure = "page_not_recognised") =>
  Effect.tryPromise({ try: f, catch: () => new CallFailed({ reason }) })

export const meetingAddress = (raw: string): string | undefined => {
  const key = meetingKey(raw)
  return key ? `https://meet.google.com/${key.slice("google-meet:".length)}?hl=en` : undefined
}

type Cookies = Parameters<BrowserContext["addCookies"]>[0]
const visible = (page: Page, role: "button" | "textbox", pattern: RegExp) => page.getByRole(role, { name: pattern }).filter({ visible: true }).first()
const shut = (browser: Browser) => Effect.ignore(attempt(() => browser.close()))

const browserSetup = Semaphore.makeUnsafe(1)
class ChromiumMissing extends Error {}

// Meet's pre-join screen needs a microphone and a camera to exist. Chrome's fake devices beep and draw a green
// animation unless they are given files: silence and a black picture, so a device that stays on by mistake is harmless.
export const fakeMediaFlags = (dir = join(tmpdir(), "zorel-meet-fake")) => {
  mkdirSync(dir, { recursive: true })
  const wav = Buffer.alloc(44 + 32_000) // 1 s of 16 kHz mono 16-bit silence
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + 32_000, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(16_000, 24); wav.writeUInt32LE(32_000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(32_000, 40)
  const frame = Buffer.concat([Buffer.from("FRAME\n"), Buffer.alloc(320 * 240, 16), Buffer.alloc(2 * 160 * 120, 128)]) // black in YUV 4:2:0
  const y4m = Buffer.concat([Buffer.from("YUV4MPEG2 W320 H240 F10:1 Ip A1:1 C420jpeg\n"), frame, frame])
  writeFileSync(join(dir, "silence.wav"), wav)
  writeFileSync(join(dir, "black.y4m"), y4m)
  return ["--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${join(dir, "silence.wav")}`, `--use-file-for-fake-video-capture=${join(dir, "black.y4m")}`]
}

const launch = (proxy: string) => Effect.tryPromise({ try: async () => {
    const { chromium } = require(process.env.ZOREL_PLAYWRIGHT || "playwright-core") as typeof import("playwright-core")
    const opts = {
      headless: true, chromiumSandbox: true, proxy: { server: proxy },
      args: ["--allow-browser-signin=false", ...fakeMediaFlags(), "--autoplay-policy=no-user-gesture-required", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"],
      timeout: 15_000
    }
    let blockedSandbox = false
    let missingChromium = false
    for (const channel of ["chrome", "msedge", undefined]) {
      try {
        return await chromium.launch({ ...opts, ...(channel && { channel }) })
      } catch (error) {
        blockedSandbox ||= /no usable sandbox|failed to move to new namespace/i.test(String(error))
        if (!channel) missingChromium = /executable doesn.t exist/i.test(String(error))
      }
    }
    if (missingChromium && !blockedSandbox) throw new ChromiumMissing()
    throw new CallFailed({ reason: blockedSandbox ? "sandbox_unavailable" : "browser_unavailable" })
  }, catch: (error) => error instanceof CallFailed || error instanceof ChromiumMissing ? error : new CallFailed({ reason: "browser_unavailable" }) })

const acquireBrowser = Effect.gen(function* () {
  const proxy = yield* egressProxy()
  const start = launch(proxy)
  const ready = start.pipe(Effect.catch((error) => error instanceof ChromiumMissing
    ? installChromium().pipe(Effect.provide(BunServices.layer), Effect.andThen(start))
    : Effect.fail(error)))
  return yield* Effect.acquireRelease(ready.pipe(
    Semaphore.withPermit(browserSetup),
    Effect.mapError((error) => error instanceof CallFailed ? error : new CallFailed({ reason: "browser_unavailable" }))
  ), shut)
})

export const checkMeetingBrowser = Effect.scoped(acquireBrowser).pipe(Effect.match({
  onSuccess: () => ({ status: "ready" as const }),
  onFailure: (failure) => ({ status: failure.reason === "sandbox_unavailable" ? "sandbox_unavailable" as const : "browser_unavailable" as const })
}))

const GOOGLE_ACCOUNT_URL = "https://myaccount.google.com/?hl=en"

export function googleAccountStateOf(url: URL | null, ok: boolean) {
  if (!url || !ok) return undefined
  if (url.origin === "https://myaccount.google.com" && /^(?:\/u\/\d+)?\/?$/.test(url.pathname)) return "signed_in"
  if (url.origin === "https://www.google.com" && url.pathname === "/account/about/") return "signed_out"
  if (url.origin === "https://accounts.google.com" && /^(?:\/ServiceLogin|\/(?:v3\/signin\/)?accountchooser|\/v3\/signin\/identifier)\/?$/i.test(url.pathname)) {
    return "signed_out"
  }
  return undefined
}

const googleAccountState = (page: Page) => attempt(async () => {
  const response = await page.goto(GOOGLE_ACCOUNT_URL, { waitUntil: "domcontentloaded", timeout: 10_000 })
  const state = googleAccountStateOf(URL.parse(page.url()), response?.ok() ?? false)
  if (state) return state
  throw Error("Unexpected Google account response")
}, "meet_unreachable")

const openGooglePage = (url: string, cookies: Cookies, signingIn: boolean) => Effect.gen(function* () {
  const browser = yield* acquireBrowser
  const page = yield* attempt(async () => {
    const context = await browser.newContext({ locale: "en-US", viewport: VIEWPORT, serviceWorkers: "block", acceptDownloads: false })
    await context.route("**/*", (route) => {
      const url = URL.parse(route.request().url())
      const navigation = route.request().isNavigationRequest()
      const host = url?.hostname ?? ""
      const okay = openScheme(route.request().url()) &&
        (!navigation || (signingIn ? isMeetingSignInOrigin(url) : host === "meet.google.com" || isMeetingSignInOrigin(url)))
      return okay ? route.continue() : route.abort("blockedbyclient")
    })
    if (!signingIn) await context.addInitScript(installMeetingTap)
    if (URL.parse(url)?.origin === "https://meet.google.com") {
      // Meet's pre-join screen needs devices even though the bot joins with its mic and camera off.
      await context.grantPermissions(["microphone", "camera"], { origin: "https://meet.google.com" })
    }
    if (cookies.length) await context.addCookies(cookies)
    const page = await context.newPage()
    page.setDefaultTimeout(4_000)
    return page
  })
  const response = yield* attempt(() => page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 }), "meet_unreachable")
  if (response && response.status() >= 500) return yield* new CallFailed({ reason: "meet_unreachable" })
  return page
})

export const checkSavedGoogleAccount = (cookies: Cookies) => Effect.scoped(Effect.gen(function* () {
  const page = yield* openGooglePage("about:blank", cookies, false)
  if ((yield* googleAccountState(page)) === "signed_out") return undefined
  const verified = yield* attempt(async () => signedInMeetingCookies({ cookies: await page.context().cookies() }), "meet_unreachable")
  if (!verified) return yield* new CallFailed({ reason: "meet_unreachable" })
  return verified
}))

export const meetPage = (url: string, cookies: Cookies = []) => openGooglePage(url, cookies, false)

export const openMeetingSignIn = () => openGooglePage(
  "https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmyaccount.google.com%2F", [], true
)

const button = (page: Page, pattern: RegExp) => visible(page, "button", pattern)
const displayed = (page: Page, text: RegExp) => page.getByText(text).filter({ visible: true }).first().isVisible()
export const joinMeet = (page: Page, control: Control, authenticated = false): Effect.Effect<void, CallFailed> => Effect.gen(function* () {
  // The initial page sometimes renders before the name or join button.
  let asked = false
  let choseGuest = false
  let preparing = false
  for (let second = 0; second < 120; second++) {
    const state = yield* attempt(async () => {
      if (await displayed(page, LABELS.captcha)) return "captcha"
      if (await displayed(page, LABELS.refuse)) return "refused"
      if (new URL(page.url()).hostname === "accounts.google.com") return "signin_required"
      if (await displayed(page, LABELS.waiting)) return "awaiting_admission"
      // Meet also shows Leave call before admission. Confirm a control from inside the room.
      if (await button(page, LABELS.leave).isVisible()) {
        return await button(page, LABELS.chat).isVisible() ||
          await button(page, LABELS.participants).isVisible() ||
          await button(page, LABELS.present).isVisible() ? "in_call" : "loading"
      }
      if (asked) return "loading"
      const guest = button(page, LABELS.guest)
      if (!choseGuest && await guest.isVisible()) {
        if (authenticated) return "signin_required"
        if (await guest.isEnabled()) {
          await guest.click()
          return "guest"
        }
      }
      const join = button(page, LABELS.join)
      if (!await join.isVisible()) {
        if (await displayed(page, LABELS.login)) return "signin_required"
        return await displayed(page, LABELS.preparing) ? "preparing" : "loading"
      }
      const mic = button(page, LABELS.microphone)
      if (await mic.isVisible()) await mic.click()
      const camera = button(page, LABELS.camera)
      if (await camera.isVisible()) await camera.click()
      const name = visible(page, "textbox", LABELS.name)
      if (await name.isVisible()) {
        if (authenticated) return "signin_required"
        await name.fill("Zorel Notes")
      }
      if (!await join.isEnabled()) return "loading"
      await join.click()
      return "asked"
    })
    switch (state) {
      case "in_call":
        // The bot only listens: whatever state the room started its devices in, turn them off (a toggle that was already off isn't clicked).
        yield* Effect.ignore(attempt(async () => {
          for (const label of [LABELS.microphone, LABELS.camera]) {
            const on = button(page, label)
            if (await on.isVisible()) await on.click()
          }
        }))
        return
      case "refused":
      case "captcha":
      case "signin_required":
        return yield* new CallFailed({ reason: state })
      case "preparing":
        preparing = true
        break
      case "guest":
        choseGuest = true
        break
      case "asked":
      case "awaiting_admission":
        if (!asked) {
          asked = true
          yield* control.setState("waiting_room")
        }
        break
    }
    yield* Effect.sleep("1 second")
  }
  return yield* new CallFailed({ reason: asked ? "time_limit" : preparing ? "join_not_ready" : "page_not_recognised" })
})

export const stillInMeet = (page: Page) => attempt(async () => {
  if (page.isClosed() || await displayed(page, LABELS.exit)) return false
  return await button(page, LABELS.leave).isVisible() ? true : undefined
})
export const othersInMeet = (page: Page) => attempt(async () => {
  const control = button(page, LABELS.participants)
  if (!await control.isVisible()) return undefined
  const [label, text] = await Promise.all([control.getAttribute("aria-label"), control.textContent()])
  const total = /\b(\d+)\b/.exec(`${label ?? ""} ${text ?? ""}`)?.[1]
  return total ? Math.max(0, Number(total) - 1) : undefined
})

// The Meet chat: opened when it is not, read as the panel's text (the runner parses it), and written to through its own box.
const chatBox = (page: Page) => visible(page, "textbox", LABELS.chatBox)
const showChat = async (page: Page) => {
  if (await chatBox(page).isVisible()) return
  const open = button(page, LABELS.chat)
  if (await open.isVisible()) {
    await open.click({ timeout: 2_000 })
    await chatBox(page).waitFor({ state: "visible", timeout: 3_000 })
  }
}
export const readChat = (page: Page) => attempt(async () => {
  await showChat(page)
  return await page.evaluate(() => {
    const box = [...document.querySelectorAll<HTMLElement>("textarea, input, [contenteditable='true']")]
      .find((el) => /send a message|enviar (?:uma )?mensagem/i.test(el.getAttribute("aria-label") ?? (el as HTMLInputElement).placeholder ?? ""))
    // The panel is the nearest ancestor that holds the chat's title: the box alone has only its send button around it.
    const title = /in-call messages|mensagens na chamada|chat with everyone|conversar com todos/i
    let panel: HTMLElement | null = box?.parentElement ?? null
    for (let up = 0; panel && up < 12 && !title.test(panel.innerText); up++) panel = panel.parentElement
    return panel?.innerText ?? undefined
  })
})
export const sayInChat = (page: Page, text: string) => attempt(async () => {
  await showChat(page)
  const box = chatBox(page)
  await box.fill(text, { timeout: 3_000 })
  await box.press("Enter")
})

export const tap = (page: Page, enable: boolean) => attempt(
  () => page.evaluate(async (active) => {
    if (!window.__zorelMeetingTap) throw Error("Meeting audio tap unavailable")
    await window.__zorelMeetingTap.setEnabled(active)
  }, enable), "media_unreachable"
).pipe(Effect.timeoutOrElse({ duration: "4 seconds", orElse: () => new CallFailed({ reason: "media_unreachable" }) }))
export const drain = (page: Page) => attempt(() => page.evaluate(() => {
  if (!window.__zorelMeetingTap) throw Error("Meeting audio tap unavailable")
  return window.__zorelMeetingTap.drain()
}), "media_unreachable")

type SaveSession = (cookies: NonNullable<ReturnType<typeof signedInMeetingCookies>>) => Effect.Effect<void>
/** What a call exposes to the runner. The chat is optional: a fake in a test may have none. */
export interface MeetHandle {
  readonly join: (control: Control) => Effect.Effect<void, CallFailed, Scope.Scope>
  readonly present: ReturnType<typeof stillInMeet>
  readonly others: ReturnType<typeof othersInMeet>
  readonly audio: (enabled: boolean) => ReturnType<typeof tap>
  readonly drain: ReturnType<typeof drain>
  readonly chat?: ReturnType<typeof readChat> | undefined
  readonly say?: ((text: string) => ReturnType<typeof sayInChat>) | undefined
}
export const openMeet = (url: string, cookies?: Cookies, saveSession?: SaveSession) => Effect.map(meetPage(url, cookies), (page): MeetHandle => ({
  join: (control: Control) => Effect.gen(function* () {
    yield* joinMeet(page, control, !!cookies?.length).pipe(
      Effect.catch((failure) => {
        if (failure.reason !== "signin_required" || !cookies?.length) return Effect.fail(failure)
        return googleAccountState(page).pipe(Effect.matchEffect({
          onSuccess: (state) => Effect.fail(new CallFailed({ reason: state === "signed_out" ? "signin_required" : "meet_account_unavailable" })),
          onFailure: () => Effect.fail(new CallFailed({ reason: "meet_account_unavailable" }))
        }))
      })
    )
    // Closing the browser alone leaves a ghost participant in Meet for a while: hang up first. This runs before the browser closes.
    yield* Effect.addFinalizer(() => attempt(async () => {
      await button(page, LABELS.leave).click({ timeout: 2_000 })
      await page.waitForTimeout(500)
    }).pipe(Effect.timeoutOption("4 seconds"), Effect.ignore))
    if (!saveSession) return
    const refresh = attempt(async () => {
      if (URL.parse(page.url())?.origin !== "https://meet.google.com") return undefined
      return signedInMeetingCookies({ cookies: await page.context().cookies() })
    }).pipe(
      Effect.timeoutOption("3 seconds"),
      Effect.flatMap((result) => result._tag === "Some" && result.value ? saveSession(result.value) : Effect.void),
      Effect.catchCause(() => Effect.logWarning("Could not renew the Zorel Notes Google session"))
    )
    yield* Effect.addFinalizer(() => Effect.interruptible(refresh))
    yield* refresh
  }),
  present: stillInMeet(page),
  others: othersInMeet(page),
  audio: (enabled: boolean) => tap(page, enabled),
  drain: drain(page),
  chat: readChat(page),
  say: (text: string) => sayInChat(page, text)
}))
