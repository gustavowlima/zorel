// The computer's processes, on Windows, macOS and Linux: the table (pid, parent, name, CPU time, memory), the ports
// being listened on, and a process's working folder where the system tells it. Settings › Processes builds Zorel's
// own tree from it (the app, the server and everything they started) and the CPU and memory each part uses now.
//
// Linux reads /proc (no process spawned); macOS runs `ps` and `lsof`; Windows keeps one PowerShell open and asks it
// for Win32_Process on each read (starting PowerShell costs ~0.3 s of CPU, too much to pay every few seconds). `Procs`
// is the server's one reader: the server goes on answering while a program runs, and the PowerShell ends with it.
import { BunServices } from "@effect/platform-bun"
import { Context, Duration, Effect, Layer, Queue, RcRef, Semaphore, Stream } from "effect"
import { ChildProcess, type ChildProcessSpawner } from "effect/process"
import { readdirSync, readFileSync } from "node:fs"
import { cpus } from "node:os"
import { runToEnd } from "./command.ts"
import { staysRunning } from "./scoped-run.ts"

export interface Proc {
  readonly pid: number
  readonly ppid: number
  readonly name: string
  readonly cpuMs: number // CPU time used since it started
  readonly rss: number // resident memory, bytes
}

// "[[DD-]HH:]MM:SS[.cc]" (ps's cputime) to milliseconds.
export function parseCpuTime(s: string): number {
  const [days, rest] = s.includes("-") ? [Number(s.split("-")[0]), s.split("-")[1]!] : [0, s]
  const parts = rest.split(":").map(Number)
  const secs = parts.reduce((acc, p) => acc * 60 + p, 0)
  return Math.round((days * 86400 + secs) * 1000)
}

// `ps -A -o pid=,ppid=,rss=,time=,comm=` (macOS; Linux's ps prints the same columns).
export function parsePs(out: string): Proc[] {
  return out.split("\n").flatMap((line) => {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.+)$/.exec(line)
    if (!m) return []
    const name = m[5]!.trim().split("/").pop()!
    return [{ pid: Number(m[1]), ppid: Number(m[2]), rss: Number(m[3]) * 1024, cpuMs: parseCpuTime(m[4]!), name }]
  })
}

// One /proc/<pid>/stat line: "pid (comm) state ppid … utime stime … rss …" (fields 14, 15 and 24).
export function parseProcStat(stat: string, tickMs = 10, page = 4096): Proc | undefined {
  const open = stat.indexOf("(")
  const close = stat.lastIndexOf(")")
  if (open < 0 || close < 0) return undefined
  const f = stat.slice(close + 2).split(" ")
  return { pid: Number(stat.slice(0, open)), name: stat.slice(open + 1, close), ppid: Number(f[1]), cpuMs: (Number(f[11]) + Number(f[12])) * tickMs, rss: Number(f[21]) * page }
}

// Our PowerShell lines: "pid<TAB>ppid<TAB>workingSet<TAB>cpuMs<TAB>name".
export function parseWin(out: string): Proc[] {
  return out.split(/\r?\n/).flatMap((line) => {
    const [pid, ppid, rss, cpu, ...name] = line.split("\t")
    if (!pid || !/^\d+$/.test(pid)) return []
    return [{ pid: Number(pid), ppid: Number(ppid), rss: Number(rss), cpuMs: Number(cpu), name: name.join("\t").trim() }]
  })
}

// What a program printed, or nothing when it didn't run or hung. Said once per program: it is asked every few seconds.
const silent = new Set<string>()
const printed = (program: string, args: string[]): Effect.Effect<string, never, ChildProcessSpawner.ChildProcessSpawner> =>
  runToEnd(ChildProcess.make(program, args, { stdin: "ignore", forceKillAfter: "1 second" })).pipe(
    Effect.timeout("15 seconds"),
    Effect.map((r) => r.out),
    Effect.catch((e) => {
      if (silent.has(program)) return Effect.succeed("")
      silent.add(program)
      return Effect.as(Effect.logWarning(`processes: ${program} gave no answer`, e.message), "")
    })
  )

