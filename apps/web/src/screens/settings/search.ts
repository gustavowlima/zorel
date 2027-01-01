// Settings' search (GPUI screens/settings/search.rs and zorel-model search.rs): the field at the top of the nav finds a
// setting by its title or its description, in the language shown. The index is `SPOTS`: each setting by the catalog
// keys its row draws with, plus every section's name and every provider (a provider opens its page). Case and accents
// are folded ("sao" finds "São"), a title ranks above a description and a word's start above its middle.
import { t, type MessageKey } from "@zorel/i18n"
import { platform } from "../../platform"
import type { Feature } from "../../platform/types"
import { PROVIDER_IDS } from "./provider-data"
import { m as reset } from "./reset-messages"
import { m as programs } from "./sections-b/programs-messages"

export interface Range {
  start: number
  end: number
}

const isMark = (c: string) => /\p{M}/u.test(c)

/** Lowercase with the accents taken off, and for each UTF-16 unit of the result the index in `text` it came from. */
function folded(text: string): { text: string; from: number[] } {
  let out = ""
  const from: number[] = []
  let at = 0
  for (const ch of text) {
    for (const base of ch.normalize("NFD")) {
      if (isMark(base)) continue
      const lower = base.toLowerCase()
      out += lower
      for (let i = 0; i < lower.length; i++) from.push(at)
    }
    at += ch.length
  }
  return { text: out, from }
}

/** "São Paulo" -> "sao paulo". */
export const fold = (text: string): string => folded(text).text

const isLetterOrDigit = (c: string) => /[\p{L}\p{N}]/u.test(c)

/** Where the folded query sits in `text` (a range of `text`), and whether it starts a word there: a match at a word's start wins over an earlier one inside a word. */
function locate(text: string, q: string): { range: Range; wordStart: boolean } | null {
  const f = folded(text)
  let inside: { range: Range; wordStart: boolean } | null = null
  for (let start = f.text.indexOf(q); start !== -1; start = f.text.indexOf(q, start + 1)) {
    const end = start + q.length
    const last = f.from[end - 1]!
    const lastLength = String.fromCodePoint(text.codePointAt(last) ?? 0).length
    const range = { start: f.from[start]!, end: last + lastLength }
    const before = [...f.text.slice(0, start)].at(-1)
    if (before === undefined || !isLetterOrDigit(before)) return { range, wordStart: true }
    inside ??= { range, wordStart: false }
  }
  return inside
}

interface Ranked {
  inTitle: Range | null
  inHint: Range | null
  rank: number
}

/** `title` and `hint` against `query`: null when neither holds it, or nothing is typed. */
export function rank(title: string, hint: string, query: string): Ranked | null {
  const q = fold(query.trim())
  if (q === "") return null
  const inTitle = locate(title, q)
  const inHint = locate(hint, q)
  const score = inTitle?.wordStart ? 4 : inTitle ? 3 : inHint?.wordStart ? 2 : inHint ? 1 : 0
  return score === 0 ? null : { inTitle: inTitle?.range ?? null, inHint: inHint?.range ?? null, rank: score }
}

/** One line of `text` that shows `range`: past `lead` characters the line starts at a word a little before it, after "...". */
export function snippet(text: string, range: Range, lead: number): { text: string; range: Range } {
  if (range.start <= lead) return { text, range }
  const back = Math.max(0, range.start - Math.floor(lead / 2))
  const gap = text.slice(back, range.start).search(/\s/)
  const from = gap === -1 ? range.start : back + gap + 1
  return { text: `…${text.slice(from)}`, range: { start: range.start - from + 1, end: range.end - from + 1 } }
}

/** The next highlight among `count` rows when the arrows move it, wrapping; the first (or last) when none is lit. */
export function step(at: number | null, count: number, down: boolean): number | null {
  if (count === 0) return null
  const last = count - 1
  if (at === null) return down ? 0 : last
  return down ? (at + 1) % count : (at + last) % count
}

