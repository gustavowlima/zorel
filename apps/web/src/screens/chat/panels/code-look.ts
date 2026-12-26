// How code looks wherever Pierre draws it (the Files editor, the diffs): one theme, one highlighter (a page can only have
// one), the app's type and colours. The colours are WebAssembly (`highlights`; the security policy allows it with
// `wasm-unsafe-eval`), JavaScript where that can't run.
import { type BaseCodeOptions, canUseWASM, i18n } from "@pierre/diffs"
import { locale } from "@zorel/i18n"
import type { CSSProperties } from "react"

const PT_BR = {
  searchPlaceholder: "Buscar",
  replacePlaceholder: "Substituir por",
  searching: "Buscando…",
  searchResultCount: "{count, plural, one {# resultado} other {# resultados}}",
  searchResultPosition: "{index} de {count}",
  matchCase: "Diferenciar maiúsculas",
  wholeWord: "Palavra inteira",
  regularExpression: "Expressão regular",
  replaceMatch: "Substituir",
  replaceAllMatches: "Substituir todas",
  previousMatch: "Anterior",
  nextMatch: "Próxima",
  closeSearch: "Fechar",
  toggleReplace: "Mostrar substituição",
  unmodifiedLines: "{count, plural, one {# linha igual} other {# linhas iguais}}",
  unknownUnmodifiedLines: "Linhas iguais",
  noNewlineAtEndOfFile: "Sem quebra de linha no fim do arquivo"
}

// The panel's own surface and type, from the design tokens; they cross into the editor's shadow root.
export const LOOK = {
  "--diffs-font-family": "ui-monospace, SF Mono, Menlo, Consolas, monospace",
  "--diffs-font-size": "var(--text-small)",
  "--diffs-line-height": "20px",
  "--diffs-tab-size": "2",
  "--diffs-min-number-column-width": "4ch",
  "--diffs-bg": "var(--color-bg-canvas)",
  "--diffs-dark-bg": "var(--color-bg-canvas)",
  "--diffs-bg-caret-override": "var(--color-text)",
  "--diffs-addition-color-override": "var(--color-success)",
  "--diffs-deletion-color-override": "var(--color-danger)",
  // Pierre lays these at about 15% over the surface.
  "--diffs-bg-addition-override": "rgb(from var(--color-diff-add) r g b / 0.55)",
  "--diffs-bg-addition-number-override": "rgb(from var(--color-diff-add) r g b / 0.55)",
  "--diffs-bg-deletion-override": "rgb(from var(--color-diff-del) r g b / 0.55)",
  "--diffs-bg-deletion-number-override": "rgb(from var(--color-diff-del) r g b / 0.55)",
  "--diffs-bg-selection-override": "var(--color-accent-line)",
  "--diffs-bg-selection-number-override": "var(--color-accent-line)",
  "--diffs-bg-separator-override": "var(--color-bg-canvas)",
  "--diffs-selection-color-override": "var(--color-accent)",
  "--diffs-fg-search-match-override": "var(--color-text)",
  "--diffs-bg-search-match-override": "color-mix(in srgb, var(--color-warning) 30%, transparent)",
  "--diffs-fg-search-match-current-override": "var(--color-on-accent)",
  "--diffs-bg-search-match-current-override": "var(--color-accent)",
  "--diffs-search-panel-bg": "var(--color-bg-float)",
  "--diffs-search-panel-fg": "var(--color-text)",
  "--diffs-search-panel-modified": "var(--color-accent-text)",
  "--diffs-header-font-family": "inherit"
} as CSSProperties

// The theme brings its own near-black; the code sits on the panel's surface.
const SURFACE = ":host, [data-file], [data-code] { --diffs-bg: var(--color-bg-canvas) !important; --diffs-dark-bg: var(--color-bg-canvas) !important; }"

export const CODE_OPTIONS = { theme: "pierre-dark", themeType: "dark", preferredHighlighter: canUseWASM() ? "highlights" : "shiki-js", disableFileHeader: true, unsafeCSS: SURFACE } satisfies BaseCodeOptions

/** Pierre's own words in the app's language. */
export const speak = () => i18n.set(locale() === "pt-BR" ? { locale: "pt-BR", messages: PT_BR } : {})