function linuxProcs(): Proc[] {
  // ponytail: 100 Hz clock and 4 KiB pages, the usual Linux values; read sysconf if a box reports odd numbers.
  return readdirSync("/proc").flatMap((d) => {
    if (!/^\d+$/.test(d)) return []
    try {
      const p = parseProcStat(readFileSync(`/proc/${d}/stat`, "utf8"))
      return p ? [p] : []
    } catch {
      return [] // ended while reading
    }
  })
}

const END = "<<end>>"
const WIN_SCRIPT = `$ErrorActionPreference='SilentlyContinue'
while ($null -ne [Console]::In.ReadLine()) {
  Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)\`t$($_.ParentProcessId)\`t$($_.WorkingSetSize)\`t$([math]::Floor(($_.KernelModeTime + $_.UserModeTime) / 10000))\`t$($_.Name)" }
  '${END}'
}`

/** A program kept open in the enclosing scope. Each ask writes it a line and gives what it answered before its END line;
 * one at a time. It starts on the first ask, and again when it ended or stopped answering. */
export const keptOpen = Effect.fnUntraced(function* (program: string, args: string[]) {
  const started = Effect.gen(function* () {
    const asks = yield* Queue.unbounded<string>()
    const child = yield* ChildProcess.make(program, args, { stdin: Stream.encodeText(Stream.fromQueue(asks)), stderr: "ignore", forceKillAfter: "1 second" })
    const more = yield* Stream.toPull(Stream.splitLines(Stream.decodeText(child.stdout)))
    let lines: ReadonlyArray<string> = []
    return Effect.gen(function* () {
      yield* Queue.offer(asks, "\n")
      while (!lines.includes(END)) lines = [...lines, ...(yield* more)]
      const end = lines.indexOf(END)
      const answer = lines.slice(0, end).join("\n")
      lines = lines.slice(end + 1)
      return answer
    })
  })
  const running = yield* RcRef.make({ acquire: started, idleTimeToLive: Duration.infinity })
  const one = yield* Semaphore.make(1)
  const stays = yield* staysRunning // an ask left halfway would leave its answer to the next one
  const ask = Effect.flatten(RcRef.get(running)).pipe(
    Effect.scoped,
    Effect.timeout("1 minute"),
    Effect.tapError(() => RcRef.invalidate(running)),
    Effect.retry({ times: 1 }),
    Effect.catch((e) => Effect.as(Effect.logWarning(`processes: ${program} gave no answer`, String(e)), ""))
  )
  return stays(one.withPermits(1)(ask))
})

// ---------- listening ports ----------

// lsof -F output (one field per line: p<pid>, c<command>, n<name>) to pid → fields.
export function parseLsof(out: string): Map<number, { command: string; names: string[] }> {
  const procs = new Map<number, { command: string; names: string[] }>()
  let cur: { command: string; names: string[] } | undefined
  for (const line of out.split("\n")) {
    const v = line.slice(1)
    if (line[0] === "p") {
      cur = { command: "", names: [] }
      procs.set(Number(v), cur)
    } else if (line[0] === "c" && cur) cur.command = v
    else if (line[0] === "n" && cur) cur.names.push(v)
  }
  return procs
}
const portOf = (addr: string) => Number(addr.slice(addr.lastIndexOf(":") + 1))

// `ss -ltnpH` (Linux): "LISTEN 0 511 127.0.0.1:4599 0.0.0.0:* users:(("bun",pid=123,fd=21))".
export function parseSs(out: string): Array<{ pid: number; port: number }> {
  return out.split("\n").flatMap((line) => {
    const cols = line.trim().split(/\s+/)
    const port = cols[3] ? portOf(cols[3]) : NaN
    return Number.isFinite(port) && port > 0 ? [...line.matchAll(/pid=(\d+)/g)].map((m) => ({ pid: Number(m[1]), port })) : []
  })
}

