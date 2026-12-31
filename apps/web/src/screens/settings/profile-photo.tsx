import { PROFILE_PHOTO_SIZE, type WebProfile } from "@zorel/client"
import { t, type MessageKey } from "@zorel/i18n"
import { Pencil } from "@zorel/icons"
import { Button, IconButton, PersonAvatar } from "@zorel/ui"
import { useRef, useState } from "react"
import { errorBody } from "../../state/error-body"
import { platform } from "../../platform"

const FORMATS = ["image/jpeg", "image/png", "image/webp"]
const MAX_SOURCE_BYTES = 10 * 1024 * 1024

async function squarePhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = PROFILE_PHOTO_SIZE
    const context = canvas.getContext("2d")
    if (!context) throw new Error("Cannot resize profile photo")
    const size = Math.min(bitmap.width, bitmap.height)
    context.drawImage(bitmap, (bitmap.width - size) / 2, (bitmap.height - size) / 2, size, size, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL("image/png")
  } finally {
    bitmap.close()
  }
}

export function ProfilePhoto({ profile, onSaved }: { profile: WebProfile; onSaved: (photo: string | null) => void }) {
  const picker = useRef<HTMLInputElement>(null)
  const { photo } = profile
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<MessageKey>()
  const [saved, setSaved] = useState<"added" | "removed">()

  async function save(file: File | null) {
    if (busy) return
    setSaved(undefined)
    setError(undefined)
    if (file && (!FORMATS.includes(file.type) || !file.size || file.size > MAX_SOURCE_BYTES)) {
      setError("settings.profile.photoInvalid")
      return
    }
    setBusy(true)
    try {
      const prepared = file ? await squarePhoto(file).catch(() => undefined) : null
      if (prepared === undefined) {
        setError("settings.profile.photoInvalid")
        return
      }
      const updated = await platform.call<{ photo: string | null }>("engine_request", {
        method: "PUT", path: "/api/web/profile/photo", body: { photo: prepared }
      })
      onSaved(updated.photo)
      setSaved(updated.photo ? "added" : "removed")
    } catch (failure) {
      const code = errorBody(failure)?.error
      setError(code === "invalid_photo" ? "settings.profile.photoInvalid"
        : code === "signed_out" ? "settings.profile.photoSignedOut"
        : "settings.profile.photoFailed")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div data-anchor={t("settings.profile.changePhoto")} className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <input ref={picker} type="file" accept={FORMATS.join(",")} aria-label={t("settings.profile.changePhoto")} hidden onChange={(event) => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ""
        if (file) void save(file)
      }} />
      <div className="group relative">
        {photo
          ? <img src={photo} alt="" className="size-16 rounded-full object-cover" />
          : <PersonAvatar name={profile.name} size={64} />}
        <IconButton icon={Pencil} label={t(photo ? "settings.profile.changePhoto" : "settings.profile.addPhoto")} variant="secondary" size="sm" isDisabled={busy}
          className="absolute -right-1.5 -bottom-1.5 rounded-full border border-border bg-bg-float! opacity-0 transition-opacity duration-(--dur-fast) ease-out group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100" onPress={() => picker.current?.click()} />
      </div>
      <div className="min-w-0 flex-1">
        <h2 className="m-0 text-title leading-title font-semibold wrap-anywhere">{profile.name}</h2>
        <p className="m-0 mt-0.5 text-small leading-small text-fg-muted">{t(`people.roles.${profile.role}`)}</p>
      </div>
      {photo && <Button variant="ghost" size="sm" isDisabled={busy} onPress={() => void save(null)}>{t("settings.profile.removePhoto")}</Button>}
      {error && <p role="alert" className="m-0 basis-full text-small text-danger">{t(error)}</p>}
      <span role="status" className="basis-full text-small text-fg-muted empty:hidden">
        {busy ? t("auth.ui.working") : saved ? t(saved === "added" ? "settings.profile.photoSaved" : "settings.profile.photoRemoved") : ""}
      </span>
    </div>
  )
}
