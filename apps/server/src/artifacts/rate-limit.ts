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
