// What an agent CLI's line says, by its state (GPUI cli.rs line_of / words): install it, update Zorel's copy, or
// nothing (it updates itself, or the person's own copy is updated where it came from).
import { t } from "@zorel/i18n"
import type { CliState } from "./types.ts"

type CliLine = "notInstalled" | "selfUpdates" | "updateAvailable" | "yoursBehind" | "yours" | "upToDate" | "latestUnknown"

export function lineOf(s: Pick<CliState, "version" | "keeper" | "update" | "behind" | "latest">): CliLine {
  if (s.version === null) return "notInstalled"
  if (s.keeper === "self") return "selfUpdates"
  if (s.update) return "updateAvailable"
  if (s.keeper === "you") return s.behind ? "yoursBehind" : "yours"
  return s.latest !== null ? "upToDate" : "latestUnknown"
}

/** The line's words, and whether it asks for attention (a warning tone). */
export function words(line: CliLine, latest: string): { text: string; warn: boolean } {
  switch (line) {
    case "notInstalled": return { text: t("cli.notInstalled"), warn: false }
    case "selfUpdates": return { text: t("cli.selfUpdates"), warn: false }
    case "updateAvailable": return { text: t("cli.updateAvailable", { latest }), warn: true }
    case "yoursBehind": return { text: t("cli.yoursBehind", { latest }), warn: true }
    case "yours": return { text: t("cli.yours"), warn: false }
    case "upToDate": return { text: t("cli.upToDate"), warn: false }
    case "latestUnknown": return { text: t("cli.latestUnknown"), warn: false }
  }
}
