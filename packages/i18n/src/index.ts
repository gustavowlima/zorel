// Interface text (ARCHITECTURE §10.1, D13): every visible string comes from a typed catalog. English is
// the source; another language enters only complete (`satisfies Messages` breaks the typecheck on a
// missing or extra key). Plurals, numbers, dates and durations go through Intl, no library.
import { en } from "./en"
import { ptBR } from "./pt-BR"

type Plural = { readonly one: string; readonly other: string }
type Leaf = string | Plural
type Tree = { readonly [key: string]: Leaf | Tree }
export type Messages = typeof en

// "chat.send", "inbox.empty"… only keys that exist compile.
type Paths<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends Leaf ? `${P}${K}` : Paths<T[K], `${P}${K}.`>
}[keyof T & string]
export type MessageKey = Paths<Messages>
type Params = Readonly<Record<string, string | number>>

// The single place that decides the language: the person's choice on this computer (Settings › General), else the
// system's (a Portuguese system gets pt-BR), else English. Read once per page load: changing it reloads the app.
const LANGUAGES = ["en", "pt-BR"] as const
export type Language = (typeof LANGUAGES)[number]
export type LanguagePref = "system" | Language
const CATALOGS: Record<Language, Tree> = { en, "pt-BR": ptBR }
const PREF_KEY = "zorel.language"
export function languagePref(): LanguagePref {
  try {
    const v = globalThis.localStorage?.getItem(PREF_KEY)
    return v === "en" || v === "pt-BR" ? v : "system"
  } catch {
    return "system" // storage blocked: follow the system
  }
}
export function setLanguagePref(pref: LanguagePref) {
  try {
    if (pref === "system") globalThis.localStorage?.removeItem(PREF_KEY)
    else globalThis.localStorage?.setItem(PREF_KEY, pref)
  } catch {}
}
const systemLanguage = (): Language => (globalThis.navigator?.language?.toLowerCase().startsWith("pt") ? "pt-BR" : "en")
let current: Language | undefined
export const locale = (): Language => {
  current ??= languagePref() === "system" ? systemLanguage() : (languagePref() as Language)
  return current
}
// Outside a browser (the server's setup wizard): the language it settled on, before the first t().
export const setLocale = (language: Language) => {
  current = language
}

const lookup = (key: string): Leaf | undefined => {
  let node: Leaf | Tree | undefined = CATALOGS[locale()]
  for (const part of key.split(".")) {
    // A plural leaf has both "one" and "other" as text; any other object is a branch, even with an "other" key.
    const plural: boolean = typeof node === "object" && typeof (node as Tree).one === "string" && typeof (node as Tree).other === "string"
    const branch: boolean = typeof node === "object" && !plural
    node = branch ? (node as Tree)[part] : undefined
  }
  return node as Leaf | undefined
}

let plurals: Intl.PluralRules | undefined
// Zero takes the plural in Brazilian Portuguese as in English ("0 agentes"): CLDR files 0 with 1 for pt, but the UI's
// convention is the plural. Hermes (the phone's JS engine) may ship without Intl.PluralRules: then the rule is written here.
const pluralOf = (count: number): string => {
  if (count === 0) return "other"
  if (typeof Intl.PluralRules !== "function") return (locale() === "pt-BR" ? count < 2 : count === 1) ? "one" : "other"
  plurals ??= new Intl.PluralRules(locale())
  return plurals.select(count)
}

// t("inbox.count", { count: 3 }) → "3 items". {name} placeholders are replaced; no HTML in the catalog.
export function t(key: MessageKey, params?: Params): string {
  const leaf = lookup(key)
  if (leaf === undefined) return key // unreachable while the types hold; visible if the catalog drifts
  const text = typeof leaf === "string" ? leaf : pluralOf(Number(params?.count ?? 0)) === "one" ? leaf.one : leaf.other
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (match, name: string) => {
    const v = params[name]
    return v === undefined ? match : typeof v === "number" ? formatNumber(v) : v
  })
}

/** A zone as people call it ("Horário de Brasília"); its id where the engine has no name for it (the phone's). */
export function zoneName(zone: string): string {
  try {
    const parts = new Intl.DateTimeFormat(locale(), { timeZone: zone, timeZoneName: "longGeneric" }).formatToParts(0)
    return parts.find((p) => p.type === "timeZoneName")?.value.replace(/ (Padrão|Standard)\b/, "") ?? zone
  } catch {
    return zone
  }
}

/** A server phrase's values as the person reads them: `zone` by its name, `date` ("2026-12-26") as a date. */
export const phraseParams = (params: Readonly<Record<string, string>> = {}): Params => ({
  ...params,
  ...(params.zone && { zone: zoneName(params.zone) }),
  ...(params.date && { date: new Intl.DateTimeFormat(locale(), { day: "numeric", month: "long", timeZone: "UTC" }).format(Date.parse(params.date)) })
})

