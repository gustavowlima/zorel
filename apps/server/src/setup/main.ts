// Zorel's server setup (curl -fsSL https://zorel.dev/server | sh, which downloads the server bundle, checks it and runs
// its `zorel-server setup` as root): a few questions in the terminal (@clack/prompts), in the person's language, then Zorel installed as a system
// service (or in Docker), reached through a tunnel that keeps the machine's IP hidden by default, ending with the
// first owner's code to type in the Zorel app. Run again, it updates, makes a new code or uninstalls. Flags: --lang, --bundle (a local
// or other server bundle), --image (another Docker image).
import { cancel, confirm, intro, isCancel, log, note, outro, select, spinner, text } from "@clack/prompts"
import { type Language, setLocale, t } from "@zorel/i18n"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Access, archOf, DATA, flag, hostOf, httpsOrigin, IMAGE, type Installed, languageFlag, languageOf, type Method, pairCommand, VOLUME } from "./plan.ts"
import * as sys from "./system.ts"

const args = process.argv.slice(3) // zorel-server setup …

/** A prompt's answer, or the wizard ends here having changed nothing (Ctrl+C, Esc). */
function answered<T>(value: T): Exclude<T, symbol> {
  if (isCancel(value)) {
    cancel(t("setup.cancelled"))
    process.exit(0)
  }
  return value as Exclude<T, symbol>
}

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

/** Runs `work` under a spinner; a failure ends the wizard with what went wrong. */
async function step<T>(start: string, done: string, work: () => Promise<T>): Promise<T> {
  const s = spinner()
  s.start(start)
  try {
    const value = await work()
    s.stop(done)
    return value
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e)
    s.error(reason === "checksum" ? t("setup.badChecksum") : t("setup.failed", { reason }))
    process.exit(1)
  }
}

/** Waits for Zorel, then prints the first owner's code while there's no owner. */
async function finish(i: Installed) {
  const info = await step(t("setup.starting"), t("setup.started"), async () => {
    const up = await sys.waitUp()
    if (!up) throw new Error(t("setup.notStarted", { logs: sys.logsCommand(i.method) }))
    return up
  })
  if (i.access === "domain") log.info(t("setup.dnsNote", { host: new URL(i.url).host }))
  if (info.needsOwner) await pair(i)
  log.info(t("setup.pairTip", { cmd: pairCommand(i.method) }))
  outro(info.needsOwner ? t("setup.doneUp", { url: i.url }) : t("setup.hasOwner", { url: i.url }))
}

/** `zorel-server pair` as the server runs it: the first owner's code, or the owner's for a new computer. */
async function pair(i: Installed) {
  if (!(await sys.run(pairCommand(i.method).split(" "), { show: true })).ok) log.warn(t("setup.pairFailed", { cmd: pairCommand(i.method) }))
}

async function installFresh(arch: string, systemd: boolean, docker: boolean, language: Language) {
  const access = answered(
    await select<Access>({
      message: t("setup.access"),
      initialValue: "cloudflare",
      options: [
        { value: "cloudflare", label: t("setup.cloudflare"), hint: `${t("setup.cloudflareHint")} · ${t("setup.recommended")}` },
        { value: "tailscale", label: t("setup.tailscale"), hint: t("setup.tailscaleHint") },
        { value: "domain", label: t("setup.domain"), hint: t("setup.domainHint") },
        { value: "proxy", label: t("setup.proxy"), hint: t("setup.proxyHint") }
      ]
    })
  )
  // What each way needs to know; Tailscale finds its own address once the machine is on the tailnet.
  let url: string | undefined
  let token: string | undefined
  let host: string | undefined
  let installTailscale = false
  if (access === "cloudflare") {
    note(t("setup.cloudflareSteps"), t("setup.cloudflare"))
    token = answered(await text({ message: t("setup.cloudflareToken"), validate: (v) => (v?.trim() ? undefined : t("setup.required")) })).trim()
    host = answered(await text({ message: t("setup.cloudflareHost"), placeholder: "zorel.example.com", validate: (v) => (hostOf(v ?? "") ? undefined : t("setup.badHost")) }))
    url = `https://${hostOf(host)}`
  }
  if (access === "tailscale" && !Bun.which("tailscale")) {
    installTailscale = answered(await confirm({ message: t("setup.tailscaleInstall") }))
    if (!installTailscale) stop(t("setup.cancelled"))
  }
  if (access === "domain") {
    host = hostOf(answered(await text({ message: t("setup.domainName"), placeholder: "zorel.example.com", validate: (v) => (hostOf(v ?? "") ? undefined : t("setup.badHost")) })))
    url = `https://${host}`
  }
  if (access === "proxy") url = httpsOrigin(answered(await text({ message: t("setup.proxyUrl"), placeholder: "https://zorel.example.com", validate: (v) => (httpsOrigin(v ?? "") ? undefined : t("setup.badUrl")) })))

  const method = answered(
    await select<Method>({
      message: t("setup.method"),
      initialValue: systemd ? "direct" : "docker",
      options: [
        { value: "direct", label: t("setup.direct"), hint: systemd ? `${t("setup.directHint")} · ${t("setup.recommended")}` : t("setup.needsSystemd"), disabled: !systemd },
        { value: "docker", label: t("setup.docker"), hint: docker ? t("setup.dockerHint") : t("setup.needsDocker"), disabled: !docker }
      ]
    })
  )
  if (access === "tailscale") {
    log.step(t("setup.tailscaleUp"))
    url = await step(t("setup.accessSetting"), t("setup.accessReady"), () => sys.setupTailscale(installTailscale))
  }
  if (!url) stop(t("setup.cancelled"))
  note(t("setup.summary", { url, access: ACCESS_LABEL[access](), method: METHOD_LABEL[method]() }))
  if (!answered(await confirm({ message: t("setup.confirm") }))) stop(t("setup.cancelled"))

  const installed: Installed = { method, access, url, language }
  await put(installed, arch)
  if (access !== "tailscale") await step(t("setup.accessSetting"), t("setup.accessReady"), () => sys.setupAccess(access, { token, host, arch }))
  sys.saveInstall(installed)
  await finish(installed)
}

