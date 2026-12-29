// Zorel's server setup (curl -fsSL https://zorel.dev/server | sh, which downloads the server bundle, checks it and runs
// its `zorel-server setup` as root): a few questions in the terminal (@clack/prompts), in the person's language, then Zorel installed as a system
// service (or in Docker), reached through a tunnel that keeps the machine's IP hidden by default, ending with the
// first owner's code to type in the Zorel app. Run again, it updates, makes a new code or uninstalls. Flags: --lang, --bundle (a local
// or other server bundle), --image (another Docker image).
import { cancel, confirm, intro, isCancel, log, note, outro, password, select, spinner, text } from "@clack/prompts"
import { type Language, setLocale, t } from "@zorel/i18n"
import { Cause, Deferred, Effect, Exit, type FileSystem, ManagedRuntime } from "effect"
import { type Access, archOf, asService, DATA, flag, HOME_VOLUME, hostOf, httpsOrigin, type Installed, languageFlag, languageOf, type Method, pairCommand, tunnelToken, VOLUME } from "./plan"
import { type BadChecksum, hasSystemd, isRoot, logsCommand, Machine, ownVersion, SetupFailed } from "./system"
import { forgetPrevious, hasPrevious, revert, update } from "./update"

const args = process.argv.slice(3) // zorel-server setup …

/** A prompt's answer, or the wizard ends here having changed nothing (Ctrl+C, Esc). */
function answered<T>(value: T): Exclude<T, symbol> {
  if (isCancel(value)) {
    cancel(t("setup.cancelled"))
    process.exit(0)
  }
  return value as Exclude<T, symbol>
}

/** A yes or no, in the person's language (the library's own words are English only). */
const yes = async (message: string, initialValue: boolean) => answered(await confirm({ message, initialValue, active: t("setup.yes"), inactive: t("setup.no") }))

function stop(message: string): never {
  cancel(message)
  process.exit(1)
}

async function chooseLanguage(): Promise<Language> {
  const known = languageFlag(args) ?? languageOf(process.env)
  if (known) return known
  return answered(
    await select({
      message: "Idioma / Language",
      options: [
        { value: "pt-BR" as Language, label: "Português (Brasil)" },
        { value: "en" as Language, label: "English" }
      ]
    })
  )
}

const ACCESS_LABEL: Record<Access, () => string> = {
  cloudflare: () => t("setup.cloudflare"),
  tailscale: () => t("setup.tailscale"),
  domain: () => t("setup.domain"),
  proxy: () => t("setup.proxy")
}
const METHOD_LABEL: Record<Method, () => string> = { direct: () => t("setup.direct"), docker: () => t("setup.docker") }

// The questions are this file's; what they lead to are Effects on the machine (system.ts, update.ts), run here.
type Work<A> = Effect.Effect<A, SetupFailed | BadChecksum, Machine | FileSystem.FileSystem>
const runtime = ManagedRuntime.make(Machine.layer)
const machine = await runtime.runPromise(Machine)

function fail(cause: Cause.Cause<SetupFailed | BadChecksum>): never {
  const e = Cause.squash(cause)
  stop((e as { _tag?: string })._tag === "BadChecksum" ? t("setup.badChecksum") : t("setup.failed", { reason: e instanceof Error ? e.message : String(e) }))
}

/** Work with nothing shown of its own, as when it prints links to open; a failure ends the wizard with what went wrong. */
async function doing<A>(work: Work<A>): Promise<A> {
  const end = await runtime.runPromiseExit(work)
  return Exit.isSuccess(end) ? end.value : fail(end.cause)
}

/** Runs `work` under a spinner. Ctrl+C leaves at once: only for what can be left halfway and done again. */
async function step<A>(start: string, done: string, work: Work<A>): Promise<A> {
  const s = spinner()
  s.start(start)
  const end = await runtime.runPromiseExit(work)
  if (Exit.isFailure(end)) {
    s.error(start)
    return fail(end.cause)
  }
  s.stop(done)
  return end.value
}

const LEAVING = ["SIGINT", "SIGTERM", "SIGHUP"] as const // Ctrl+C, a stop, a connection that dropped
/**
 * Work that must not be left halfway: no spinner (it exits on Ctrl+C, whatever is going on). Asked to leave, the wizard
 * stays until the work has undone itself, or finished: the work is told, and says which.
 */
