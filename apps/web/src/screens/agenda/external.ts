// A web address in the person's browser: the shell's `open_external` (http and https only; it checks again). Outside the
// shell (tests, a browser) the page opens it itself.
import { platform } from "../../platform"

/** The setup guide, on the repository's main branch. */
export const GOOGLE_GUIDE_URL = "https://github.com/gustavowlima/zorel/blob/main/docs/guides/google-calendar.md"

export async function openExternal(url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url.trim())) throw new Error("only web addresses open")
  try {
    await platform.call("open_external", { url })
  } catch (error) {
    console.warn("open_external failed, opening in the page:", error)
    window.open(url, "_blank", "noopener,noreferrer")
  }
}

/** Reserve the browser tab during the click, and keep a handle to observe when it closes. */
export function reserveGoogleLogin(): Window | null | undefined {
  if (platform.kind !== "web") return undefined
  const tab = window.open("about:blank", "_blank")
  if (tab) tab.opener = null
  return tab
}
