// A fixed-window counter per key, for the public link route (per link and per address). In memory: a restart resets it.
// ponytail: one process, windows that never shrink below one minute; a shared store only if there are several servers.
export const rateLimiter = (limit: number, windowMs = 60_000) => {
  const hits = new Map<string, { at: number; n: number }>()
  return (key: string, now = Date.now()): boolean => {
    if (hits.size > 10_000) for (const [k, v] of hits) if (now - v.at >= windowMs) hits.delete(k)
    const h = hits.get(key)
    if (!h || now - h.at >= windowMs) return (hits.set(key, { at: now, n: 1 }), true)
    h.n++
    return h.n <= limit
  }
}

// Failed attempts per key (a link's wrong passwords): `blocked` asks without counting, `failed` counts one. Checked before
// the password is, so past the limit even the right one waits for the window to pass.
export const failureCounter = (limit: number, windowMs = 60_000) => {
  const hits = new Map<string, { at: number; n: number }>()
  const live = (key: string, now: number) => {
    const h = hits.get(key)
    return h && now - h.at < windowMs ? h : undefined
  }
  return {
    blocked: (key: string, now = Date.now()) => (live(key, now)?.n ?? 0) >= limit,
    failed: (key: string, now = Date.now()) => {
      if (hits.size > 10_000) for (const [k, v] of hits) if (now - v.at >= windowMs) hits.delete(k)
      const h = live(key, now)
      if (h) h.n++
      else hits.set(key, { at: now, n: 1 })
    }
  }
}