async function guarded<A>(start: string, work: (leaving: Effect.Effect<void>) => Work<A>): Promise<A> {
  log.step(start)
  const asked = Deferred.makeUnsafe<void>()
  const leave = () => void Deferred.doneUnsafe(asked, Exit.void)
  for (const signal of LEAVING) process.on(signal, leave)
  try {
    return await doing(work(Deferred.await(asked)))
  } finally {
    for (const signal of LEAVING) process.off(signal, leave)
  }
}

/** Waits for Zorel, checks the agents' sandbox, offers the AI's sign-in, then helps create the first owner's account. */
async function finish(i: Installed, fresh = false) {
  const info = await step(t("setup.starting"), t("setup.started"), Effect.flatMap(machine.waitUp(), (up) => (up ? Effect.succeed(up) : Effect.fail(new SetupFailed({ reason: t("setup.notStarted", { logs: logsCommand(i.method) }) })))))
  const box = await step(t("setup.sandboxChecking"), t("setup.sandboxChecked"), machine.trySandbox(i.method))
  if (!box.ok) log.warn(t("setup.sandboxOff", { reason: box.out.split("\n").at(-1) ?? "" }))
  // Zorel works without it; then a newer version is installed by this wizard only.
  const cli = await doing(Effect.catchTag(machine.enableUpdates(i), "SetupFailed", (e) => Effect.sync(() => log.warn(t("setup.updatesOff", { reason: e.reason })))))
  const needsOwner = info.needsOwner && !(await setupOwner(i))
  if (fresh) await signIn(i)
  if (i.access === "domain") log.info(t("setup.dnsNote", { host: new URL(i.url).host }))
  log.info(t("setup.pairTip", { cmd: cli ? "zorel pair" : pairCommand(i.method) }))
  outro(needsOwner ? t("setup.doneUp", { url: i.url }) : t("setup.hasOwner", { url: i.url }))
}

async function setupOwner(i: Installed): Promise<boolean> {
  const method = answered(await select({
    message: t("setup.ownerSetup"),
    initialValue: "terminal",
    options: [
      { value: "terminal", label: t("setup.ownerTerminal") },
      { value: "invite", label: t("setup.ownerInvite") }
    ]
  }))
  if (method === "invite") {
    await pair(i)
    return false
  }
  const created = await doing(machine.run(asService(i.method, "owner"), { show: true }))
  if (!created.ok) log.warn(t("setup.ownerResume"))
  return created.ok
}

/** `zorel-server pair` as the server runs it: the first owner's code, or the owner's for a new computer. */
async function pair(i: Installed) {
  if (!(await doing(machine.run(asService(i.method, "pair"), { show: true }))).ok) log.warn(t("setup.pairFailed", { cmd: pairCommand(i.method) }))
}

/** The AI the agents run on, signed in from this terminal: one after the other, or later in the app. */
async function signIn(i: Installed) {
  const left = new Map([["claude", "Claude"], ["codex", "Codex (ChatGPT)"]])
  while (left.size) {
    const ai = answered(
      await select<string>({
        message: left.size === 2 ? t("setup.ai") : t("setup.aiMore"),
        showInstructions: false,
        initialValue: "later",
        options: [{ value: "later", label: t("setup.aiLater"), hint: t("setup.aiLaterHint") }, ...[...left].map(([value, label]) => ({ value, label }))]
      })
    )
    if (ai === "later") return
    if ((await doing(machine.run(asService(i.method, "signin", ai), { show: true }))).ok) left.delete(ai)
    else log.warn(t("setup.aiFailed"))
  }
}

