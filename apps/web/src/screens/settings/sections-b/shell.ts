// What only the Rust shell can do for part B: open a link in the system browser, sign with this computer's device key,
// check and pair with a team server (the keychain). The Rust commands are named here; until they exist each rejects,
// and the screens show their failed state (see the final report of the settings part B port for their contracts).
import { platform } from "../../../platform"
import { shell as base } from "../shell"

const invoke = <T = unknown>(command: string, args?: Record<string, unknown>) => platform.call<T>(command, args)
import type { PairingAnswer } from "./types"
import type { Verdict } from "./rules/invite"

type PairFailure = "nameNeeded" | "wrongServer" | "notAServer" | "refused" | "network"

interface PairArgs {
  origin: string
  code: string
  person: string | null
  fp: string | undefined
}

export const shell = {
  /** Opens a web address in the person's browser (http and https only; the shell checks again): part A's command. */
  openUrl: (url: string): Promise<void> => base.openExternal(url),
  /** The engine's address, as people type it (never its secret). */
  async engineOrigin(): Promise<string> {
    return invoke<string>("engine_base").catch(() => "")
  },
  /** This computer's device id on the team server it is signed in to; null without one (desktop mode). */
  teamDevice: (): Promise<string | null> => invoke<string | null>("team_device"),
  isTeamServer: (): Promise<boolean> => invoke<boolean>("is_team_server"),
  /** A code for another device of the person, signed by this computer's key (POST /api/devices/:id/pair). */
  teamPairing: (name: string | null): Promise<PairingAnswer> => invoke<PairingAnswer>("team_pairing", { name }),
  /** Asks the invite's server for its key and judges it against the invite's fingerprint. */
  checkServer: (origin: string, fp: string | undefined): Promise<Verdict> => invoke<Verdict>("places_check_server", { origin, fp: fp ?? null }),
  /** Makes this computer's key, claims the code, keeps the device in the keychain, adds the server and switches to it. */
  async pairServer(args: PairArgs): Promise<{ ok: true } | { ok: false; reason: PairFailure }> {
    try {
      await invoke("places_pair", { ...args, fp: args.fp ?? null })
      return { ok: true }
    } catch (error) {
      const reason = String(error)
      const known: PairFailure[] = ["nameNeeded", "wrongServer", "notAServer", "refused"]
      return { ok: false, reason: known.find((k) => k === reason) ?? "network" }
    }
  },
  /** A skill file's text, read from this computer (the shell reads only paths the engine listed as skills). */
  readFile: (path: string): Promise<string> => invoke<string>("read_skill_file", { path }),
  async copy(text: string): Promise<void> {
    await navigator.clipboard.writeText(text)
  }
}
