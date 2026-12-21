import { PROFILE_PHOTO_MAX_BYTES, PROFILE_PHOTO_SIZE, PROFILE_USAGE_DAYS, type WebProfile } from "@zorel/contracts/routes"
import type { Database } from "bun:sqlite"

const PNG_URL = "data:image/png;base64,"
const PNG_HEADER = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

/** A small, square PNG from the profile picker, or null to remove it. */
export function profilePhoto(value: unknown): string | null | undefined {
  if (value === null) return null
  if (typeof value !== "string" || !value.startsWith(PNG_URL)) return undefined
  const base64 = value.slice(PNG_URL.length)
  if (base64.length > Math.ceil(PROFILE_PHOTO_MAX_BYTES * 4 / 3)) return undefined
  const png = Buffer.from(base64, "base64")
  if (png.length < 45 || png.length > PROFILE_PHOTO_MAX_BYTES || png.toString("base64") !== base64) return undefined
  if (!png.subarray(0, 8).equals(PNG_HEADER) || png.readUInt32BE(8) !== 13 || png.toString("ascii", 12, 16) !== "IHDR") return undefined
  const size = png.readUInt32BE(16)
  if (size < 1 || size > PROFILE_PHOTO_SIZE || size !== png.readUInt32BE(20)) return undefined
  return value
}

const DAY = 86_400_000

/** UTC days, covering only finished turns attributed to this account. */
export function profileUsage(db: Database, personId: string, now = Date.now()): WebProfile["usage"] {
  const end = (Math.floor(now / DAY) + 1) * DAY
  const start = end - PROFILE_USAGE_DAYS * DAY
  const rows = db.query<{ day: number; tokens: number; replies: number; estimatedCost: number | null; unpricedTokens: number }, [string, number, number]>(`
    SELECT (created_at / 86400000) * 86400000 AS day,
           sum(input_tokens + output_tokens) AS tokens,
           count(message_id) AS replies,
           sum(cost) AS estimatedCost,
           sum(CASE WHEN cost IS NULL THEN input_tokens + output_tokens ELSE 0 END) AS unpricedTokens
    FROM turns
    WHERE person_id = ? AND created_at >= ? AND created_at < ? AND state IN ('completed', 'failed', 'interrupted')
    GROUP BY day
    ORDER BY day
  `).all(personId, start, end)

  const byDay = new Map(rows.map((row) => [row.day, row.tokens]))
  const longest = db.query<{ ms: number | null }, [string, number, number]>(`
    SELECT max(ended_at - started_at) AS ms
    FROM turns
    WHERE person_id = ? AND created_at >= ? AND created_at < ? AND state IN ('completed', 'failed', 'interrupted')
      AND started_at IS NOT NULL AND ended_at IS NOT NULL AND ended_at >= started_at
  `).get(personId, start, end)
  const days = Array.from({ length: PROFILE_USAGE_DAYS }, (_, index) => {
    const day = start + index * DAY
    return { day, tokens: byDay.get(day) ?? 0 }
  })
  return {
    ...streaks(days.map((d) => d.tokens > 0)),
    peakTokens: Math.max(0, ...days.map((d) => d.tokens)),
    longestTurnMs: longest?.ms ?? 0,
    activeDays: days.filter((d) => d.tokens > 0).length,
    tokens: rows.reduce((total, row) => total + row.tokens, 0),
    replies: rows.reduce((total, row) => total + row.replies, 0),
    estimatedCost: rows.some((row) => row.estimatedCost !== null) ? rows.reduce((total, row) => total + (row.estimatedCost ?? 0), 0) : null,
    unpricedTokens: rows.reduce((total, row) => total + row.unpricedTokens, 0),
    days
  }
}

/** The longest run of active days, and the run that reaches today (or yesterday: today may not have started yet). */
export function streaks(active: readonly boolean[]): { longestStreak: number; currentStreak: number } {
  let longestStreak = 0
  let run = 0
  for (const on of active) { run = on ? run + 1 : 0; longestStreak = Math.max(longestStreak, run) }
  let end = active.length - 1
  if (!active[end]) end -= 1
  let currentStreak = 0
  while (end >= 0 && active[end]) { currentStreak += 1; end -= 1 }
  return { longestStreak, currentStreak }
}
