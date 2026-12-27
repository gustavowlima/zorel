// The app on a phone's home screen: the manifest, the icons it names and the page's own tags agree.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vitest"

const web = import.meta.dirname
const read = (path: string) => readFileSync(join(web, path), "utf8")
/** A PNG's header: its width, its height, and its colour type (2: RGB, nothing see-through, which iOS would paint black). */
const png = (path: string) => {
  const bytes = readFileSync(join(web, "public", path))
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20), bytes[25]]
}

test("the manifest, its icons and the page's tags agree, with the frame's colour", () => {
  const manifest = JSON.parse(read("public/manifest.webmanifest"))
  const html = read("index.html")
  const frame = /--color-bg-frame: (#\w+)/.exec(read("../../packages/ui/src/tokens.css"))![1]
  expect(manifest).toMatchObject({ name: "Zorel", display: "standalone", start_url: "./", scope: "./", background_color: frame, theme_color: frame })
  expect(html).toContain(`<meta name="theme-color" content="${frame}" />`)
  expect(html).toContain('<link rel="manifest" href="%BASE_URL%manifest.webmanifest" />')
  expect(manifest.icons).toHaveLength(2)
  for (const icon of manifest.icons) {
    const [width, height] = icon.sizes.split("x").map(Number)
    expect(png(icon.src)).toEqual([width, height, 2])
  }
  const touch = /rel="apple-touch-icon" href="\/([^"]+)"/.exec(html)![1]!
  expect(png(touch)).toEqual([180, 180, 2])
})
