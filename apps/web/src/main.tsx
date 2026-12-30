import { startWebApp } from "./platform/web-app"
import { kindOfPath } from "./screens/auth/forms"

const RETRY_KEY = "zorel.startup-reload"

function reloadDevModule(error: unknown): boolean {
  if (!import.meta.env.DEV || !(error instanceof TypeError) ||
      !/dynamically imported module|importing a module script|dynamic import/i.test(error.message)) return false
  try {
    if (sessionStorage.getItem(RETRY_KEY) === "1") return false
    sessionStorage.setItem(RETRY_KEY, "1")
  } catch {
    return false
  }
  location.reload()
  return true
}

if (!("__TAURI_INTERNALS__" in window)) startWebApp()

async function open() {
  const root = document.getElementById("root")!
  const auth = kindOfPath(location.pathname)
  if (auth) {
    const { renderAuth } = await import("./start-auth")
    renderAuth(root, auth)
    return
  }

  if (location.pathname === "/shared") {
    const { renderShared } = await import("./start-shared")
    renderShared(root)
    return
  }

  // The browser can reach the sign-in page before fetching the workspace's modules.
  if (!("__TAURI_INTERNALS__" in window)) {
    const session = await fetch("/api/web/session", {
      credentials: "same-origin", redirect: "error", signal: AbortSignal.timeout(2000)
    }).catch(() => undefined)
    if (session?.status === 401) {
      location.replace("/login")
      return
    }
  }

  const { renderApp } = await import("./start-app")
  await renderApp(root)
}

void open().then(() => {
  if (import.meta.env.DEV) {
    try { sessionStorage.removeItem(RETRY_KEY) } catch { /* Storage may be disabled. */ }
  }
}).catch((error: unknown) => {
  if (reloadDevModule(error)) return
  console.error("Zorel startup:", error)
  document.getElementById("startup")?.setAttribute("data-failed", "")
  document.getElementById("startup-status")?.setAttribute("hidden", "")
  const failure = document.getElementById("startup-error")
  const retry = document.getElementById("startup-retry")
  if (failure && retry) {
    if (!navigator.language.toLowerCase().startsWith("pt")) {
      const message = failure.querySelector("p")
      if (message) message.textContent = "Could not open Zorel."
      retry.textContent = "Reload"
    }
    failure.removeAttribute("hidden")
    retry.addEventListener("click", () => {
      try { sessionStorage.removeItem(RETRY_KEY) } catch { /* Storage may be disabled. */ }
      location.reload()
    })
  }
})
