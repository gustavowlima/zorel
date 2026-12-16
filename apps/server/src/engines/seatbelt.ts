// Seatbelt, the macOS sandbox: a confinement's rules (fs-scope.ts) in its language. Used by the ACP engines and by git.
import type { Confinement, Rule } from "./fs-scope.ts"

export const SANDBOX_EXEC = "/usr/bin/sandbox-exec"
const quote = (p: string) => JSON.stringify(p) // Seatbelt strings use the same escapes as JSON

// Seatbelt profile: everything allowed except writing outside the open folders (and the terminal devices a shell
// needs). Reads: file-read-data (contents and listings) is closed under a hidden folder and opened again under an open
// one; stat stays open so a path through a closed folder still resolves. Seatbelt applies the LAST rule that matches, so
// the rules go out a folder before what lies inside it: the narrowest wins.
const SEATBELT: Record<Rule["mode"], (p: string) => string[]> = {
  hide: (p) => [`(deny file-read-data (subpath ${p}))`, `(deny file-write* (subpath ${p}))`],
  read: (p) => [`(allow file-read-data (subpath ${p}))`, `(deny file-write* (subpath ${p}))`],
  write: (p) => [`(allow file-read-data (subpath ${p}))`, `(allow file-write* (subpath ${p}))`]
}
export const seatbeltProfile = (box: Confinement): string =>
  [
    "(version 1)",
    "(allow default)",
    "(deny file-write*)",
    ...box.rules.flatMap((r) => SEATBELT[r.mode](quote(r.path))),
    '(allow file-write* (literal "/dev/null") (literal "/dev/zero") (literal "/dev/tty") (literal "/dev/ptmx") (literal "/dev/dtracehelper") (regex #"^/dev/ttys[0-9]+$") (regex #"^/dev/fd/"))'
  ].join("\n")
