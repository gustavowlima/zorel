// Models the repo's guard path computation (server-routes.ts:50,34 + contracts capabilities under()) against Bun's request target and effect's FindMyWay router.
import * as FMW from "/Volumes/Gustavo_SSD/dev/zero/node_modules/.bun/effect@4.1.2/node_modules/effect/dist/http/FindMyWay.js"
const router: any = FMW.make()
router.on("GET", "/api/workspace/export", "EXPORT")
router.on("GET", "/api/chats/:id", "CHAT")
const openPath = (p: string) => (!p.startsWith("/api/") && p !== "/rpc")
const under = (path: string, prefixes: string[]) => prefixes.some((p) => path === p || path.startsWith(p.endsWith("/") ? p : `${p}/`))
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch(req) {
  const u = new URL(req.url); return new Response(u.pathname + u.search) } })
const probe = async (target: string) => {
  const sock = await Bun.connect({ hostname: "127.0.0.1", port: server.port, socket: { data(s, d) { (s as any).out = ((s as any).out ?? "") + d.toString() }, open() {}, close() {}, error() {} } })
  sock.write(`GET ${target} HTTP/1.1\r\nHost: 127.0.0.1:${server.port}\r\nConnection: close\r\n\r\n`)
  await Bun.sleep(300); return (sock as any).out?.split("\r\n\r\n")[1]
}
for (const t of ["/api/workspace/export", "//api/workspace/export", "/api//workspace/export", "/api/%77orkspace/export", "/%61pi/chats/x", "/API/workspace/export", "/api/chats/%41bc"]) {
  const seenByServer = await probe(t)
  const asGuard = new URL(t, "http://x").pathname  // guard: new URL(req.url,"http://x").pathname with req.url = removeHost(url)
  const found = router.find("GET", t)
  console.log(JSON.stringify({ target: t, bunReqUrlPath: seenByServer, guardPath: asGuard, guardOpen: openPath(asGuard), guardAdminMatch: under(asGuard, ["/api/workspace/export"]), routerMatch: found?.handler ?? null, params: found?.params ?? null }))
}
server.stop(true)
