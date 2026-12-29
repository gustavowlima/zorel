import { expect, test } from "bun:test"
import { installCommand, missingPrograms } from "./sign-in-programs"

const machine = (...programs: string[]) => (p: string) => (programs.includes(p) ? `/usr/bin/${p}` : null)

test("only what is missing is installed, by the name each system gives it", () => {
  const ubuntu = machine("apt-get", "Xvfb", "ffmpeg")
  expect(missingPrograms(ubuntu)).toEqual(["xdotool"])
  expect(installCommand(["xdotool"], ubuntu)).toEqual(["apt-get", "install", "-y", "xdotool"])
  const fedora = machine("dnf")
  expect(installCommand(missingPrograms(fedora), fedora)).toEqual(["dnf", "install", "-y", "xorg-x11-server-Xvfb", "xdotool", "ffmpeg-free"])
  expect(missingPrograms(machine("Xvfb", "xdotool", "ffmpeg"))).toEqual([])
  expect(installCommand(["xdotool"], machine("pacman"))).toBeUndefined()
})
