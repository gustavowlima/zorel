import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "@zorel/app/styles.css"
import { App, setPlatform } from "@zorel/app"
import { tauriPlatform } from "./platform-tauri"

setPlatform(tauriPlatform)

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
