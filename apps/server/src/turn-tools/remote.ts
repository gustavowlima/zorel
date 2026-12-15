// Another computer over SSH (spec 017): the Installer's only. Nothing runs without the person's OK on the exact
// command; a host seen for the first time is trusted only after they compare its key. Never from outside text.
import { Effect } from "effect"
import { Actions } from "../audit.ts"
import * as Ssh from "../ssh.ts"
import { REMOTE_KEY_TOOL, REMOTE_TOOLS } from "../ssh.ts"
import { textResult } from "../tools.ts"
import type { TurnToolCtx, TurnToolModule } from "./context.ts"

const remoteCall = async ({ rt, chat, row, agent, step, finish, onWrite }: TurnToolCtx, name: string, args: Record<string, unknown>) => {
  const { run, audit, dataDir, askApproval } = rt
  if (agent?.builtin !== "installer" || row.outside) return textResult("Not available here.", true)
  const dir = Ssh.sshDir(dataDir)
  if (name === REMOTE_KEY_TOOL.name) return textResult(await Ssh.publicKey(dir))
  const target = Ssh.targetFrom(String(args.target ?? ""))
  const command = String(args.command ?? "").trim()
  if (!target) return textResult("target must be user@host or user@host:port.", true)
  if (!command || command.length > 4000) return textResult("command must be one command of at most 4000 characters.", true)
  await Ssh.publicKey(dir)
  const where = Ssh.targetText(target)
  const actor = { type: "agent" as const, id: agent.id }
  const allowed = (o: string) => o === "approved" || o === "always"
  if (!Ssh.isKnown(dir, target)) {
    const key = await Ssh.scanHost(target).catch(async (e: unknown) => {
      await run(Effect.logWarning("host key scan failed", { host: target.host, port: target.port, cause: String(e) }))
      return undefined
    })
    if (!key) return textResult(`${target.host} didn't answer on port ${target.port}.`, true)
    const s = await step(`Trust ${target.host}`, name, key.fingerprint)
    const card = `${where} answered with this key:\n\n${key.fingerprint}\n\nOn that computer, \`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub\` shows its own. Trust it only if they match.`
    if (!allowed(await run(askApproval(chat, row, agent, s, { kind: "network", tool: name, summary: `Trust ${target.host}?`, args: card, cwd: null, params: { where, fingerprint: key.fingerprint }, about: { what: "host", host: target.host } })))) {
      await finish(s, "refused")
      return textResult("The user didn't trust that host's key. Don't connect to it again unless they ask.", true)
    }
    Ssh.trust(dir, key.line)
    await run(audit.record(Actions.sshTrusted, { target: { id: where, name: where }, after: { fingerprint: key.fingerprint }, actor }))
    await finish(s, "ok")
  }
  const s = await step(`On ${target.host}: ${command.replace(/\s+/g, " ").slice(0, 80)}`, name, where)
  if (!allowed(await run(askApproval(chat, row, agent, s, { kind: "command", tool: name, summary: `Run on ${where}`, args: command, cwd: null, params: { where, command }, about: { what: "host", host: target.host } })))) {
    await finish(s, "refused")
    return textResult("The user declined this command. Don't run it again without asking.", true)
  }
  onWrite()
  const r = await Ssh.runRemote(dir, target, command)
  await run(audit.record(Actions.sshRan, { target: { id: where, name: where }, after: { command: command.slice(0, 500), exit: r.code }, actor }))
  await finish(s, r.code === 0 ? "ok" : "error", r.output)
  return textResult(`exit ${r.code}\n${r.output}`, r.code !== 0)
}

export const remote: TurnToolModule = { defs: REMOTE_TOOLS, handle: remoteCall }
