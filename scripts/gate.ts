// The full check, run one at a time: lint, types, then both test suites. A test that fails in the full run is run again
// ALONE: if it passes it is flaky (load), if it fails again it is real. Only real failures fail the gate.
//   bun run gate            everything
//   bun run gate --skip-web leave out the web suite (type-checks and lint still run)
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const ROOT = join(import.meta.dir, "..")
const LOCK = join(tmpdir(), "zorel-gate.lock")
const OUT = join(tmpdir(), `zorel-gate-${process.pid}`)
const skipWeb = process.argv.includes("--skip-web")

// One gate at a time: two full suites at once is what makes timing tests fail.
const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
if (existsSync(LOCK) && alive(Number(readFileSync(LOCK, "utf8")))) {
  console.error(`gate: another gate is running (pid ${readFileSync(LOCK, "utf8")}); wait for it`)
  process.exit(2)
}
writeFileSync(LOCK, String(process.pid))
mkdirSync(OUT, { recursive: true })
const done = (code: number) => {
  rmSync(LOCK, { force: true })
  rmSync(OUT, { recursive: true, force: true })
  process.exit(code)
}
process.on("SIGINT", () => done(130))

const run = async (cmd: string[], cwd = ROOT) => {
  const p = Bun.spawn(cmd, { cwd, stdout: "pipe", stderr: "pipe" })
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()])
  return { code: await p.exited, out: out + err }
}

const quick: Array<[string, string[]]> = [
  ["lint", ["bun", "run", "lint"]],
  ["typecheck", ["bun", "run", "typecheck"]],
  ["check:app", ["bun", "run", "check:app"]]
]
const real: string[] = []
const flaky: string[] = []

for (const [name, cmd] of quick) {
  const r = await run(cmd)
  console.log(`${r.code === 0 ? "ok  " : "FAIL"} ${name}`)
  if (r.code !== 0) {
    console.log(r.out.split("\n").filter((l) => /error|Error/.test(l)).slice(0, 15).join("\n"))
    real.push(name)
  }
}

// A failed file, run alone: the verdict.
const verdict = async (label: string, files: string[], again: (file: string) => string[], cwd?: string) => {
  for (const file of files) {
    const r = await run(again(file), cwd)
    const bucket = r.code === 0 ? flaky : real
    bucket.push(`${label}: ${file}`)
    console.log(`${r.code === 0 ? "flaky (passes alone)" : "REAL  (fails alone)"} ${file}`)
  }
}

// bun suite: junit lists each file with its failure count.
const bunXml = join(OUT, "bun.xml")
const bun = await run(["bun", "run", "test", "--reporter=junit", `--reporter-outfile=${bunXml}`])
const bunFailed = existsSync(bunXml) ? [...readFileSync(bunXml, "utf8").matchAll(/<testsuite name="([^"]+)"[^>]*failures="([1-9]\d*)"/g)].map((m) => m[1]!) : []
console.log(`${bun.code === 0 ? "ok  " : "FAIL"} test (bun)${bunFailed.length ? `: ${bunFailed.length} file(s) failed, running them alone` : ""}`)
if (bun.code !== 0 && !bunFailed.length) real.push("test (bun): no report; see `bun run test`")
await verdict("bun", bunFailed, (f) => ["bun", "test", f])

if (!skipWeb) {
  const json = join(OUT, "web.json")
  const web = await run(["bunx", "vitest", "run", "--reporter=json", `--outputFile=${json}`], join(ROOT, "apps/web"))
  const webFailed = existsSync(json)
    ? (JSON.parse(readFileSync(json, "utf8")).testResults as Array<{ name: string; status: string }>).filter((t) => t.status === "failed").map((t) => t.name.replace(`${ROOT}/apps/web/`, ""))
    : []
  console.log(`${web.code === 0 ? "ok  " : "FAIL"} test (web)${webFailed.length ? `: ${webFailed.length} file(s) failed, running them alone` : ""}`)
  if (web.code !== 0 && !webFailed.length) real.push("test (web): no report; see `bun run test:app`")
  await verdict("web", webFailed, (f) => ["bunx", "vitest", "run", f], join(ROOT, "apps/web"))
}

console.log(`\nflaky: ${flaky.length}${flaky.length ? `\n  ${flaky.join("\n  ")}` : ""}\nreal:  ${real.length}${real.length ? `\n  ${real.join("\n  ")}` : ""}`)
done(real.length ? 1 : 0)
