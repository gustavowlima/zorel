// What the Meet sign-in runs on Linux besides a browser, and the package that brings each one. The Docker image has them
// all (Dockerfile); a direct install takes them from the system (setup/system.ts).
const PROGRAMS = ["Xvfb", "xdotool", "ffmpeg"] as const
type Program = (typeof PROGRAMS)[number]
const PACKAGES: Record<string, Record<Program, string>> = {
  "apt-get": { Xvfb: "xvfb", xdotool: "xdotool", ffmpeg: "ffmpeg" },
  dnf: { Xvfb: "xorg-x11-server-Xvfb", xdotool: "xdotool", ffmpeg: "ffmpeg-free" },
  zypper: { Xvfb: "xorg-x11-server-Xvfb", xdotool: "xdotool", ffmpeg: "ffmpeg" }
}

type Which = (program: string) => string | null
const which: Which = (program) => Bun.which(program)

export const missingPrograms = (has: Which = which): Program[] => PROGRAMS.filter((p) => !has(p))

/** The command that installs them, with the system's own package manager; undefined when it isn't one we know. */
export function installCommand(programs: ReadonlyArray<Program>, has: Which = which): string[] | undefined {
  const found = Object.entries(PACKAGES).find(([manager]) => has(manager))
  return found && [found[0], "install", "-y", ...programs.map((p) => found[1][p])]
}