export type SectionId = "general" | "profile" | "notifications" | "team" | "devices" | "phone" | "providers" | "connectors" | "mcp" | "vault" | "suggestions" | "skills" | "processes" | "storage" | "meetings" | "audit" | "appearance"
/** The nav's groups, in order (the first has no title). */
export const SECTION_GROUPS: ReadonlyArray<{ id: "you" | "team" | "connections" | "server"; sections: readonly SectionId[] }> = [
  { id: "you", sections: ["general", "profile", "notifications", "devices", "phone"] },
  { id: "team", sections: ["team", "skills", "suggestions", "meetings"] },
  { id: "connections", sections: ["providers", "connectors", "mcp", "vault"] },
  { id: "server", sections: ["processes", "storage", "audit"] }
]
export const SECTION_ORDER: readonly SectionId[] = SECTION_GROUPS.flatMap((g) => g.sections)

/** A catalog key, or a screen's own text (its `messages.ts`), read when searching: the language may change. */
type Words = MessageKey | (() => string)
const say = (words: Words) => (typeof words === "function" ? words() : t(words))

interface Spot {
  section: SectionId
  title: Words
  hint?: Words
  /** Only on this computer's own Zorel: a team server doesn't have it. */
  local?: true
  /** Only where the shell has it (not in a browser). */
  needs?: Feature
  /** The title drawn on the page that a search scrolls to (its own, or its group's when the row shows only in some states). */
  anchor?: Words
}

const SPOTS: readonly Spot[] = [
  { section: "general", title: "agentsLimit.title" },
  { section: "general", title: "agentsLimit.atOnce", hint: "settings.general.agents.atOnceHint" },
  { section: "general", title: "agentsLimit.perChat", hint: "agentsLimit.perChatHint" },
  { section: "general", title: "agentsLimit.perHour", hint: "agentsLimit.perHourHint" },
  { section: "general", title: "agentsLimit.sessionContext", hint: "agentsLimit.sessionContextHint" },
  { section: "general", title: "failover.title", hint: "failover.globalIntro" },
  { section: "general", title: "settings.modelsTitle", hint: "settings.memoryHint" },
  { section: "general", title: "settings.memoryModel", hint: "settings.memoryModelAuto", anchor: "settings.modelsTitle" },
  { section: "general", title: "settings.general.language.group" },
  { section: "general", title: "settings.general.language.title", hint: "settings.general.language.hint" },
  { section: "profile", title: "settings.profile.changePhoto" },
  { section: "profile", title: "settings.profile.usage" },
  { section: "profile", title: "auth.change.title", hint: "settings.profile.passwordHint", anchor: "settings.profile.password" },
  { section: "notifications", title: "notify.group" },
  { section: "notifications", title: "settings.general.notify.attention", hint: "settings.general.notify.attentionHint" },
  { section: "notifications", title: "settings.general.notify.sound", hint: "settings.general.notify.soundHint" },
  { section: "general", title: "day.title", hint: "day.hint" },
  { section: "general", title: "day.zone" },
  { section: "general", title: "day.start" },
  { section: "general", title: "day.quiet", hint: "day.quietHint" },
  { section: "general", title: "settings.general.startup.group", needs: "openAtLogin" },
  { section: "general", title: "settings.general.startup.login", hint: "appearance.openAtLoginHint", needs: "openAtLogin" },
  { section: "general", title: "settings.general.startup.awake", hint: "settings.general.startup.awakeHint", needs: "keepAwake" },
  { section: "general", title: "settings.general.updates.group" },
  { section: "general", title: "settings.general.updates.check", hint: "appearance.versionHint", anchor: "settings.general.updates.group", needs: "updates" },
  { section: "team", title: "people.members" },
  { section: "team", title: "people.invite", hint: "people.inviteCreateHint", anchor: "people.members" },
  { section: "team", title: "people.pendingInvitations", anchor: "people.members" },
  { section: "devices", title: "people.devices" },
  { section: "devices", title: "people.another", hint: "people.anotherHint", anchor: "people.devices" },
  { section: "phone", title: "phone.devices", hint: "phone.intro" },
  { section: "connectors", title: () => "WhatsApp" },
  { section: "connectors", title: "channels.telegram", hint: "channels.telegramIntro" },
  { section: "connectors", title: "settings.customConnectors" },
  { section: "mcp", title: () => programs("add"), hint: () => programs("lede") },
  { section: "suggestions", title: "suggest.title" },
  { section: "suggestions", title: "suggest.settings.toggle", hint: "suggest.settings.toggleHint" },
  { section: "suggestions", title: "suggest.settings.privacy" },
  { section: "skills", title: "skills.native", hint: "skills.nativeHint" },
  { section: "skills", title: "settings.zorelSkills" },
  { section: "skills", title: "settings.fileSkills" },
  { section: "processes", title: "workspaces.engines", hint: "workspaces.enginesHint" },
  { section: "storage", title: "storage.onThisComputer" },
  { section: "storage", title: "storage.projects" },
  { section: "storage", title: "storage.largestChats" },
  { section: "storage", title: "storage.cleanUp" },
  { section: "storage", title: "storage.cleanups.backups", hint: "storage.cleanups.backupsHint" },
  { section: "storage", title: "storage.cleanups.orphans", hint: "storage.cleanups.orphansHint" },
  { section: "storage", title: "storage.move.title" },
  { section: "storage", title: "storage.move.export", hint: "storage.move.exportHint" },
  { section: "storage", title: "storage.move.import", hint: "storage.move.importHint" },
  { section: "storage", title: () => reset("title"), hint: () => reset("hint"), local: true }
]

