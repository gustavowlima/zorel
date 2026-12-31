// The message box's pure rules (ported from the GPUI composer and crates/zorel-model `crew.rs`): which symbol opens
// which menu, how options rank, where a handle stands in the text, who a message names, and what a file may be.
// No React here: everything is tested without a window.
import { CHAT_MEMBERS_MAX, toJoin } from "../../../shell/crew"

export const MAX_FILES = 10
export const MAX_FILE_BYTES = 20 * 1024 * 1024
/** How many options a menu lists. */
const MAX_OPTIONS = 8
export type Trigger = "mention" | "skill" | "command" | "more"

export type Icon = "file" | "users" | "zap" | "layers" | "minimize" | "new-chat" | "diff" | "terminal"
/** What an option shows before its name: an agent's face in its hue, or an icon. */
export type Mark = { kind: "face"; name?: string; color?: string | null; position: number } | { kind: "icon"; icon: Icon }

/** One option of a menu: its handle (what the text carries), its name, a line beside it, and an action for Zorel's own commands. */
export interface MenuOption {
  id: string
  label: string
  hint?: string
  mark: Mark
  run?: () => void
}

/** The symbol that opens a menu as it is typed: @ names someone, / runs a command. */
function triggerOf(char: string): Trigger | undefined {
  return char === "@" ? "mention" : char === "/" ? "command" : undefined
}

/** The symbol a chip carries for a trigger: "$" for a skill, "@" for an agent or a team. */
export const sigilOf = (trigger: Trigger): string => (trigger === "skill" ? "$" : "@")

/**
 * The trigger the cursor is in: the run of non-space characters before it starts with @ (after a space or at the start),
 * or with / at the start of a line. Returns the trigger, where it starts and what is typed after it.
 */
export function triggerAt(text: string, cursor: number): { trigger: Trigger; start: number; query: string } | undefined {
  const before = text.slice(0, cursor)
  const space = /\s(?=\S*$)/.exec(before)
  const start = space ? space.index + 1 : 0
  const word = before.slice(start)
  const first = [...word][0]
  if (first === undefined) return undefined
  const trigger = triggerOf(first)
  if (!trigger) return undefined
  if (trigger === "command" && start > 0 && !before.slice(0, start).endsWith("\n")) return undefined
  return { trigger, start, query: word.slice(first.length) }
}

/** The options that match what is typed, best first: the handle starts with it, then a word of the name, then anywhere. */
export function rank(options: MenuOption[], query: string): MenuOption[] {
  const q = query.toLowerCase()
  const score = (o: MenuOption): number => {
    const id = o.id.toLowerCase()
    const label = o.label.toLowerCase()
    if (id.startsWith(q)) return 0
    if (label.split(/[ /]/).some((w) => w.startsWith(q))) return 1
    return id.includes(q) || label.includes(q) ? 2 : 3
  }
  return options
    .map((option, order) => ({ option, order, score: score(option) }))
    .filter((e) => e.score < 3)
    .sort((a, b) => a.score - b.score || a.order - b.order)
    .slice(0, MAX_OPTIONS)
    .map((e) => e.option)
}

/** Whether the text after a handle goes on with it: a letter, a digit, "-" or "_", or a "." that a word follows. */
function continuesHandle(rest: string): boolean {
  const [first, second] = [...rest]
  if (first !== undefined && (/[\p{L}\p{N}]/u.test(first) || first === "-" || first === "_")) return true
  return first === "." && second !== undefined && /[\p{L}\p{N}]/u.test(second)
}

/**
 * Where `sigil` + `handle` stands in `text` as a word of its own: after a space or at the start, and not run on by the
 * rest of a handle (so "@at" is not inside "@atlas" or "@tech-leader", and "@tech." at a sentence's end still is one).
 * Ranges are string indexes.
 */
export function handleSpans(text: string, sigil: string, handle: string): Array<[number, number]> {
  if (!handle) return []
  const needle = `${sigil}${handle}`
  const out: Array<[number, number]> = []
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + 1)) {
    const before = at === 0 ? undefined : text[at - 1]
    if ((before === undefined || /\s/.test(before)) && !continuesHandle(text.slice(at + needle.length))) out.push([at, at + needle.length])
  }
  return out
}

/** The agents of a chat's project reach: not Zorel or the Installer (built-in), not archived, global or this project's. */
export interface MentionAgent {
  id: string
  name: string
  title?: string
  model: string
  color?: string | null
  builtin?: string | null
  archivedAt?: number | null
  /** false: not placed in this chat nor its project's crew, so it can't be called here (spec 041). */
  placed?: boolean
}
export interface MentionTeam {
  name: string
  handle: string
  projectId: string | null
  agentIds: readonly string[]
}

export function callable(agents: readonly MentionAgent[]): MentionAgent[] {
  return agents.filter((a) => !a.builtin && a.archivedAt == null && a.placed !== false)
}

export function teamsIn(teams: readonly MentionTeam[], projectId: string | null): MentionTeam[] {
  return teams.filter((t) => t.projectId == null || t.projectId === projectId)
}

/** The members a chat will have once the message is sent, or undefined when nobody new joins (a chat holds 8). */
export function joining(
  text: string,
  members: readonly string[],
  projectId: string | null,
  agents: readonly MentionAgent[],
  teams: readonly MentionTeam[]
): string[] | undefined {
  const named = toJoin(text, members, callable(agents), teamsIn(teams, projectId))
    .slice(0, Math.max(0, CHAT_MEMBERS_MAX - members.length))
  return named.length ? [...members, ...named] : undefined
}

/** The model of the chat's agents is the provider part of "provider/model". */
const providerOf = (model: string): string => model.split("/")[0] ?? model

/** Whether "Send now" joins the running reply: its engine takes messages mid-reply and nothing is attached. */
export const joinsTurn = (model: string, fileCount: number): boolean => fileCount === 0 && ["claude-cli", "codex-cli"].includes(providerOf(model))

// ---- files ----

const PICTURES = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "tif", "tiff"]
const extensionOf = (name: string): string => (name.includes(".") ? (name.split(".").pop() ?? "").toLowerCase() : "")

/** Whether a file is a picture, by its extension: the box previews it. */
export const isPicture = (name: string): boolean => PICTURES.includes(extensionOf(name))

/** What a file brings into the box: its name and size (the file itself stays with the caller). */
interface Incoming {
  name: string
  size: number
}

/**
 * Takes files into the message: up to MAX_FILES, one over MAX_FILE_BYTES is refused by name (`tooBig`), and the same
 * name and size twice is the same file. Returns the indexes to keep and the first refusal.
 */
export function admit(held: readonly Incoming[], incoming: readonly Incoming[]): { accepted: number[]; tooBig?: string } {
  const accepted: number[] = []
  let tooBig: string | undefined
  const all = [...held]
  incoming.forEach((file, i) => {
    if (file.size > MAX_FILE_BYTES) tooBig = file.name
    else if (all.length < MAX_FILES && !all.some((h) => h.name === file.name && h.size === file.size)) {
      accepted.push(i)
      all.push(file)
    }
  })
  return tooBig === undefined ? { accepted } : { accepted, tooBig }
}