async function installFresh(arch: string, systemd: boolean, docker: boolean, language: Language) {
  const easiest: Access = Bun.which("cloudflared") ? "cloudflare" : "tailscale" // one link to open, unless Cloudflare is here already
  const access = answered(
    await select<Access>({
      message: t("setup.access"),
      showInstructions: false,
      initialValue: easiest,
      options: (["tailscale", "cloudflare", "domain", "proxy"] as const).map((value) => ({
        value,
        label: ACCESS_LABEL[value](),
        hint: value === easiest ? `${t(`setup.${value}Hint`)} · ${t("setup.recommended")}` : t(`setup.${value}Hint`)
      }))
    })
  )
  // What each way needs to know; Tailscale finds its own address once the machine is on the tailnet.
  let url: string | undefined
  let token: string | undefined
  let host: string | undefined
  if (access === "cloudflare") {
    note(t("setup.cloudflareSteps"), t("setup.cloudflare"))
    token = tunnelToken(answered(await password({ message: t("setup.cloudflareToken"), validate: (v) => (tunnelToken(v ?? "") ? undefined : t("setup.badToken")) })))
    host = answered(await text({ message: t("setup.cloudflareHost"), placeholder: "zorel.example.com", validate: (v) => (hostOf(v ?? "") ? undefined : t("setup.badHost")) }))
    url = `https://${hostOf(host)}`
  }
  if (access === "domain") {
    host = hostOf(answered(await text({ message: t("setup.domainName"), placeholder: "zorel.example.com", validate: (v) => (hostOf(v ?? "") ? undefined : t("setup.badHost")) })))
    url = `https://${host}`
  }
  if (access === "proxy") url = httpsOrigin(answered(await text({ message: t("setup.proxyUrl"), placeholder: "https://zorel.example.com", validate: (v) => (httpsOrigin(v ?? "") ? undefined : t("setup.badUrl")) })))

  const method = answered(
    await select<Method>({
      message: t("setup.method"),
      showInstructions: false,
      initialValue: "docker",
      options: [
        { value: "docker", label: t("setup.docker"), hint: `${docker ? t("setup.dockerHint") : t("setup.dockerMissing")} · ${t("setup.recommended")}` },
        { value: "direct", label: t("setup.direct"), hint: systemd ? t("setup.directHint") : t("setup.needsSystemd"), disabled: !systemd }
      ]
    })
  )
  const installsDocker = method === "docker" && !docker
  const also = [...(installsDocker ? ["Docker (get.docker.com)"] : []), ...(access === "tailscale" && !Bun.which("tailscale") ? ["Tailscale (tailscale.com)"] : [])]
  note(
    [
      t("setup.summary", { url: url ?? t("setup.summaryTailscaleUrl"), access: ACCESS_LABEL[access](), method: METHOD_LABEL[method]() }),
      ...(also.length ? [t("setup.summaryAlso", { what: also.join(", ") })] : []),
      ...(access === "tailscale" ? [t("setup.summaryTailscale")] : [])
    ].join("\n")
  )
  if (!(await yes(t("setup.confirm"), true))) stop(t("setup.cancelled"))

  // Nothing on the machine changes before this point.
  if (installsDocker) await step(t("setup.dockerInstalling"), t("setup.dockerInstalled"), machine.installDocker)
  if (access === "tailscale") {
    log.step(t("setup.tailscaleUp"))
    url = await doing(machine.setupTailscale) // no spinner: it prints links to open
  }
  if (!url) stop(t("setup.cancelled"))
  await doing(machine.alone)
  const installed = withImage({ method, access, url, language })
  await put(installed, arch)
  if (access !== "tailscale") await step(t("setup.accessSetting"), t("setup.accessReady"), machine.setupAccess(access, { token, host, arch }))
  await doing(machine.saveInstall(withVersion(installed)))
  await finish(installed, true)
}

/** The new version on this machine, nothing in use touched: the image pulled, or the bundle unpacked and what it needs installed. */
const fetchVersion = (i: Installed, arch: string) =>
  step(t("setup.downloading"), t("setup.downloaded"), i.method === "docker" ? machine.pullImage(i.image) : machine.fetchProgram(arch, flag(args, "bundle")))

/** The first version in place and running. */
async function put(i: Installed, arch: string) {
  await fetchVersion(i, arch)
  await step(t("setup.installing"), t("setup.installed"), i.method === "docker" ? machine.runContainer(i.url, i.image, i.language) : placeDirect(i))
}
const placeDirect = (i: Installed) => machine.ensureUser.pipe(Effect.andThen(machine.placeProgram()), Effect.andThen(systemNeeds), Effect.andThen(machine.startDirect(i.url, i.language)))

/** What a direct install takes from the system's packages. */
const systemNeeds = Effect.gen(function* () {
  const last = (out: string) => out.split("\n").at(-1) ?? ""
  const deps = yield* machine.browserDeps
  if (!deps.ok) yield* Effect.sync(() => log.warn(t("setup.browserDeps", { reason: last(deps.out) })))
  const box = yield* machine.sandboxDeps
  if (!box.ok) yield* Effect.sync(() => log.warn(t("setup.sandboxDeps", { reason: last(box.out) })))
  const meet = yield* machine.meetingDeps
  if (!meet.ok) yield* Effect.sync(() => log.warn(t("setup.meetingDeps", { reason: last(meet.out) })))
})

