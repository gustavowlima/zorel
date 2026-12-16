// The wizard's update: the new version is fetched while the old one still serves, then the old one is set aside whole
// (the program or container, its settings, a copy of the database) until the new one answers. When it doesn't, the old
// one comes back as it was. Nothing new was served meanwhile, so putting the database back loses nothing.
// Never two versions at once: both would write the same SQLite file. After an update that worked, the old one stays
// aside until the next, so the person may still go back to it (`revert`), with the database of that moment.
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs"
import { join } from "node:path"
import { BACKUP, CONTAINER, DATA, ETC, type Installed, type Method, OPT, UNIT, VOLUME } from "./plan.ts"
import * as sys from "./system.ts"

const OLD = `${OPT}.old`
const OLD_CONTAINER = `${CONTAINER}-old`
const ENV = join(ETC, "zorel.env")
const BEFORE = join(BACKUP, "before-update") // the database as the version set aside left it
const AFTER = join(BACKUP, "before-going-back") // what was there when the person went back
const docker = (...args: string[]) => sys.run(["docker", ...args])

interface Way {
  readonly dataDir: () => Promise<string>
  readonly setAside: () => Promise<void>
  readonly start: (i: Installed) => Promise<void>
  readonly putBack: () => Promise<void>
  readonly dropOld: () => Promise<void>
}

const WAYS: Record<Method, Way> = {
  direct: {
    dataDir: async () => DATA,
    setAside: async () => {
      // An update cut short (a power loss) left the working version aside: it is the one to keep.
      if (!existsSync(OPT) && existsSync(OLD)) renameSync(OLD, OPT)
      await WAYS.direct.dropOld()
      await sys.must(["systemctl", "stop", "zorel"])
      renameSync(OPT, OLD)
      // The old program starts with its own settings: a new one may name what it doesn't have.
      copyFileSync(ENV, join(OLD, "zorel.env"))
      copyFileSync(UNIT, join(OLD, "zorel.service"))
    },
    start: async (i) => {
      sys.placeProgram(OLD)
      await sys.startDirect(i.url, i.language)
    },
    putBack: async () => {
      await sys.run(["systemctl", "stop", "zorel"])
      if (existsSync(OLD)) {
        rmSync(OPT, { recursive: true, force: true })
        renameSync(OLD, OPT)
        renameSync(join(OPT, "zorel.env"), ENV)
        copyFileSync(join(OPT, "zorel.service"), UNIT)
        await sys.ownEnv()
      }
      await sys.must(["systemctl", "daemon-reload"])
    },
    dropOld: async () => rmSync(OLD, { recursive: true, force: true })
  },
  docker: {
    // The volume's folder on this machine: the same copy works for both ways.
    dataDir: async () => (await sys.must(["docker", "volume", "inspect", "-f", "{{.Mountpoint}}", VOLUME])).trim(),
    setAside: async () => {
      // As above: cut short, the working container may only be there under its old name.
      if ((await docker("inspect", CONTAINER)).ok) await WAYS.docker.dropOld()
      else await sys.must(["docker", "rename", OLD_CONTAINER, CONTAINER])
      await sys.must(["docker", "stop", "-t", "30", CONTAINER])
      await sys.must(["docker", "rename", CONTAINER, OLD_CONTAINER])
    },
    start: (i) => sys.runContainer(i.url, i.image, i.language),
    putBack: async () => {
      if (!(await docker("inspect", OLD_CONTAINER)).ok) return
      await sys.dropContainer(CONTAINER)
      await sys.must(["docker", "rename", OLD_CONTAINER, CONTAINER])
    },
    dropOld: () => sys.dropContainer(OLD_CONTAINER)
  }
}
const RESTART: Record<Method, string[]> = { direct: ["systemctl", "start", "zorel"], docker: ["docker", "start", CONTAINER] }

const isDb = (f: string) => f.startsWith("zorel.db")
/** The database's files (its WAL too) from one folder to another, replacing what is there. The server must be stopped. */
export async function copyDb(from: string, to: string) {
  mkdirSync(to, { recursive: true, mode: 0o700 })
  for (const f of readdirSync(to).filter(isDb)) rmSync(join(to, f))
  // cp keeps the owner: the server isn't root.
  for (const f of readdirSync(from).filter(isDb)) await sys.must(["cp", "-p", join(from, f), join(to, f)])
}

export type Updated = { ok: true } | { ok: false; reason: string }

/** Swaps to the version already fetched (the unpacked program, or the pulled image); back to the old one when it doesn't answer. */
export async function update(i: Installed): Promise<Updated> {
  const way = WAYS[i.method]
  const data = await way.dataDir()
  let reason = ""
  let copied = false
  try {
    await way.setAside()
    await copyDb(data, BEFORE)
    copied = true
    await way.start(i)
    const up = await sys.waitUp(180, i.method)
    if (up) return { ok: true }
    reason = await sys.lastLogs(i.method)
  } catch (e) {
    reason = e instanceof Error ? e.message : String(e)
  }
  await way.putBack()
  if (copied) await copyDb(BEFORE, data)
  await sys.must(RESTART[i.method])
  if (!(await sys.waitUp(90))) throw new Error(`${reason} (${sys.logsCommand(i.method)})`)
  return { ok: false, reason }
}

/** Whether the version before the last update is still here to go back to. */
export const hasPrevious = async (method: Method) =>
  existsSync(join(BEFORE, "zorel.db")) && (method === "direct" ? existsSync(OLD) : (await docker("inspect", OLD_CONTAINER)).ok)

/** Back to the version before the last update, with its database; today's is kept aside (the folder returned). */
export async function revert(i: Installed): Promise<string> {
  const way = WAYS[i.method]
  const data = await way.dataDir()
  await sys.must(i.method === "docker" ? ["docker", "stop", "-t", "30", CONTAINER] : ["systemctl", "stop", "zorel"])
  await copyDb(data, AFTER) // before anything is replaced: it fails here, or nothing is lost
  await way.putBack()
  await copyDb(BEFORE, data)
  await sys.must(RESTART[i.method])
  return AFTER
}

/** Zorel is being removed: the version set aside goes with it (and the copies of the data, when the data does). */
export async function forgetPrevious(method: Method, deleteData: boolean) {
  await WAYS[method].dropOld()
  if (deleteData) rmSync(BACKUP, { recursive: true, force: true })
}