/** The program in place (downloaded, or pulled) and running, for a new install or an update. */
async function put(i: Installed, arch: string) {
  if (i.method === "docker") {
    await step(t("setup.downloading"), t("setup.installed"), () => sys.startDocker(i.url, flag(args, "image") ?? IMAGE, i.language))
    return
  }
  const work = mkdtempSync(join(tmpdir(), "zorel-setup-"))
  try {
    const bundle = await step(t("setup.downloading"), t("setup.downloaded"), () => sys.fetchBundle(arch, flag(args, "bundle"), work))
    await step(t("setup.installing"), t("setup.installed"), async () => {
      await sys.ensureUser()
      await sys.installProgram(bundle)
      const deps = await sys.browserDeps()
      if (!deps.ok) log.warn(t("setup.browserDeps", { reason: deps.out.split("\n").at(-1) ?? "" }))
      const box = await sys.sandboxDeps()
      if (!box.ok) log.warn(t("setup.sandboxDeps", { reason: box.out.split("\n").at(-1) ?? "" }))
      await sys.startDirect(i.url, i.language)
    })
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

async function manage(i: Installed, arch: string) {
  log.info(t("setup.existing", { method: METHOD_LABEL[i.method](), url: i.url }))
  const action = answered(
    await select({
      message: t("setup.whatNow"),
      options: [
        { value: "update", label: t("setup.update"), hint: t("setup.updateHint") },
        { value: "code", label: t("setup.newCode"), hint: t("setup.newCodeHint") },
        { value: "uninstall", label: t("setup.uninstall"), hint: t("setup.uninstallHint") }
      ]
    })
  )
  if (action === "update") {
    await put(i, arch)
    return finish(i)
  }
  if (action === "code") return pair(i)
  if (!answered(await confirm({ message: t("setup.uninstallConfirm"), initialValue: false }))) stop(t("setup.cancelled"))
  const deleteData = answered(await confirm({ message: t("setup.deleteData"), initialValue: false }))
  await step(t("setup.installing"), t("setup.uninstalled"), () => sys.uninstall(i, deleteData))
  outro(deleteData ? t("setup.uninstalled") : t("setup.dataKept", { where: i.method === "docker" ? `volume ${VOLUME}` : DATA }))
}

async function main() {
  const existing = sys.installed()
  const language = existing?.language ?? (await chooseLanguage())
  setLocale(language)
  intro(t("setup.title"))
  if (process.platform !== "linux") stop(t("setup.notLinux"))
  if (!sys.isRoot()) stop(t("setup.notRoot"))
  const arch = archOf(process.arch)
  if (!arch) stop(t("setup.notLinux"))
  const s = spinner()
  s.start(t("setup.checking"))
  const systemd = sys.hasSystemd()
  const docker = await sys.hasDocker()
  s.stop(t("setup.checked", { arch, extras: [systemd ? "systemd" : t("setup.noSystemd"), docker ? "Docker" : t("setup.noDocker")].join(" · ") }))
  if (!systemd && !docker) stop(t("setup.needsSystemd"))
  if (existing) return manage(existing, arch)
  return installFresh(arch, systemd, docker, language)
}

await main()
