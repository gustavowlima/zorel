// Settings › Team: who may do what (the server checks every rule again: team-routes.ts, devices.ts). Ported from team.rs.
import { t } from "@zorel/i18n"
import type { DeviceRow, TeamView } from "../types"

const ROLES = ["member", "admin", "owner"] as const
export type Role = (typeof ROLES)[number]

/** A member's role is stored as a list ("owner,admin"); the first is the one that counts. */
export const roleOf = (stored: string): string => stored.split(",")[0] || "member"

/** Admins (and owners) manage people. */
export const isAdmin = (myRole: string): boolean => myRole !== "member"

/** The roles one may give: only an owner makes owners. */
export const rolesFor = (myRole: string): Role[] => ROLES.filter((r) => r !== "owner" || myRole === "owner")

/** Whether I may change or remove this member: an admin, not myself, and an owner's only by an owner. */
export const mayManage = (myRole: string, me: string, member: { userId: string; role: string }): boolean =>
  isAdmin(myRole) && member.userId !== me && (roleOf(member.role) !== "owner" || myRole === "owner")

/** A browser's name as the server makes it from the User-Agent ("Chrome on Linux", or "Browser"), in the person's language; a name someone typed stays as it is. */
export function deviceName(name: string): string {
  if (name === "Browser") return t("people.browser")
  const made = /^(Edge|Opera|Firefox|Chrome|Safari) on (Android|iOS|Windows|macOS|Linux)$/.exec(name)
  return made ? t("people.browserOn", { app: made[1]!, os: made[2]! }) : name
}

/** A device's hint: whose it is when not mine, and "this computer" for this one. */
export function deviceHint(device: DeviceRow, team: Pick<TeamView, "me" | "members">, thisDevice: string | null, thisComputer: string): string {
  const owner = device.personId ?? ""
  const name = team.members.find((m) => m.userId === owner)?.name ?? ""
  return [owner !== team.me.id ? name : undefined, device.id === thisDevice ? thisComputer : undefined].filter((x): x is string => !!x).join(" · ")
}