/** A newer version in its place; the one in use comes back when the new one doesn't start. */
async function upgrade(saved: Installed, arch: string) {
  const i = withImage(saved)
  await fetchVersion(i, arch)
  const done = await guarded(t("setup.updating"), (leaving) => update(i, leaving))
  if (!done.ok && done.left) stop(t("setup.updateLeft"))
  if (!done.ok) {
    log.error(t("setup.updateUndone"))
    note(done.reason, t("setup.updateWhy"))
    process.exit(1)
  }
  log.success(t("setup.updateTried"))
  await doing(machine.saveInstall({ ...withVersion(i), previous: { at: Date.now(), ...(saved.image && { image: saved.image }), ...(saved.version && { version: saved.version }) } }))
  if (i.method === "direct") await doing(systemNeeds) // a new browser may need more
  return finish(i)
}

/** The version before the last update, back with the database of that moment: what came after it is set aside, said first. */
async function goBack({ previous, image: _, version: __, ...i }: Installed, when: string) {
  log.warn(t("setup.revertWarning", { when }))
  if (!(await yes(t("setup.revertConfirm"), false))) stop(t("setup.cancelled"))
  const aside = await guarded(t("setup.reverting"), () => revert(i))
  const back: Installed = { ...i, ...(previous?.image && { image: previous.image }), ...(previous?.version && { version: previous.version }) }
  await doing(machine.saveInstall(back))
  log.success(t("setup.reverted"))
  log.info(t("setup.revertKept", { where: aside }))
  return finish(back)
}

/** `--image` is remembered: the next update takes the same one. */
const withImage = (i: Installed): Installed => {
  const image = flag(args, "image") ?? i.image
  return image ? { ...i, image } : i
}

/** What was just installed: this program's own version (the bundle it came in, the image released with it). */
const withVersion = ({ version: _, ...i }: Installed): Installed => {
  const version = ownVersion()
  return version ? { ...i, version } : i
}

async function manage(i: Installed, arch: string) {
  log.info(t("setup.existing", { method: METHOD_LABEL[i.method](), url: i.url }))
  const when = new Date(i.previous?.at ?? 0).toLocaleString(i.language, { dateStyle: "short", timeStyle: "short" })
  const previous = i.previous !== undefined && (await doing(hasPrevious(i.method)))
  const needsOwner = (await doing(machine.waitUp(2)))?.needsOwner
  const action = answered(
    await select({
      message: t("setup.whatNow"),
      showInstructions: false,
      options: [
        ...(needsOwner ? [{ value: "owner", label: t("setup.ownerTerminal") }] : []),
        { value: "update", label: t("setup.update"), hint: t("setup.updateHint") },
        { value: "code", label: t("setup.newCode"), hint: t("setup.newCodeHint") },
        ...(previous ? [{ value: "revert", label: t("setup.revert"), hint: t("setup.revertHint", { when }) }] : []),
        { value: "uninstall", label: t("setup.uninstall"), hint: t("setup.uninstallHint") }
      ]
    })
  )
  if (action === "owner") {
    await setupOwner(i)
    return
  }
  if (action === "code") return pair(i)
  await doing(machine.alone)
  if (action === "update") return upgrade(i, arch)
  if (action === "revert") return goBack(i, when)
  if (!(await yes(t("setup.uninstallConfirm"), false))) stop(t("setup.cancelled"))
  const deleteData = await yes(t("setup.deleteData"), false)
  await step(t("setup.installing"), t("setup.uninstalled"), Effect.andThen(forgetPrevious(i.method, deleteData), machine.uninstall(i, deleteData)))
  outro(deleteData ? t("setup.uninstalled") : t("setup.dataKept", { where: i.method === "docker" ? `${VOLUME}, ${HOME_VOLUME} (docker volume)` : DATA }))
}

async function main() {
  const existing = await doing(machine.installed)
  const language = existing?.language ?? (await chooseLanguage())
  setLocale(language)
  intro(t("setup.title"))
  if (process.platform !== "linux") stop(t("setup.notLinux"))
  if (!isRoot()) stop(t("setup.notRoot"))
  const arch = archOf(process.arch)
  if (!arch) stop(t("setup.notLinux"))
  const s = spinner()
  s.start(t("setup.checking"))
  const systemd = hasSystemd()
  const docker = await doing(machine.hasDocker)
  s.stop(t("setup.checked", { arch, extras: [systemd ? "systemd" : t("setup.noSystemd"), docker ? "Docker" : t("setup.noDocker")].join(" · ") }))
  if (!systemd && !docker) stop(t("setup.needsSystemd"))
  if (existing) return manage(existing, arch)
  return installFresh(arch, systemd, docker, language)
}

await main()
await runtime.dispose()
