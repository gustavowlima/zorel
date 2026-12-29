// Compiles the Zorel server into one binary (dist/zorel-server). playwright-core and onnxruntime-node stay outside it
// (they read their own files at run time): the first through ZOREL_PLAYWRIGHT (browser.ts), the second through
// ZOREL_ONNX, which this build puts in place of @huggingface/transformers' own require (it loads the runtime with
// createRequire at run time, out of a bundler's reach). sharp (images, unused by text embeddings) becomes empty.
// ZOREL_BUILD_DIR and ZOREL_TARGET (bun-linux-x64, bun-linux-arm64…): the server bundle for another system
// (apps/server/scripts/release-linux.ts); by default this machine's, under apps/server/dist.
const out = process.env.ZOREL_BUILD_DIR ?? `${import.meta.dir}/../dist`
const target = process.env.ZOREL_TARGET as Bun.Build.CompileTarget | undefined
// Written into the binary when set: the release's version, for the admin's update notice (src/server-mode/server-version.ts), and Zorel's
// own Google client (src/agenda/google.ts), which only the desktop app's build sets, and the key a server's update must be signed
// with (src/setup/auto.ts), which only the server bundle's sets.
const BUILT_IN = ["ZOREL_VERSION", "ZOREL_UPDATE_PUBKEY", "ZOREL_GOOGLE_CLIENT_ID", "ZOREL_GOOGLE_CLIENT_SECRET"]
const result = await Bun.build({
  entrypoints: [`${import.meta.dir}/../src/entry.ts`], // the server, or `zorel-server setup`
  compile: target ? { outfile: `${out}/zorel-server`, target } : { outfile: `${out}/zorel-server` },
  minify: true,
  define: Object.fromEntries(BUILT_IN.flatMap((name) => (process.env[name] ? [[`process.env.${name}`, JSON.stringify(process.env[name])]] : []))),
  external: ["chromium-bidi", "chromium-bidi/*", "playwright-core"],
  plugins: [
    {
      name: "local-model-runtime",
      setup(b) {
        b.onResolve({ filter: /^sharp$/ }, () => ({ path: "sharp", namespace: "empty" }))
        b.onLoad({ filter: /.*/, namespace: "empty" }, () => ({ contents: "export default {}", loader: "js" }))
        b.onLoad({ filter: /transformers\.node\.mjs$/ }, async (a) => {
          const text = await Bun.file(a.path).text()
          const from = 'requireFromHere("onnxruntime-node")'
          if (!text.includes(from)) throw new Error(`${a.path}: "${from}" not found; the ZOREL_ONNX swap needs updating`)
          return { contents: text.replace(from, 'requireFromHere(process.env.ZOREL_ONNX || "onnxruntime-node")'), loader: "js" }
        })
      }
    }
  ]
})
if (!result.success) {
  console.error(result.logs.join("\n"))
  process.exit(1)
}
console.info(`${out}/zorel-server compiled${target ? ` for ${target}` : ""}`)
