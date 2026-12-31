import { Effect } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { Socket } from "effect/socket"
import { Actor, LOCAL_ACTOR, People } from "#server/access/access"
import { agendaChanged } from "#server/lib/changes"
import { driveBrowserPage, parsePanelFrame } from "#server/browser/browser"
import { closeWhenEnded } from "#server/server-mode/live-sessions"
import { Secrets } from "../secrets"
import { isMeetingSignInOrigin, replaceMeetingSession, signedInMeetingCookies } from "./account"
import { openNativeMeetingSignIn, SIGN_IN_FPS } from "./account-chrome"
import { installCommand, missingPrograms } from "./sign-in-programs"
import { checkSavedGoogleAccount, openMeetingSignIn } from "./meet"

const signInKey = /^(?:(?:Shift\+)?(?:Enter|Tab|Escape|Backspace|Delete|Home|End|PageUp|PageDown|Arrow(?:Up|Down|Left|Right)|Space)|(?:Control|Meta)\+A)$/
let signingIn = false

interface SignInBrowser {
  readonly isClosed: () => boolean
  readonly picture: Effect.Effect<Uint8Array | undefined, unknown>
  readonly rejected: Effect.Effect<boolean>
  readonly drive: (frame: NonNullable<ReturnType<typeof parsePanelFrame>>) => Effect.Effect<unknown, unknown>
  readonly save: Effect.Effect<ReturnType<typeof signedInMeetingCookies>, unknown>
}

const openEmbeddedSignIn = () => Effect.map(openMeetingSignIn(), (page) => {
  const approvedPage = () => isMeetingSignInOrigin(URL.parse(page.url()))
  const completedSignIn = () => URL.parse(page.url())?.origin === "https://myaccount.google.com"
  return {
    isClosed: () => page.isClosed(),
    picture: Effect.tryPromise(() => approvedPage() ? page.screenshot({ type: "jpeg", quality: 65, timeout: 2000 }) : Promise.resolve(undefined)),
    rejected: Effect.tryPromise(async () => URL.parse(page.url())?.origin === "https://accounts.google.com" && page.getByText(
      /this browser or app may not be secure|este navegador ou app pode não ser seguro/i
    ).filter({ visible: true }).first().isVisible()).pipe(Effect.orElseSucceed(() => false)),
    drive: (frame: NonNullable<ReturnType<typeof parsePanelFrame>>) => approvedPage() ? driveBrowserPage(page, frame) : Effect.void,
    save: Effect.tryPromise(async () => {
      if (!completedSignIn()) return undefined
      const cookies = signedInMeetingCookies(await page.context().storageState())
      return completedSignIn() ? cookies : undefined
    })
  }
}).pipe(Effect.mapError(() => "browser_unavailable" as const))

