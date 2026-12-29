// The process table and ports on the three systems, from sample output of each (CI runs on macOS only).
import { expect, test } from "bun:test"
import { BunServices } from "@effect/platform-bun"
import { Effect, Fiber } from "effect"
import { held } from "#server/fixtures/held"
import { keptOpen, Procs, parseCpuTime, parseNetstat, parseProcStat, parsePs, parseSs, parseWin, subtree } from "./procs"

test("cpu time from ps: minutes, hours and days", () => {
  expect(parseCpuTime("0:01.50")).toBe(1500) // macOS
  expect(parseCpuTime("01:02:03")).toBe(3723000) // Linux
  expect(parseCpuTime("2-00:00:01")).toBe(172801000)
})

test("ps (macOS): pid, parent, memory, CPU time and the name without its path", () => {
  const out = "  101     1  20480   0:01.50 /usr/bin/bun\n  202   101   1024   0:00.10 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome\n"
  expect(parsePs(out)).toEqual([
    { pid: 101, ppid: 1, rss: 20480 * 1024, cpuMs: 1500, name: "bun" },
    { pid: 202, ppid: 101, rss: 1024 * 1024, cpuMs: 100, name: "Google Chrome" }
  ])
})

test("/proc/<pid>/stat (Linux): a name with spaces and parentheses", () => {
  const stat = "4242 (node (dev) server) S 4000 4242 4242 0 -1 4194304 1000 0 0 0 150 50 0 0 20 0 11 0 12345 1000000 2560 18446744073709551615"
  expect(parseProcStat(stat)).toEqual({ pid: 4242, name: "node (dev) server", ppid: 4000, cpuMs: 2000, rss: 2560 * 4096 })
})

test("PowerShell Win32_Process lines (Windows)", () => {
  expect(parseWin("10\t4\t5242880\t1234\tbun.exe\r\n11\t10\t1048576\t0\tclaude.exe\r\n\r\n")).toEqual([
    { pid: 10, ppid: 4, rss: 5242880, cpuMs: 1234, name: "bun.exe" },
    { pid: 11, ppid: 10, rss: 1048576, cpuMs: 0, name: "claude.exe" }
  ])
})

test("listening ports: ss (Linux) and netstat (Windows)", () => {
  expect(parseSs('LISTEN 0 511 127.0.0.1:4599 0.0.0.0:* users:(("bun",pid=123,fd=21))\nLISTEN 0 128 [::]:22 [::]:* users:(("sshd",pid=7,fd=3))')).toEqual([
    { pid: 123, port: 4599 },
    { pid: 7, port: 22 }
  ])
  const netstat = "\r\nActive Connections\r\n\r\n  Proto  Local Address          Foreign Address        State           PID\r\n  TCP    127.0.0.1:4599         0.0.0.0:0              LISTENING       1234\r\n  TCP    127.0.0.1:50000        127.0.0.1:4599         ESTABLISHED     99\r\n  TCP    [::1]:5173             [::]:0                 LISTENING       55\r\n"
  expect(parseNetstat(netstat)).toEqual([
    { pid: 1234, port: 4599 },
    { pid: 55, port: 5173 }
  ])
})

test("a process's tree, and this machine's table includes this process", async () => {
  const procs = [
    { pid: 1, ppid: 0, name: "init", cpuMs: 0, rss: 0 },
    { pid: 10, ppid: 1, name: "zorel", cpuMs: 0, rss: 0 },
    { pid: 11, ppid: 10, name: "claude", cpuMs: 0, rss: 0 },
    { pid: 12, ppid: 11, name: "bun test", cpuMs: 0, rss: 0 },
    { pid: 20, ppid: 1, name: "other", cpuMs: 0, rss: 0 }
  ]
  expect(subtree(procs, 10).sort()).toEqual([10, 11, 12])
  expect(subtree(procs, 99)).toEqual([])
  const { table, ports, now } = await Effect.runPromise(
    Effect.gen(function* () {
      const { list, listeners, sample } = yield* Procs
      return { table: yield* list, ports: yield* listeners, now: yield* sample }
    }).pipe(Effect.provide(Procs.layer))
  )
  expect(table.some((p) => p.pid === process.pid)).toBe(true)
  expect(now.cpu.has(process.pid)).toBe(true)
  expect(ports).toBeInstanceOf(Map) // this system's port tool runs and parses (CI: Linux, macOS, Windows)
}, 30_000) // the real system tools: a cold PowerShell on a Windows runner takes over 5 s (it timed out the 0.4.0 tag)

// The program Windows' PowerShell is, with a shell in its place: what it answers, and when it starts and ends.
test.skipIf(process.platform === "win32")("a program kept open answers one ask at a time, outlives who left halfway, starts again when it ended, and ends with its scope", async () => {
  const script = `n=0; while read line; do n=$((n+1)); sleep 0.1; echo "$$ $n"; echo "<<end>>"; done`
  const { value: ask, stop } = await held(Effect.provide(keptOpen("sh", ["-c", script]), BunServices.layer))
  const read = async () => (await Effect.runPromise(ask)).split(" ").map(Number) as [number, number]
  const [pid, first] = await read()
  expect(first).toBe(1)
  expect((await Promise.all([read(), read()])).map(([, n]) => n).sort()).toEqual([2, 3])
  // Someone who leaves in the middle: their answer is read all the same, so the next ask gets its own.
  const leaving = Effect.runFork(ask)
  await Bun.sleep(30)
  await Effect.runPromise(Fiber.interrupt(leaving))
  expect(await read()).toEqual([pid, 5])
  // It died: the next ask starts another.
  process.kill(pid, "SIGKILL")
  await Bun.sleep(100)
  const [second, again] = await read()
  expect(second).not.toBe(pid)
  expect(again).toBe(1)
  await stop()
  expect(() => process.kill(second, 0)).toThrow()
}, 20_000)
