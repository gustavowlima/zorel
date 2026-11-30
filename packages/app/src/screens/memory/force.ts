// The map's layout (spec 036; the port of the force simulation in the GPUI map): points push apart, links pull to a rest
// length, everything drifts to the middle. Points start on a spiral, so the same map lands the same way, and the
// simulation rests after a while (`WARM` frames of two steps each).
export interface Body {
  x: number
  y: number
  vx: number
  vy: number
}

/** Frames the simulation keeps moving after a change before it rests. */
export const WARM = 180
export const REST_LENGTH = 95

/** Where the i-th point starts: a golden-angle spiral. */
export function seedBody(i: number): Body {
  const angle = i * 2.39996
  const radius = 40 + 26 * Math.sqrt(i)
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, vx: 0, vy: 0 }
}

/** The bodies of a new read: a point that was there keeps its place, a new one starts on the spiral. */
export function carryBodies(ids: readonly string[], previous: ReadonlyMap<string, Body>): Body[] {
  return ids.map((id, i) => previous.get(id) ?? seedBody(i))
}

/** One step of the forces. `links` are index pairs; `shown[i]` false leaves a point out; `pulled` is the point a hand holds. */
export function step(bodies: Body[], links: ReadonlyArray<readonly [number, number]>, shown: readonly boolean[], pulled: number | null = null) {
  const n = bodies.length
  for (let i = 0; i < n; i++) {
    if (!shown[i]) continue
    for (let j = 0; j < n; j++) {
      if (i === j || !shown[j]) continue
      const dx = bodies[i]!.x - bodies[j]!.x
      const dy = bodies[i]!.y - bodies[j]!.y
      const d2 = dx * dx + dy * dy + 0.01
      const f = 1800 / d2 / Math.sqrt(d2)
      bodies[i]!.vx += dx * f
      bodies[i]!.vy += dy * f
    }
  }
  for (const [a, b] of links) {
    if (!shown[a] || !shown[b]) continue
    const dx = bodies[b]!.x - bodies[a]!.x
    const dy = bodies[b]!.y - bodies[a]!.y
    const d = Math.max(Math.hypot(dx, dy), 1)
    const f = (d - REST_LENGTH) * 0.02
    bodies[a]!.vx += (dx / d) * f
    bodies[a]!.vy += (dy / d) * f
    bodies[b]!.vx -= (dx / d) * f
    bodies[b]!.vy -= (dy / d) * f
  }
  bodies.forEach((body, i) => {
    body.vx -= body.x * 0.004
    body.vy -= body.y * 0.004
    if (i !== pulled) {
      body.x += body.vx
      body.y += body.vy
    }
    body.vx *= 0.82
    body.vy *= 0.82
  })
}
