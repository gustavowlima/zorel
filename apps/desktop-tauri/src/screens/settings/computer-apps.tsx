// Computer apps (GPUI computer_apps.rs; parity 6.35-6.38): the apps on this computer an agent may use, each read only or
// read and use, through agent-desktop, which Zorel installs here (the engine downloads and checks it). On macOS the
// Accessibility permission is needed: until it is granted, a warning with the engine's guide. The chosen apps are rows; Add
// app opens the apps installed here (the open ones first and marked) with a search, and a name typed that is not listed
// can be added as it is. The apps are the agent's permissions: controlled (`apps`, `onChange`).
import { t } from "@zorel/i18n"
import { Button, Dialog, Field, IconButton, Note, Segmented, SettingRow, SettingsGroup } from "@zorel/ui"
import { AppWindow, Check, Plus, TriangleAlert, X } from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import { engine } from "../../engine.ts"
import { engineMessage } from "./cli.tsx"
import { picker as pickerOf, setLevel, toggleApp } from "./computer-rules.ts"
import { Failed, Loading } from "../../components/loaded"
import { logFailure } from "./parts.tsx"
import { shell } from "./shell.ts"
import type { AgentApp, DesktopStatus, InstalledApp } from "./types.ts"

type Loaded = { status: DesktopStatus; installed: InstalledApp[]; running: string[] }

/** What the screen reads at a load: the status, and (when it is installed) the apps and the open ones. */
async function fetchAll(): Promise<Loaded> {
  const status = await engine.settings.desktop()
  if (!(status.supported && status.installed)) return { status, installed: [], running: [] }
  const [installed, running] = await Promise.all([engine.settings.installedApps(), engine.settings.runningApps()])
  return { status, installed: [...installed], running: [...running] }
}

interface ComputerAppsProps {
  apps: readonly AgentApp[]
  onChange: (apps: AgentApp[]) => void
}

export function ComputerApps({ apps, onChange }: ComputerAppsProps) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)

  const load = useCallback(() => {
    setFailed(false)
    fetchAll().then(setLoaded).catch((e) => {
      console.error("computer apps: load", e)
      setFailed(true)
    })
  }, [])
  useEffect(load, [load])

  const install = async () => {
    setBusy(true)
    setError(null)
    try {
      const status = await engine.settings.installDesktop()
      setLoaded(await fetchAll().catch(() => ({ status, installed: [], running: [] })))
    } catch (e) {
      console.error("computer apps: install", e)
      setError(engineMessage(e) ?? t("computer.installFailed"))
    }
    setBusy(false)
  }
  const openPicker = () => {
    setPicking(true)
    // The open apps are read when the picker opens.
    engine.settings.runningApps().then((running) => setLoaded((l) => (l ? { ...l, running: [...running] } : l))).catch(logFailure("computer apps: running"))
  }
  const toggle = (name: string) => {
    const next = toggleApp(apps, name)
    if (next) onChange(next)
  }

  let body: React.ReactNode
  if (failed) body = <Failed onRetry={load} />
  else if (!loaded) body = <Loading />
  else if (!loaded.status.supported) body = <SettingRow lead={<AppWindow size={16} aria-hidden />} title={t("computer.unsupported")} />
  else if (!loaded.status.installed)
    body = (
      <SettingRow
        lead={<AppWindow size={16} aria-hidden />}
        title={t("computer.needs")}
        hint={t("computer.needsHint", { version: loaded.status.version })}
        control={
          <>
            <span className="zr-status-warn"><TriangleAlert size={14} aria-hidden /> {t("settings.computer.notInstalled")}</span>
            <Button variant="secondary" size="sm" isDisabled={busy} onPress={() => void install()}>{t("computer.install")}</Button>
          </>
        }
      />
    )
  else
    body = (
      <>
        {loaded.status.accessibility !== null && loaded.status.accessibility !== "granted" && (
          <SettingRow
            lead={<AppWindow size={16} aria-hidden />}
            title={t("computer.noPermission")}
            hint={loaded.status.suggestion ?? ""}
            tone="warning"
            control={<Button variant="secondary" size="sm" onPress={() => engine.settings.openDesktopGuide().catch(logFailure("computer apps: guide"))}>{t("computer.guide")}</Button>}
          />
        )}
        {apps.map((app) => (
          <AppRow key={app.name} app={app} path={loaded.installed.find((i) => i.name.toLowerCase() === app.name.toLowerCase())?.path ?? null} onLevel={(level) => onChange(setLevel(apps, app.name, level))} onRemove={() => toggle(app.name)} />
        ))}
        <div className="zr-set-row">
          <span className="zr-set-hint zr-grow">{apps.length === 0 ? t("computer.none") : t("computer.chosen", { count: apps.length })}</span>
          <Button variant="secondary" size="sm" onPress={openPicker}><Plus size={14} aria-hidden />{t("computer.add")}</Button>
        </div>
      </>
    )

  return (
    <>
      <SettingsGroup title={t("computer.title")}>
        <p className="zr-note">{t("computer.intro")}</p>
        {body}
      </SettingsGroup>
      {error && <Note tone="danger">{error}</Note>}
      <Dialog title={t("computer.add")} isOpen={picking} onClose={() => setPicking(false)} width={480}>
        <AppPicker loaded={loaded} apps={apps} onToggle={toggle} />
        <div className="zr-dialog-actions"><Button variant="ghost" onPress={() => setPicking(false)}>{t("common.close")}</Button></div>
      </Dialog>
    </>
  )
}

