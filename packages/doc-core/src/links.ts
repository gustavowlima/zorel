// Internal links (spec 044): a normal Markdown link whose address is `zorel://artifact/<artifactId>#page=<pageId>&block=<blockId>`.
// This is the allow-list for that scheme: anything that does not match exactly is not an internal link (and, like any other
// scheme outside http, https and mailto, is refused as an address).
export interface Ref {
  artifact: string
  page?: string
  block?: string
}

export const ZOREL_SCHEME = "zorel"
const ARTIFACT = /^[A-Za-z0-9_-]{1,64}$/
const PAGE = /^[a-z0-9]{2,16}$/
const BLOCK = /^[a-z0-9]{4,16}$/

/** The address of a page or block of an artifact. */
export const formatRef = (ref: Ref): string => {
  const parts = [ref.page && `page=${ref.page}`, ref.block && `block=${ref.block}`].filter(Boolean)
  return `${ZOREL_SCHEME}://artifact/${ref.artifact}${parts.length ? `#${parts.join("&")}` : ""}`
}

/** The reference an address says, or null when it is not a well-formed internal link. */
export function parseRef(href: string): Ref | null {
  const found = /^zorel:\/\/artifact\/([^#?]*)(?:#(.*))?$/.exec(href.trim())
  if (!found || !ARTIFACT.test(found[1]!)) return null
  const ref: Ref = { artifact: found[1]! }
  for (const part of found[2] ? found[2].split("&") : []) {
    const [key, value = ""] = part.split("=")
    if (key === "page" && PAGE.test(value)) ref.page = value
    else if (key === "block" && BLOCK.test(value)) ref.block = value
    else return null
  }
  return ref
}

export const isInternalLink = (href: string): boolean => parseRef(href) !== null