// ---------- numbers, dates, durations ----------

const cache = new Map<string, Intl.NumberFormat>()
const numberFormat = (key: string, options: Intl.NumberFormatOptions) => {
  const hit = cache.get(key)
  if (hit) return hit
  const f = new Intl.NumberFormat(locale(), options)
  cache.set(key, f)
  return f
}

export const formatNumber = (n: number) => numberFormat("n", {}).format(n)
// 1.2K, 42K, 3.4M: token counts.
export const formatCompact = (n: number) => numberFormat("c", { notation: "compact", maximumFractionDigits: 1 }).format(n)
// $1.24 (US$ 1,24 in pt-BR); under a cent, two significant digits: $0.0042.
const USD = { style: "currency", currency: "USD" } as const
export const formatCost = (usd: number) =>
  usd > 0 && usd < 0.01 ? numberFormat("$s", { ...USD, maximumSignificantDigits: 2 }).format(usd) : numberFormat("$", { ...USD, maximumFractionDigits: 2 }).format(usd)
export const formatPercent = (ratio: number) => numberFormat("p", { style: "percent", maximumFractionDigits: 0 }).format(ratio)

// 512 B · 94 KB · 6.3 GB (decimal units, like the system's disk usage).
const BYTE_UNITS = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"] as const
export function formatBytes(bytes: number): string {
  const i = Math.min(BYTE_UNITS.length - 1, Math.max(0, Math.floor(Math.log10(Math.max(1, bytes)) / 3)))
  if (i === 0) return `${formatNumber(Math.round(bytes))} B` // Intl spells it "byte"
  const u = BYTE_UNITS[i]!
  return numberFormat(`b:${u}`, { style: "unit", unit: u, unitDisplay: "short", maximumFractionDigits: i < 2 ? 0 : 1 }).format(bytes / 1000 ** i)
}

const unit = (u: "second" | "minute" | "hour" | "day" | "week", n: number) => numberFormat(`u:${u}`, { style: "unit", unit: u, unitDisplay: "narrow" }).format(n)

// 14s · 2m 10s · 1h 40m
export function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000)
  if (s < 60) return unit("second", s)
  const m = Math.floor(s / 60)
  if (m < 60) return s % 60 ? `${unit("minute", m)} ${unit("second", s % 60)}` : unit("minute", m)
  const h = Math.floor(m / 60)
  return m % 60 ? `${unit("hour", h)} ${unit("minute", m % 60)}` : unit("hour", h)
}

// A step's time in a trace (spec 035): tenths under ten seconds ("0.4s", "1.5s"), then as formatDuration.
export const formatStepDuration = (ms: number): string => (ms < 9_950 ? unit("second", Math.round(ms / 100) / 10) : formatDuration(ms))

// Short age for lists: 5m, 2h, 3d, 2w; under a minute → "now" from the catalog.
const SANE_SINCE = Date.UTC(2000, 0, 1)

export function formatAge(at: number, now = Date.now()): string {
  // Before 2000 is not a real timestamp here (0, 1, or seconds from old data): no age, never "Dec 31, 1969".
  if (!(at >= SANE_SINCE)) return ""
  const s = Math.max(0, (now - at) / 1000)
  if (s < 60) return t("time.now")
  if (s < 3600) return unit("minute", Math.floor(s / 60))
  if (s < 86400) return unit("hour", Math.floor(s / 3600))
  if (s < 86400 * 14) return unit("day", Math.floor(s / 86400))
  if (s < 86400 * 56) return unit("week", Math.floor(s / (86400 * 7)))
  // Older than 8 weeks: the date itself reads better (Mar 4, or Mar 4, 2025 in another year).
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear()
  return new Intl.DateTimeFormat(locale(), sameYear ? { month: "short", day: "numeric" } : { dateStyle: "medium" }).format(at)
}

// 14:30 today; Mar 4, 14:30 on another day.
export function formatTime(at: number, now = Date.now()): string {
  const sameDay = new Date(at).toDateString() === new Date(now).toDateString()
  return new Intl.DateTimeFormat(locale(), sameDay ? { hour: "2-digit", minute: "2-digit" } : { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(at)
}

/** The day over what happened in it: "today", "yesterday", then the date. */
export function formatDay(at: number, now = Date.now()): string {
  const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0)
  const ago = Math.round((midnight(now) - midnight(at)) / 86_400_000) // rounded: a day can have 23 or 25 hours
  return ago === 0 || ago === 1 ? new Intl.RelativeTimeFormat(locale(), { numeric: "auto" }).format(-ago, "day") : formatDate(at)
}

let dateFormat: Intl.DateTimeFormat | undefined
export const formatDate = (at: number) => {
  dateFormat ??= new Intl.DateTimeFormat(locale(), { dateStyle: "medium" })
  return dateFormat.format(at)
}
