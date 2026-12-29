// The web app's worker: it shows the notices the server sends while Zorel is closed (apps/server/src/devices/web-push.ts), and a page
// of ours when the server can't be reached. It keeps no copy of the app: nothing here can be old.
const pt = navigator.language.toLowerCase().startsWith("pt")
const WORDS = pt
  ? { "needs-you": "Precisa de você", "your-turn": "Sua vez", title: "Sem conexão com o Zorel", text: "Confira a internet e, se você usa Tailscale ou outra VPN, se está ligada. Se o servidor estiver atualizando, ele volta em instantes.", retry: "Tentar de novo" }
  : { "needs-you": "Needs you", "your-turn": "Your turn", title: "Can't reach Zorel", text: "Check your internet and, if you use Tailscale or another VPN, that it is on. If the server is updating, it comes back in a moment.", retry: "Try again" }

self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))

const windows = () => self.clients.matchAll({ type: "window", includeUncontrolled: true })

self.addEventListener("push", (event) => {
  const { reason, chatId, waiting } = event.data?.json() ?? {}
  event.waitUntil(
    (async () => {
      const looking = (await windows()).some((w) => w.visibilityState === "visible")
      const tag = String(chatId)
      await self.registration.showNotification("Zorel", { body: WORDS[reason] ?? WORDS["needs-you"], tag, renotify: !looking, silent: looking, icon: "brand/icon-192.png", data: { chatId } })
      // Safari takes the permission back from an app that hears a push and shows nothing, so one that is open shows it and
      // puts it away: the bell inside already says it.
      if (looking) for (const shown of await self.registration.getNotifications({ tag })) shown.close()
      await self.navigator.setAppBadge?.(waiting ?? 0)
    })()
  )
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const { chatId } = event.notification.data ?? {}
  const hash = chatId ? `#/chat/${encodeURIComponent(chatId)}` : "#/inbox"
  event.waitUntil(
    (async () => {
      const [open] = await windows()
      if (!open) return self.clients.openWindow(`./${hash}`)
      open.postMessage({ type: "zorel.open", hash })
      return open.focus()
    })()
  )
})

const SLOW_MS = 10_000
const page = () =>
  new Response(
    `<!doctype html><html lang="${pt ? "pt-BR" : "en"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta http-equiv="refresh" content="15"><title>Zorel</title>
<style>:root{color-scheme:dark}body{margin:0;min-height:100dvh;display:grid;place-content:center;justify-items:center;gap:.5rem;padding:2rem;box-sizing:border-box;background:#090909;color:#fff;font:1rem/1.5 system-ui,sans-serif;text-align:center}h1{margin:0;font-size:1.25rem;font-weight:600}p{margin:0;max-width:22rem;color:#a1a1a1;text-wrap:pretty}a{margin-top:1rem;padding:.75rem 1.25rem;border-radius:.75rem;background:#262626;color:#fff;text-decoration:none;font-weight:500}</style>
<h1>${WORDS.title}</h1><p>${WORDS.text}</p><a href="">${WORDS.retry}</a></html>`,
    { status: 503, headers: { "content-type": "text/html; charset=utf-8" } }
  )

// Only opening a page: everything else goes to the network as if this worker weren't here.
self.addEventListener("fetch", (event) => {
  const { request } = event
  if (request.mode !== "navigate" || request.method !== "GET" || new URL(request.url).pathname.startsWith("/api/")) return
  const slow = new Promise((resolve) => setTimeout(resolve, SLOW_MS))
  event.respondWith(
    Promise.race([fetch(request), slow]).then(
      // 502 to 504: what stands before the server (Tailscale, a proxy) says it is down.
      (response) => (!response || (response.status >= 502 && response.status <= 504) ? page() : response),
      page
    )
  )
})
