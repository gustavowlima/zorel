// Writes preview/index.html: every icon by name, its one 24 drawing shown at 24, 20 and 16, on dark and light, plus the candidate comparison.
// Run: bun scripts/gallery.ts. Open the file in a browser; use the browser zoom or a retina screen to judge the pixel grid.
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { drawIcon } from "../draw/pipeline.ts"
import { SOURCES } from "../draw/sources.ts"

const DIR = new URL("../src/svg/", import.meta.url).pathname
const names = readdirSync(DIR).map((f) => f.replace(/\.svg$/, "")).sort()
const svg = (name: string, size: 24 | 20 | 16, cls = "") => readFileSync(`${DIR}${name}.svg`, "utf8").replace(/width="24" height="24"/, `width="${size}" height="${size}" class="${cls}"`)
const tile = (n: string) => `<figure data-n="${n}"><div class="row">${([24, 20, 16] as const).map((s) => svg(n, s)).join("")}</div><figcaption>${n}</figcaption></figure>`
const cand = (label: string, name: string) => `<figure><div class="row">${([24, 20, 16] as const).map((s) => drawIcon(SOURCES[name]!, 24).replace(/width="24" height="24"/, `width="${s}" height="${s}"`)).join("")}</div><figcaption>${label}</figcaption></figure>`

const html = `<!doctype html><meta charset="utf-8"><title>@zorel/icons</title>
<style>
:root{color-scheme:dark light}
body{margin:0;font:13px/1.4 system-ui,sans-serif;background:#111;color:#eee}
header{position:sticky;top:0;background:#111e;padding:12px 20px;display:flex;gap:16px;align-items:center;z-index:2;backdrop-filter:blur(6px)}
input{background:#222;color:#eee;border:1px solid #333;border-radius:8px;padding:6px 10px;width:220px}
button{background:#222;color:#eee;border:1px solid #333;border-radius:8px;padding:6px 10px}
main{padding:12px 20px 40px;display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:8px}
figure{margin:0;background:#1a1a1a;border-radius:12px;padding:12px 10px 8px}
.row{display:flex;align-items:center;gap:12px;height:28px;color:#f2f2f2}
figcaption{margin-top:10px;color:#9a9a9a;font-size:11px}
.light figure{background:#f3f3f3}.light{background:#fff;color:#111}.light .row{color:#111}.light header{background:#fffe}
h2{margin:24px 20px 0;font-size:14px}
.cand{display:flex;gap:8px;padding:12px 20px}
</style>
<header><strong>@zorel/icons</strong><span>${names.length} icons, one 24 drawing each, shown at 24, 20 and 16</span><input id="q" placeholder="filter by name"><button onclick="document.body.classList.toggle('light')">light / dark</button></header>
<main id="g">${names.map(tile).join("")}</main>
<h2>comment-plus: the shipped cut-out variant vs the inside-plus candidate</h2>
<div class="cand">${cand("comment-plus (shipped)", "comment-plus")}${cand("comment-plus-inside (candidate)", "comment-plus-inside")}</div>
<script>q.oninput=()=>{for(const f of g.children)f.style.display=f.dataset.n.includes(q.value.trim())?"":"none"}</script>`
writeFileSync(new URL("../preview/index.html", import.meta.url).pathname, html)
console.log("preview/index.html", names.length)
