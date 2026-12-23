// Run with the Zorel server stopped, using a separate Google account for the bot.
// Read a Playwright storage-state export on stdin and retain only valid Google cookies in the server's vault.
import { realpathSync } from "node:fs"
import { Effect } from "effect"
import { fileVault } from "../secrets"
import { MEETING_ACCOUNT_KEY, signedInMeetingCookies } from "./account"

const [directory, action] = Bun.argv.slice(2)
try {
  if (!directory || (action !== "import" && action !== "clear")) throw Error("arguments")
  const data = realpathSync(directory)
  if (action === "import") {
    const reader = Bun.stdin.stream().getReader()
    const decoder = new TextDecoder()
    let bytes = 0
    let json = ""
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > 1_000_000) {
        await reader.cancel()
        throw Error("input limit")
      }
      json += decoder.decode(value, { stream: true })
    }
    const cookies = signedInMeetingCookies(JSON.parse(json + decoder.decode()))
    if (!cookies) throw Error("no usable cookies")
    await Effect.runPromise(fileVault(data).set(MEETING_ACCOUNT_KEY, JSON.stringify(cookies)))
    console.log("The dedicated Google Meet account was saved in the Zorel vault.")
  } else {
    await Effect.runPromise(fileVault(data).set(MEETING_ACCOUNT_KEY, ""))
    console.log("The dedicated Google Meet account was removed from the Zorel vault.")
  }
} catch {
  console.error("Could not update the bot account. Usage: bun apps/server/src/meetings/account-cli.ts <server-data-directory> import|clear")
  process.exitCode = 1
}
