// Test only. Waits until a server started with `Layer.launch` can take requests. The listener answers BEFORE the
// router has its routes (they register lazily, see route-recorder.ts) and before the store has applied its migrations,
// so "something answered" is not enough: Effect's server answers 503 until the app is in place, and an unregistered
// route answers 404 with a plain-text body. The desktop's own wait does the same (engine_process.rs `is_ready`).
type Ready = {
  paths: string[] // "/path" (GET) or "POST /path": each must stop answering 404 and 503 (one per route family the tests use; the HttpApi and the raw routes register independently, in either order)
  headers?: Record<string, string>
  migrated?: () => unknown // throws until the last table the tests read exists
  failed?: () => string // why the server stopped, if it did
  timeoutMs?: number
}

export async function serverReady(base: string, { paths, headers, migrated, failed, timeoutMs = 15_000 }: Ready) {
  const until = Date.now() + timeoutMs
  const check = async () => {
    for (const path of paths) {
      const [method = "GET", url = path] = path.startsWith("/") ? ["GET", path] : path.split(" ")
      const res = await fetch(`${base}${url}`, { method, ...(headers && { headers }) }).catch(() => null)
      if (!res || res.status === 404 || res.status === 503) return false
      await res.body?.cancel()
    }
    try {
      migrated?.()
      return true
    } catch {
      return false
    }
  }
  // Two passes 100 ms apart: a route family that registers late shows up in the second one.
  const twice = async () => {
    if (!(await check())) return false
    await Bun.sleep(100)
    return check()
  }
  while (!(await twice())) {
    const why = failed?.()
    if (why) throw new Error(why)
    if (Date.now() > until) throw new Error(`the test server was not ready in ${timeoutMs} ms (${paths.join(", ")})`)
    await Bun.sleep(20)
  }
  const why = failed?.()
  if (why) throw new Error(why)
}
