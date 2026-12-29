// Zorel installed from the browser: its worker (public/sw.js), the browser's offer to install it, and the notices the server
// sends while it is closed. Nothing here runs in the desktop app.
import { UnsupportedError } from "./types"

type InstallOffer = Event & { prompt(): Promise<unknown> }

let offer: InstallOffer | undefined
const listeners = new Set<() => void>()
const setOffer = (next: InstallOffer | undefined) => {
  offer = next
  for (const listener of listeners) listener()
}

const media = (query: string) => typeof matchMedia === "function" && matchMedia(query).matches
/** A finger, not a pointer: the keyboard on the screen has no Shift+Enter. */
export const touchScreen = () => media("(pointer: coarse)")
/** Open from its icon, in a window of its own. */
export const isInstalled = () => media("(display-mode: standalone)") || (navigator as { standalone?: boolean }).standalone === true
const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) // an iPad says it is a Mac

/** Before the app loads: the browser makes its offer to install once, early. */
export function startWebApp() {
  window.addEventListener("beforeinstallprompt", (event) => {
    if (!touchScreen()) return // on a computer the browser's own button is enough
    event.preventDefault()
    setOffer(event as InstallOffer)
  })
  window.addEventListener("appinstalled", () => setOffer(undefined))
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return
  navigator.serviceWorker.register("./sw.js").catch((error) => console.warn("web app worker:", error))
  // A notice was pressed with Zorel already open.
  navigator.serviceWorker.addEventListener("message", ({ data }) => {
    if (data?.type === "zorel.open" && typeof data.hash === "string") location.hash = data.hash
  })
}

export const onInstallOffer = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
/** How this device installs it: "ask" (a button does it), "share" (the person does it, from the Share menu), or no way. */
export const installWay = (): "ask" | "share" | undefined => (isInstalled() || !touchScreen() ? undefined : offer ? "ask" : isApple() ? "share" : undefined)
export async function install() {
  const asked = offer
  setOffer(undefined) // the browser takes one answer for each offer
  await asked?.prompt()
}

// ---- notices ----

/** The worker once it runs (a first visit is still starting it); undefined where there is none (development). */
const worker = async () => {
  if (!("serviceWorker" in navigator)) return undefined
  return (await navigator.serviceWorker.getRegistration()) && navigator.serviceWorker.ready
}
export const noticesAllowed = () => typeof Notification !== "undefined" && Notification.permission === "granted"

export interface PushDoor {
  key(): Promise<string>
  save(subscription: PushSubscriptionJSON | null): Promise<unknown>
}

const sameKey = (kept: ArrayBuffer | null | undefined, key: string) => !!kept && btoa(String.fromCharCode(...new Uint8Array(kept))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") === key

/** Tells the server where to reach this browser. It runs at each start too: the browser may have changed the address. */
export async function subscribe(door: PushDoor) {
  const push = (await worker())?.pushManager
  if (!push || !noticesAllowed()) return
  const key = await door.key()
  const kept = await push.getSubscription()
  const same = sameKey(kept?.options.applicationServerKey, key)
  if (kept && !same) await kept.unsubscribe() // another server's key, from before a reinstall
  await door.save((same ? kept! : await push.subscribe({ userVisibleOnly: true, applicationServerKey: key })).toJSON())
}

export async function turnNotices(on: boolean, door: PushDoor) {
  if (on) {
    if (typeof Notification === "undefined") throw new UnsupportedError("notifications")
    if ((await Notification.requestPermission()) !== "granted") throw new Error("notifications are blocked in this browser")
    return subscribe(door)
  }
  await (await (await worker())?.pushManager?.getSubscription())?.unsubscribe()
  await door.save(null)
}

export async function showNotice(title: string, body: string) {
  if (!noticesAllowed()) throw new Error("notifications are blocked in this browser")
  const registration = await worker()
  if (registration) await registration.showNotification(title, { body, icon: "brand/icon-192.png" }) // a phone shows none without the worker
  else new Notification(title, { body })
}

/** The number on the app's icon. */
export const setBadge = (waiting: number) => {
  if (isInstalled()) void navigator.setAppBadge?.(waiting).catch(() => {}) // iOS refuses it until notices are allowed
}
