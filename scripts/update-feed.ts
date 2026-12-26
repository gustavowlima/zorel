// The feed an installed Zorel reads to update itself (apps/desktop/src-tauri/src/shell/updates.rs): one entry per system
// with the file's address and its signature. CI writes it last, when every file is on the release.
//   bun scripts/update-feed.ts v0.8.3 <folder with the .sig files> > latest.json
import { join } from "node:path"

const REPO = "https://github.com/gustavowlima/zorel"

/** The updater's name for each system, and the release's file for it (ci.yml desktop-release). */
export const FILES = {
  "darwin-aarch64": "Zorel-mac-arm64.app.tar.gz",
  "windows-x86_64": "Zorel-win-x64-Setup.exe",
  "linux-x86_64-appimage": "Zorel-linux-x64.AppImage",
  "linux-x86_64-deb": "Zorel-linux-x64.deb"
} as const

/** A missing or empty signature throws: a feed that some system can't use is not published. */
export async function updateFeed(tag: string, sigs: string) {
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error(`not a release tag: ${tag}`)
  const platforms: Record<string, { url: string; signature: string }> = {}
  for (const [system, file] of Object.entries(FILES)) {
    const signature = (await Bun.file(join(sigs, `${file}.sig`)).text()).trim()
    if (!signature) throw new Error(`${file}.sig is empty`)
    platforms[system] = { url: `${REPO}/releases/download/${tag}/${file}`, signature }
  }
  return { version: tag.slice(1), pub_date: new Date().toISOString(), platforms }
}

if (import.meta.main) console.log(JSON.stringify(await updateFeed(Bun.argv[2] ?? "", Bun.argv[3] ?? ""), null, 2))