/** The app's own icon (parity 6.38) from the shell; an app without one draws the plain icon. */
function AppIcon({ path }: { path: string | null }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    if (!path) return
    let live = true
    shell.appIcon(path).then((url) => live && setSrc(url)).catch(logFailure("computer apps: icon"))
    return () => {
      live = false
    }
  }, [path])
  return src ? <img className="zr-app-icon" src={src} alt="" /> : <AppWindow size={16} aria-hidden />
}

function AppRow({ app, path, onLevel, onRemove }: { app: AgentApp; path: string | null; onLevel: (level: AgentApp["level"]) => void; onRemove: () => void }) {
  return (
    <SettingRow
      lead={<AppIcon path={path} />}
      title={app.name}
      control={
        <>
          <Segmented label={app.name} value={app.level} options={[{ id: "read", label: t("computer.read") }, { id: "use", label: t("computer.use") }]} onChange={(id) => onLevel(id as AgentApp["level"])} />
          <IconButton icon={X} label={t("computer.remove", { name: app.name })} onPress={onRemove} />
        </>
      }
    />
  )
}

function AppPicker({ loaded, apps, onToggle }: { loaded: Loaded | null; apps: readonly AgentApp[]; onToggle: (name: string) => void }) {
  const [query, setQuery] = useState("")
  const { rows, typed } = pickerOf(loaded?.running ?? [], (loaded?.installed ?? []).map((a) => a.name), apps, query)
  return (
    <div className="zr-picker">
      <Field label={t("computer.search")} placeholder={t("computer.search")} value={query} onChange={setQuery} autoFocus />
      <ul className="zr-picker-list" aria-label={t("computer.title")}>
        {rows.map((row) => (
          <li key={row.name}>
            <button type="button" className="zr-picker-row" aria-pressed={row.chosen} onClick={() => onToggle(row.name)}>
              <span className="zr-picker-name">{row.name}</span>
              {row.open && <span className="zr-tag">{t("computer.open")}</span>}
              {row.chosen && <Check size={14} aria-hidden />}
            </button>
          </li>
        ))}
        {typed && (
          <li>
            <button type="button" className="zr-picker-row" onClick={() => onToggle(typed)}>{t("computer.addTyped", { name: typed })}</button>
          </li>
        )}
        {rows.length === 0 && !typed && <li className="zr-set-hint">{t("computer.noApps")}</li>}
      </ul>
    </div>
  )
}
