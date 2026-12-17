// Texts a screen needs that are not in the shared catalog yet (spec 036 phase 2). Each screen keeps them in its own
// `messages.ts` with `defineMessages`, so ported screens never edit the catalog at the same time; they are merged into
// packages/i18n when the catalog is regenerated for the new app.
import { locale } from "@zorel/i18n"

type Params = Record<string, string | number>
export type Catalog = { en: Record<string, string>; "pt-BR": Record<string, string> }

/** `const m = defineMessages({ en: { title: "Tasks" }, "pt-BR": { title: "Tarefas" } }); m("title")`; `{name}` is a placeholder. */
export function defineMessages<C extends Catalog>(catalog: C) {
  return (key: keyof C["en"] & string, params?: Params): string => {
    const text = catalog[locale()][key] ?? catalog.en[key] ?? key
    return params ? text.replace(/\{(\w+)\}/g, (whole, name: string) => String(params[name] ?? whole)) : text
  }
}
