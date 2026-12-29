// Settings sections, part B (spec 036 phase 2): the shell lists these after part A's. `labelKey` is a key of the
// shared catalog; `onlyOnTeamServer` sections the shell shows only when connected to a team server (GPUI: Section::Team).
import type { MessageKey } from "@zorel/i18n"
import type { ComponentType } from "react"
import type { Feature } from "../../../platform"
import Backups from "./backups"
import Channels from "./channels"
import Connectors from "./connectors"
import Devices from "./devices"
import Phone from "./phone"
import Places from "./places"
import Programs from "./programs"
import { m as programs } from "./programs-messages"
import Processes from "./processes"
import Skills from "./skills"
import Team from "./team"
import Vault from "./vault"

interface SectionB {
  id: string
  /** A key of the shared catalog, or the section's own text. */
  labelKey: MessageKey | (() => string)
  Component: ComponentType
  /** Shown only when this computer is signed in to a team server. */
  onlyOnTeamServer?: boolean
  /** Not in the settings menu: the shell embeds the component in another section (Backups lives in General). */
  embedded?: boolean
  /** Shown only where the platform can do this (a browser cannot add places, which need the keychain). */
  needs?: Feature
}

export const sectionsB: SectionB[] = [
  { id: "team", labelKey: "settings.team", Component: Team, onlyOnTeamServer: true },
  { id: "devices", labelKey: "settings.devices", Component: Devices, onlyOnTeamServer: true },
  { id: "phone", labelKey: "settings.phone.title", Component: Phone, needs: "phoneLink" },
  { id: "connectors", labelKey: "settings.mcp", Component: Connectors },
  { id: "mcp", labelKey: () => programs("title"), Component: Programs, onlyOnTeamServer: true },
  { id: "vault", labelKey: "vault.title", Component: Vault },
  { id: "skills", labelKey: "settings.skills", Component: Skills },
  { id: "processes", labelKey: "settings.processes", Component: Processes },
  { id: "channels", labelKey: "settings.channels", Component: Channels },
  { id: "places", labelKey: "servers.title", Component: Places, needs: "places" },
  { id: "backups", labelKey: "failover.title", Component: Backups, embedded: true }
]

export { Backups as BackupsGroup }