// `netstat -ano -p TCP` (Windows): "  TCP    127.0.0.1:4599    0.0.0.0:0    LISTENING    1234".
export function parseNetstat(out: string): Array<{ pid: number; port: number }> {
  return out.split(/\r?\n/).flatMap((line) => {
    const cols = line.trim().split(/\s+/)
    return cols[0]?.startsWith("TCP") && cols[3] === "LISTENING" && cols[4] ? [{ pid: Number(cols[4]), port: portOf(cols[1]!) }] : []
  })
}

type Pairs = ReadonlyArray<{ readonly pid: number; readonly port: number }>
const lsofPorts = Effect.map(printed("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn"]), (out): Pairs => [...parseLsof(out)].flatMap(([pid, p]) => p.names.map((n) => ({ pid, port: portOf(n) }))))
const PORTS: { readonly [K in NodeJS.Platform]?: typeof lsofPorts } = {
  win32: Effect.map(Effect.all([printed("netstat", ["-ano", "-p", "TCP"]), printed("netstat", ["-ano", "-p", "TCPv6"])]), (outs) => outs.flatMap(parseNetstat)),
  linux: Effect.map(printed("ss", ["-ltnpH"]), parseSs)
}

// pid → the ports it listens on (TCP), but this server's own.
function portsByPid(pairs: Pairs): Map<number, number[]> {
  const out = new Map<number, number[]>()
  for (const { pid, port } of pairs) if (pid && port > 0 && pid !== process.pid) out.set(pid, [...new Set([...(out.get(pid) ?? []), port])].sort((a, b) => a - b))
  return out
}

// ---------- trees and CPU now ----------

// pid → its descendants (itself included).
export function subtree(procs: ReadonlyArray<Proc>, root: number): number[] {
  const kids = new Map<number, number[]>()
  for (const p of procs) if (p.pid !== p.ppid) kids.set(p.ppid, [...(kids.get(p.ppid) ?? []), p.pid])
  const out: number[] = []
  const stack = [root]
  while (stack.length) {
    const pid = stack.pop()!
    if (out.includes(pid)) continue
    out.push(pid)
    stack.push(...(kids.get(pid) ?? []))
  }
  return procs.some((p) => p.pid === root) ? out : []
}

const makeProcs = Effect.gen(function* () {
  const platform = yield* Effect.context<ChildProcessSpawner.ChildProcessSpawner>()
  const powershell = yield* keptOpen("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(WIN_SCRIPT, "utf16le").toString("base64")])
  const ps = Effect.map(printed("ps", ["-A", "-o", "pid=,ppid=,rss=,time=,comm="]), parsePs)
  const TABLES: { readonly [K in NodeJS.Platform]?: typeof ps } = { linux: Effect.sync(linuxProcs), win32: Effect.map(powershell, parseWin) }
  const list = Effect.provide(TABLES[process.platform] ?? ps, platform)
  let last: { readonly at: number; readonly cpu: ReadonlyMap<number, number> } | undefined
  const read = Effect.map(list, (procs) => ({ at: Date.now(), procs, cpu: new Map(procs.map((p) => [p.pid, p.cpuMs])) }))
  return {
    /** The process table now; empty when it couldn't be read. */
    list,
    /** pid → the ports it listens on (TCP). */
    listeners: Effect.map(Effect.provide(PORTS[process.platform] ?? lsofPorts, platform), portsByPid),
    /** CPU % (100 = one core, as Activity Monitor and Task Manager's per-process view) from two reads of the table. */
    sample: Effect.gen(function* () {
      // No recent read to compare with: take one now, a moment apart.
      const before = last && Date.now() - last.at <= 30_000 ? last : yield* Effect.tap(read, Effect.sleep("400 millis"))
      const now = yield* read
      last = now
      const elapsed = Math.max(1, now.at - before.at)
      const cpu = new Map(now.procs.map((p) => [p.pid, Math.max(0, ((p.cpuMs - (before.cpu.get(p.pid) ?? p.cpuMs)) / elapsed) * 100)]))
      return { procs: now.procs, cpu, cores: cpus().length }
    })
  }
})

export class Procs extends Context.Service<Procs, Effect.Success<typeof makeProcs>>()("Procs") {
  static readonly layer = Layer.effect(Procs, makeProcs).pipe(Layer.provide(BunServices.layer))
}
