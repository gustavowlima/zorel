import { nextColor } from "./palette.ts"
import { type IdGen, type Option, randomId, type Table, type View } from "./types.ts"

export const defaultView = (id: string, name = "Table"): View => ({ id, name, filter: [], sort: [], hidden: [] })
/** A table with no fields and the one default view. */
export const emptyTable = (gen: IdGen = randomId): Table => ({ fields: [], records: [], views: [defaultView(gen())] })

export const makeOptions = (labels: ReadonlyArray<{ label: string; color?: string }>, gen: IdGen, taken: ReadonlySet<string> = new Set()): Option[] => {
  const used = new Set(taken)
  return labels.map(({ label, color }, i) => {
    let id = gen()
    while (used.has(id)) id = gen()
    used.add(id)
    return { id, label, color: color ?? nextColor(i) }
  })
}

/** The words a starter table is made of, by the person's language (the keys are the app's locales). */
export const STARTER_NAMES = {
  en: { title: "Title", status: "Status", date: "Date", view: "Table", todo: "To do", doing: "In progress", done: "Done" },
  "pt-BR": { title: "Título", status: "Situação", date: "Data", view: "Tabela", todo: "A fazer", doing: "Em andamento", done: "Concluído" }
} as const
export type StarterLocale = keyof typeof STARTER_NAMES

/** What a new table starts with: a title, a three-step status and a date. */
export const starterTable = (gen: IdGen = randomId, locale: StarterLocale = "en"): Table => {
  const n = STARTER_NAMES[locale] ?? STARTER_NAMES.en
  const t = emptyTable(gen)
  t.views = [defaultView(t.views[0]!.id, n.view)]
  const [title, status, date] = [gen(), gen(), gen()]
  t.fields = [
    { id: title, name: n.title, type: "text" },
    { id: status, name: n.status, type: "select", options: makeOptions([{ label: n.todo, color: "gray" }, { label: n.doing, color: "blue" }, { label: n.done, color: "green" }], gen) },
    { id: date, name: n.date, type: "date" }
  ]
  return t
}
