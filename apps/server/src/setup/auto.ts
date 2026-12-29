// The update an admin asks for in the app, done by this machine's own service (setup/plan.ts updateUnitFile), as root and
// with no one at the terminal. Zorel can only ask, with an empty file: what is installed is always the latest release
// signed by Zorel, newer than the one here. Two steps, one program each:
//   server-update                the program of the version in use: takes the request, fetches and checks the new version
//   server-update apply <image>  the new version's own program: knows how to install itself, with the wizard's update
// At boot, with nothing asked, it only undoes an update that a power loss cut halfway.
import { Cause, Deferred, Effect, Exit, ManagedRuntime } from "effect"
import { join } from "node:path"
import { archOf, type Installed } from "./plan"
import { Machine, ownVersion, SetupFailed } from "./system"
import { undoCut, update } from "./update"

const reasonOf = (cause: Cause.Cause<unknown>) => {
  const e = Cause.squash(cause)
  return (e as { _tag?: string })._tag === "BadChecksum" ? "the download isn't what the release published" : e instanceof Error ? e.message : String(e)
}

const STOPPED = "the machine stopped during the update"
const underWay = (state: string | undefined) => state === "downloading" || state === "installing"

/** Undoes what a power loss cut, takes the request, if there is one, and sees the update to its end. */
export const attend = Effect.gen(function* () {
  const m = yield* Machine
  const i = yield* m.installed
  if (!i) return
  const last = yield* m.told
  const asked = yield* m.takeRequest(i.method) // first, whatever happens next: one left there would start this again and again
  let version: string | null = null
  yield* Effect.gen(function* () {
    yield* m.alone
    if (yield* undoCut(i.method)) yield* m.tell({ state: "undone", version: last?.version ?? null, reason: STOPPED })
    else if (last && underWay(last.state)) yield* m.tell({ ...last, state: "failed", reason: STOPPED })
    if (!asked) return

    yield* m.tell({ state: "downloading", version, reason: null })
    const release = yield* m.latestRelease
    version = release.version
    // An older release is signed too: serving one again must not bring back what a newer one fixed.
    if (Bun.semver.order(version, i.version ?? "0.0.0") <= 0) return yield* m.tell({ state: "done", version: i.version ?? null, reason: null })
    yield* m.tell({ state: "downloading", version, reason: null })
    const arch = archOf(process.arch)
    if (!arch) return yield* new SetupFailed({ reason: `no version for ${process.arch}` })
    const bundle = yield* m.fetchBundle(arch, release.bundles[arch])
    yield* m.run([join(bundle, "zorel-server"), "server-update", "apply", release.image], { show: true })
    // It says how it ended. One that died without a word: a swap it left halfway is undone here.
    if (!underWay((yield* m.told)?.state)) return
    if (yield* undoCut(i.method)) yield* m.tell({ state: "undone", version, reason: "the update stopped halfway: journalctl -u zorel-update" })
    else return yield* new SetupFailed({ reason: "the update stopped halfway: journalctl -u zorel-update" })
  }).pipe(
    Effect.catchCause((cause) => Effect.andThen(Effect.logError("update failed", reasonOf(cause)), asked ? m.tell({ state: "failed", version, reason: reasonOf(cause) }) : Effect.void)),
    Effect.ensuring(Effect.ignore(m.dropBundle))
  )
}).pipe(Effect.withSpan("setup.attend"))

/** In the new version's program: installs itself. Asked to leave (the machine is stopping), the version before comes back first. */
export const applyNew = Effect.fn("setup.applyNew")(function* (image: string, leaving: Effect.Effect<void>) {
  const m = yield* Machine
  const was = yield* m.installed
  if (!was) return
  const version = ownVersion() ?? null
  const swapped = yield* Effect.gen(function* () {
    if (was.method === "docker") yield* m.pullExact(image)
    else yield* m.fetchProgram(process.arch, undefined) // the bundle this program came in
    yield* m.tell({ state: "installing", version, reason: null })
    const end = yield* update(was, leaving)
    if (!end.ok) yield* m.tell({ state: "undone", version, reason: end.left ? STOPPED : end.reason })
    return end.ok
  }).pipe(Effect.catchCause((cause) => Effect.as(m.tell({ state: "failed", version, reason: reasonOf(cause) }), false)))
  if (!swapped) return
  // The new version is in place and answering: nothing below undoes that.
  const now: Installed = { ...was, ...(version && { version }), previous: { at: Date.now(), ...(was.version && { version: was.version }) } }
  yield* m.saveInstall(now)
  yield* m.tell({ state: "done", version, reason: null })
  if (was.method === "direct") yield* Effect.all([m.browserDeps, m.sandboxDeps, m.meetingDeps]) // a new browser may need more
  yield* m.enableUpdates(now) // from here on, this version's program attends the next one
})

/** `zorel-server server-update …` (entry.ts). */
export async function run([step, image]: ReadonlyArray<string>) {
  const runtime = ManagedRuntime.make(Machine.layer)
  const leaving = Deferred.makeUnsafe<void>()
  if (step === "apply") process.on("SIGTERM", () => void Deferred.doneUnsafe(leaving, Exit.void)) // before it, a stop loses nothing
  const end = await runtime.runPromiseExit(step === "apply" && image ? applyNew(image, Deferred.await(leaving)) : attend)
  await runtime.dispose()
  if (Exit.isFailure(end)) console.error(reasonOf(end.cause))
  process.exit(Exit.isSuccess(end) ? 0 : 1)
}
