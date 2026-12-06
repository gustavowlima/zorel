// Dates are serial numbers (1899-12-30 = 0). ponytail: the 1900 leap-year quirk of old spreadsheets is not reproduced
// (serials before 61 differ by one day); add if imports of very old dates matter.
import { fail, need, num, optNum, str, type Fn } from "./helpers.ts"

const DAY = 86_400_000
const EPOCH = 25_569 // serial of 1970-01-01
export const toSerial = (ms: number) => ms / DAY + EPOCH
const dateOf = (serial: number) => new Date((Math.floor(serial) - EPOCH) * DAY)
const serialOf = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / DAY + EPOCH
const parts = (serial: number) => {
  const d = dateOf(serial)
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }
}
const MONTHS_IN = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

/** Replace yyyy/yy/mm/dd/m/d in a pattern. */
export function formatSerial(serial: number, pattern: string): string {
  const { y, m, d } = parts(serial)
  const pad = (n: number, w: number) => String(n).padStart(w, "0")
  return pattern.replace(/yyyy|yy|mm|dd|m|d/gi, (t) => ({ yyyy: pad(y, 4), yy: pad(y % 100, 2), mm: pad(m, 2), dd: pad(d, 2), m: String(m), d: String(d) })[t.toLowerCase() as "yyyy"]!)
}

const addMonths = (serial: number, n: number) => {
  const { y, m, d } = parts(serial)
  const total = y * 12 + (m - 1) + n
  const [ny, nm] = [Math.floor(total / 12), (total % 12) + 1]
  return serialOf(ny, nm, Math.min(d, MONTHS_IN(ny, nm)))
}

export const DATES: Record<string, Fn> = {
  TODAY: (a, ctx) => (need(a, 0), Math.floor(toSerial(ctx.now))),
  NOW: (a, ctx) => (need(a, 0), toSerial(ctx.now)),
  DATE: (a) => {
    need(a, 3)
    const [y, m, d] = [Math.trunc(num(a[0])), Math.trunc(num(a[1])), Math.trunc(num(a[2]))]
    return y < 0 || y > 9999 ? fail("#NUM!") : serialOf(y, m, d)
  },
  YEAR: (a) => (need(a, 1), parts(num(a[0])).y),
  MONTH: (a) => (need(a, 1), parts(num(a[0])).m),
  DAY: (a) => (need(a, 1), parts(num(a[0])).d),
  WEEKDAY: (a) => {
    need(a, 1, 2)
    const dow = dateOf(num(a[0])).getUTCDay() // 0 = Sunday
    const type = optNum(a[1], 1)
    return type === 1 ? dow + 1 : type === 2 ? ((dow + 6) % 7) + 1 : type === 3 ? (dow + 6) % 7 : fail("#NUM!")
  },
  EDATE: (a) => (need(a, 2), addMonths(num(a[0]), Math.trunc(num(a[1])))),
  EOMONTH: (a) => {
    need(a, 2)
    const { y, m } = parts(addMonths(num(a[0]), Math.trunc(num(a[1]))))
    return serialOf(y, m, MONTHS_IN(y, m))
  },
  DAYS: (a) => (need(a, 2), Math.floor(num(a[0])) - Math.floor(num(a[1]))),
  DATEDIF: (a) => {
    need(a, 3)
    const [s, e] = [Math.floor(num(a[0])), Math.floor(num(a[1]))]
    if (e < s) return fail("#NUM!")
    const [p, q] = [parts(s), parts(e)]
    const months = (q.y - p.y) * 12 + q.m - p.m - (q.d < p.d ? 1 : 0)
    const unit = str(a[2]).toUpperCase()
    const table: Record<string, () => number> = {
      D: () => e - s,
      M: () => months,
      Y: () => Math.floor(months / 12),
      YM: () => months % 12,
      MD: () => (q.d >= p.d ? q.d - p.d : q.d + MONTHS_IN(q.m === 1 ? q.y - 1 : q.y, q.m === 1 ? 12 : q.m - 1) - p.d),
      YD: () => {
        let anchor = serialOf(q.y, p.m, Math.min(p.d, MONTHS_IN(q.y, p.m)))
        if (anchor > e) anchor = serialOf(q.y - 1, p.m, Math.min(p.d, MONTHS_IN(q.y - 1, p.m)))
        return e - anchor
      }
    }
    return table[unit] ? table[unit]!() : fail("#NUM!")
  }
}