export const MeetingAccountBrowser = HttpRouter.add("GET", "/api/settings/meetings/account-browser", Effect.gen(function* () {
  const actor = yield* Actor
  const people = yield* People
  const isOwner = () => actor.role === "owner" && actor.deviceKind !== "phone" && people.exists(actor.id) &&
    (!people.role || people.role(actor.id) === "owner")
  if (!isOwner()) return HttpServerResponse.empty({ status: 403 })
  const request = yield* HttpServerRequest.HttpServerRequest
  if (request.headers.upgrade?.toLowerCase() !== "websocket") return HttpServerResponse.empty({ status: 426 })
  const origin = URL.parse(request.headers.origin ?? "")
  const localOrigin = origin?.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)
  if (actor.id !== LOCAL_ACTOR.id && origin?.protocol !== "https:" && !localOrigin) return HttpServerResponse.empty({ status: 403 })

  // The account belongs to the server. Only one owner can change it at a time.
  const leased = yield* Effect.acquireRelease(Effect.sync(() => {
    if (signingIn) return false
    signingIn = true
    return true
  }), (held) => Effect.sync(() => { if (held) signingIn = false }))
  if (!leased) return HttpServerResponse.empty({ status: 409 })

  const secrets = yield* Secrets
  const socket = yield* request.upgrade
  const { write } = yield* socket.writer
  const reader = yield* socket.reader
  const send = (message: object) => Effect.ignore(write(JSON.stringify(message)))
  const report = (reason: string) => {
    // Looked for at each try, so one installed meanwhile is found without a restart.
    const missing = reason === "desktop_unavailable" ? missingPrograms() : []
    return send({ t: "meeting_account_error", reason, ...(missing.length && { missing: missing.join(", "), command: installCommand(missing)?.join(" ") }) })
  }
  const setup = Effect.gen(function* () {
    const browser = process.platform === "linux"
      ? yield* Effect.result(openNativeMeetingSignIn())
      : yield* Effect.result(openEmbeddedSignIn())
    if (browser._tag === "Failure") return yield* report(browser.failure)
    const page: SignInBrowser = browser.success
    let saving = false
    let awaitingFrame = false

    yield* send({ t: "state", tabs: [{ id: "sign-in", title: "Google", url: "https://accounts.google.com/", active: true, owner: "you" }], userControl: true, yours: true, mayControl: true })
    const preview = Effect.gen(function* () {
      let nextCheck = 0
      let previous: Uint8Array | undefined
      while (true) {
        if (!isOwner() || (!saving && page.isClosed())) return yield* Effect.ignore(write(new Socket.CloseEvent(1000)))
        if (!saving) {
          if (performance.now() >= nextCheck) {
            nextCheck = performance.now() + 250
            if ((yield* page.rejected) && isOwner() && !saving) {
              yield* report("sign_in_browser_rejected")
              return yield* Effect.ignore(write(new Socket.CloseEvent(1000)))
            }
          }
          if (!awaitingFrame) yield* page.picture.pipe(
            Effect.flatMap((bytes) => {
              if (!bytes?.length || bytes === previous || !isOwner() || saving) return Effect.void
              previous = bytes
              awaitingFrame = true
              return write(bytes)
            }),
            Effect.ignore
          )
        }
        yield* Effect.sleep(process.platform === "linux" ? Math.round(1000 / SIGN_IN_FPS) : 250)
      }
    })

    const take = Effect.fnUntraced(function* (chunk: string | Uint8Array) {
      if (typeof chunk !== "string" || !isOwner()) return
      const frame = parsePanelFrame(chunk)
      if (!frame) return
      if (frame.t === "meeting_frame_rendered") {
        awaitingFrame = false
        return
      }
      if (saving) return
      if (frame.t === "save_meeting_account") {
        saving = true
        const session = yield* Effect.result(page.save)
        if (!isOwner()) return yield* Effect.ignore(write(new Socket.CloseEvent(1000)))
        if (session._tag === "Failure") {
          yield* report("sign_in_session_unavailable")
          return yield* Effect.ignore(write(new Socket.CloseEvent(1000)))
        }
        const cookies = session.success
        if (!cookies) {
          saving = false
          return yield* report("sign_in_incomplete")
        }
        const verified = yield* Effect.result(checkSavedGoogleAccount(cookies))
        if (!isOwner()) return yield* Effect.ignore(write(new Socket.CloseEvent(1000)))
        const verifiedCookies = verified._tag === "Success" ? verified.success : undefined
        if (verified._tag === "Success" && !verifiedCookies) {
          yield* report("sign_in_session_rejected")
          return yield* Effect.ignore(write(new Socket.CloseEvent(1000)))
        }
        // A failed probe is inconclusive. Keep the cookies from the completed manual login.
        if (verified._tag === "Failure") yield* Effect.logInfo("Zorel Notes account check inconclusive", { reason: verified.failure.reason })
        yield* replaceMeetingSession(secrets, JSON.stringify(verifiedCookies ?? cookies))
        yield* agendaChanged(actor.id)
        yield* send({ t: "meeting_account_saved", verified: !!verifiedCookies })
        return yield* Effect.ignore(write(new Socket.CloseEvent(1000)))
      }
      if (frame.t === "key" && !signInKey.test(frame.key)) return
      switch (frame.t) {
        case "click":
        case "drag":
        case "wheel":
        case "key":
        case "text":
          yield* Effect.ignore(page.drive(frame))
          break
      }
    })
    const input = Effect.forever(Effect.flatMap(reader.pull, (chunks) => Effect.forEach(chunks, take, { discard: true }))).pipe(Effect.ignore)
    yield* Effect.raceFirst(preview, input)
  })
  yield* setup.pipe(
    Effect.raceFirst(closeWhenEnded(write)),
    Effect.timeoutOrElse({ duration: "10 minutes", orElse: () => Effect.ignore(write(new Socket.CloseEvent(1000))) })
  )
  return HttpServerResponse.empty()
}).pipe(Effect.scoped, Effect.orDie))
