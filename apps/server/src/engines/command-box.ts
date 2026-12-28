// The sandbox of a command Zorel itself runs for an agent (spec 063): the rules of the agent's own shell (fs-scope.ts), and
// no internet unless the person said yes to it. The computer's own network (localhost) stays: tests open ports. Undefined
// where there is no sandbox (Windows, a Linux without bubblewrap).
import { existsSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { bwrapArgs, bwrapPath } from "./bwrap"
import { CACHE_PATHS, confinement, type Reach } from "./fs-scope"
import { SANDBOX_EXEC, seatbeltProfile } from "./seatbelt"

// Doors to programs outside the sandbox that a read-only folder doesn't close: a socket there still answers.
const DOORS = [`/run/user/${process.getuid?.() ?? 0}`, "/run/dbus", "/run/docker.sock", "/run/containerd", "/run/podman", "/run/libvirt"]
const closed = () => DOORS.filter(existsSync).flatMap((p) => (statSync(p).isDirectory() ? ["--tmpfs", p] : ["--ro-bind", "/dev/null", p]))

const LOCAL_ONLY = [
  "(deny network*)",
  '(allow network-bind (local ip "localhost:*"))',
  '(allow network-inbound (local ip "localhost:*"))',
  '(allow network-outbound (remote ip "localhost:*"))'
].join("\n")

export const commandBox = (o: { readonly cwd: string; readonly reach: Reach; readonly network: boolean }): ReadonlyArray<string> | undefined => {
  const box = () => confinement({ cwd: o.cwd, reach: o.reach, access: "workspace", write: [tmpdir(), "/tmp", "/private/tmp", ...CACHE_PATHS] })
  if (process.platform === "darwin" && existsSync(SANDBOX_EXEC)) return [SANDBOX_EXEC, "-p", o.network ? seatbeltProfile(box()) : `${seatbeltProfile(box())}\n${LOCAL_ONLY}`]
  const bwrap = bwrapPath()
  if (!bwrap) return undefined
  const args = bwrapArgs(bwrap, box())
  return [...args.slice(0, -1), ...closed(), ...(o.network ? [] : ["--unshare-net"]), "--"]
}
