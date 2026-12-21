import type { WebProfile } from "@zorel/contracts/routes"
import { t } from "@zorel/i18n"
import { SettingsGroup } from "@zorel/ui"
import { Loaded } from "../../components/loaded"
import { platform } from "../../platform"
import { useResource } from "../../state/resource"
import { ChangePassword } from "./change-password"
import { SetStack } from "./parts"
import { ProfilePhoto } from "./profile-photo"
import { ProfileUsage } from "./profile-usage"

export default function Profile() {
  const { state, reload, setData } = useResource(
    () => platform.call<WebProfile>("engine_request", { method: "GET", path: "/api/web/profile" }),
    [],
    "settings.profile"
  )

  return (
    <Loaded resource={state} reload={reload}>
      {(profile) => (
        <SetStack className="max-w-3xl">
          <ProfilePhoto profile={profile} onSaved={(photo) => setData({ ...profile, photo })} />
          <ProfileUsage usage={profile.usage} />
          <SettingsGroup title={t("settings.profile.security")}>
            <ChangePassword name={profile.name} />
          </SettingsGroup>
        </SetStack>
      )}
    </Loaded>
  )
}