/** A setting `find` found: where it is, and where the typed text sits in its title and hint. */
export interface Found {
  section: SectionId
  title: string
  hint: string
  inTitle: Range | null
  inHint: Range | null
  rank: number
  /** The title drawn on the page to scroll to (null: the section's top). */
  anchor: string | null
  /** A provider's page to open. */
  provider: string | null
}

export interface FindOptions {
  /** The sections the nav shows, by id, with their names. */
  sections: ReadonlyArray<{ id: string; name: string }>
  /** The Team section is there (a team server's only). */
  team: boolean
}

/** What `query` finds (nothing when nothing is typed): grouped by section, the section with the best match first, the best first in each. */
export function find(query: string, { sections, team }: FindOptions): Found[] {
  const found: Found[] = []
  const add = (section: SectionId, title: string, hint: string, anchor: string | null, provider: string | null) => {
    if ((section === "team" || section === "devices") && !team) return
    if (section === "profile" && !sections.some(({ id }) => id === section)) return
    const match = rank(title, hint, query)
    if (match) found.push({ section, title, hint, anchor, provider, ...match })
  }
  for (const section of sections) add(section.id as SectionId, section.name, "", null, null)
  for (const spot of SPOTS) if ((!spot.local || !team) && (!spot.needs || platform.supports(spot.needs))) add(spot.section, say(spot.title), spot.hint ? say(spot.hint) : "", say(spot.anchor ?? spot.title), null)
  for (const id of PROVIDER_IDS) add("providers", t(`providers.names.${id}`), "", null, id)
  const order = (s: SectionId) => Math.max(0, SECTION_ORDER.indexOf(s))
  const best = new Map<SectionId, number>()
  for (const f of found) best.set(f.section, Math.max(best.get(f.section) ?? 0, f.rank))
  // Array.sort is stable: equal ranks keep the page's order.
  return found.sort((a, b) => best.get(b.section)! - best.get(a.section)! || order(a.section) - order(b.section) || b.rank - a.rank)
}

/** How many results each section has (the nav's count while searching). */
export const count = (found: readonly Found[], section: string): number => found.filter((f) => f.section === section).length
