// Links in a shell's output (apps/desktop/src/screens/terminal/links.rs): a URL opens in the browser; a path a tool printed
// ("src/a.ts", "./x.md:12", "/abs/file.json:3:4") opens the file in its app, without its line and column.
export type Target = { kind: "url"; url: string } | { kind: "file"; path: string }
export interface Link {
  /** Character range in the line. */
  start: number
  end: number
  target: Target
}

const URL_RE = /https?:\/\/[^\s"'!*(){}|\\^<>`]+/gi
const URL_TRIM = /[":,.!?{}|\\^~[\]`()<>*']+$/
// A path starts where no path character comes before it; its last dot-extension is 1 to 8 letters or digits; no word
// character or slash follows it.
const PATH_RE = /(?<![\w@./-])((?:\.{1,2}\/|\/)?(?:[\w@.-]+\/)*[\w@-][\w@.-]*\.[A-Za-z0-9]{1,8})(?::\d+(?::\d+)?)?(?![\w/])/g

export function findLinks(line: string): Link[] {
  const links: Link[] = []
  for (const m of line.matchAll(URL_RE)) {
    const url = m[0].replace(URL_TRIM, "")
    if (url.length > (/^https/i.test(url) ? 8 : 7)) links.push({ start: m.index, end: m.index + url.length, target: { kind: "url", url } })
  }
  for (const m of line.matchAll(PATH_RE)) {
    const start = m.index
    const end = start + m[0].length
    if (links.some((l) => start < l.end && end > l.start)) continue // inside a URL
    links.push({ start, end, target: { kind: "file", path: m[1] ?? m[0] } })
  }
  return links.sort((a, b) => a.start - b.start)
}
