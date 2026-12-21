// Bundle the pinned Sherpa speech runtime beside the server for the selected release platform.
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import manifest from "../package.json" with { type: "json" }

const platform = process.env.ZOREL_PLATFORM ?? process.platform
const arch = process.env.ZOREL_ARCH ?? process.arch
const native = `sherpa-onnx-${platform === "win32" ? "win" : platform}-${arch}`
const speech = "sherpa-onnx-node"
const version = manifest.optionalDependencies[speech]
const work = mkdtempSync(join(tmpdir(), "zorel-speech-"))
const destination = join(process.env.ZOREL_BUILD_DIR ?? join(import.meta.dir, "../dist"), "speech", "node_modules")

try {
  writeFileSync(join(work, "package.json"), JSON.stringify({ private: true, dependencies: { [speech]: version } }))
  const install = Bun.spawn([process.execPath, "install", "--ignore-scripts", "--linker=hoisted", `--os=${platform}`, `--cpu=${arch}`], {
    cwd: work, stdout: "inherit", stderr: "inherit"
  })
  if ((await install.exited) !== 0) throw new Error("Could not stage the meeting speech runtime")
  mkdirSync(destination, { recursive: true })
  for (const name of [speech, native]) {
    const target = join(destination, name)
    rmSync(target, { force: true, recursive: true })
    cpSync(join(work, "node_modules", name), target, { recursive: true, dereference: true })
  }
} finally {
  rmSync(work, { force: true, recursive: true })
}
