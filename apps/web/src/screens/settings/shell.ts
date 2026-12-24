// What Settings asks of the Rust shell (src-tauri): things the page cannot do and the engine does not know. A command
// that is not there yet rejects, and the caller shows its failed state; nothing here touches the engine.
import { platform } from "../../platform"

const invoke = <T>(command: string, args?: Record<string, unknown>) => platform.call<T>(command, args)

export type UpdateAnswer = "latest" | "found" | "failed" | "unsupported" | "noFeed"
export interface NotifyPrefs {
  enabled: boolean
  sound: boolean
}
type ImportAnswer = { status: "staged"; projects: number; chats: number } | { status: "notAnExport" } | { status: "cancelled" }

export const shell = {
  appVersion: () => invoke<string>("app_version"),
  checkUpdates: () => invoke<UpdateAnswer>("check_updates"),
  /** Whether this build has a feed to update from ("ready"), known without asking it. */
  updateSource: () => invoke<"ready" | "unsupported" | "noFeed">("check_updates", { ask: false }),
  /** Closes Zorel, its engine too, and opens it again. */
  reopen: () => invoke<void>("quit_now", { again: true }),
  /** Whether Zorel opens at login (the system's login item). */
  opensAtLogin: () => invoke<boolean>("open_at_login_get"),
  /** Returns the state the system ended up in (false when it refused). */
  setOpensAtLogin: (on: boolean) => invoke<boolean>("open_at_login_set", { on }),
  setKeepAwake: (on: boolean) => invoke<void>("keep_awake_set", { on }),
  notifyPrefs: () => invoke<NotifyPrefs>("notify_prefs_get"),
  setNotifyPrefs: (prefs: NotifyPrefs) => invoke<void>("notify_prefs_set", { prefs }),
  sendTestNotice: (title: string, body: string) => invoke<void>("notify_test", { title, body }),
  playChime: () => invoke<void>("notify_chime"),
  /** Whether the system has a notification-settings page for Zorel (macOS and Windows do), and opening it. */
  hasNotifySettings: () => invoke<boolean>("notify_system_settings_available"),
  openNotifySettings: () => invoke<void>("notify_system_settings_open"),
  /** A web address in the person's browser (http and https only; the shell checks again). */
  openExternal: (url: string) => invoke<void>("open_external", { url }),
  /** The system's folder picker: the chosen path, or null when closed. */
  pickFolder: () => invoke<string | null>("pick_folder"),
  /** Saves the workspace as one file through the system's save dialog; false when the person cancelled. */
  exportWorkspace: () => invoke<boolean>("workspace_export"),
  /** Picks a workspace file and hands it to the engine to stage for the next start. */
  importWorkspace: () => invoke<ImportAnswer>("workspace_import"),
  /** Whether this computer is signed in to a team server (the Team section shows only then). */
  isTeamServer: () => invoke<boolean>("is_team_server"),
  /** An installed app's own icon as a data URL (null: none). */
  appIcon: (path: string) => invoke<string | null>("app_icon", { path })
}

/** Web addresses only: the same rule as the markdown links. */
export const isWebLink = (url: string): boolean => /^https?:\/\//i.test(url.trim())
