// Child processes: run one to the end and keep its output, or read a stream line by line. No imports: the setup
// bundle uses it too.

export type Captured = { code: number; out: string; err: string; signal: string | number | null }

// Runs a command to the end. timeoutMs kills it with SIGKILL: a child holding a pipe open past a polite SIGTERM would
// hang the reads. No stdin: an empty one.
export async function capture(cmd: string[], o: { cwd?: string; env?: Record<string, string | undefined>; stdin?: string; timeoutMs?: number } = {}): Promise<Captured> {
  const p = Bun.spawn(cmd, {
    ...(o.cwd ? { cwd: o.cwd } : {}),
    ...(o.env ? { env: o.env } : {}),
    ...(o.timeoutMs ? { timeout: o.timeoutMs, killSignal: "SIGKILL" as const } : {}),
    stdin: o.stdin === undefined ? "ignore" : new Blob([o.stdin]),
    stdout: "pipe",
    stderr: "pipe",
    windowsHide: true
  })
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
  return { code, out, err, signal: p.signalCode }
}

// A byte stream's lines (without "\n"), the last one even without its newline. Throws past `max` characters in one line.
export async function* lines(stream: ReadableStream<Uint8Array<ArrayBuffer>>, max = Number.POSITIVE_INFINITY): AsyncGenerator<string> {
  let buf = ""
  for await (const chunk of stream.pipeThrough(new TextDecoderStream())) {
    buf += chunk
    for (let nl = buf.indexOf("\n"); nl >= 0; nl = buf.indexOf("\n")) {
      yield buf.slice(0, nl)
      buf = buf.slice(nl + 1)
    }
    if (buf.length > max) throw new Error(`a line longer than ${max} characters`)
  }
  if (buf) yield buf
}
