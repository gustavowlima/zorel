// The browser's entry (spec 036 D10, spec 037): the same app, with the browser's platform. The engine serves this build
// (ZOREL_WEB_DIR) and answers on the same origin; a 401 sends the page to the engine's /login.
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "@zorel/app/styles.css"
import { App, createWebPlatform, setPlatform } from "@zorel/app"

setPlatform(createWebPlatform())

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
