// A picture in a message: a thumbnail that opens the viewer full screen. A message from the chat loads its bytes once
// (attachmentPicture, through the relay or the server); a message still going out shows the local file just picked.
import { t } from "@zorel/i18n"
import { useEffect, useState } from "react"
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from "react-native"
import { PictureViewer } from "./picture-viewer.tsx"
import type { Device } from "./pairing.ts"
import { attachmentPicture } from "./server.ts"
import { T } from "./ui-text.tsx"
import { color, radius, size, space } from "./theme.ts"

// A file a message names: from the server it has an id and a mime; a file still going out has its local uri.
export type ShownFile = { readonly id?: string | undefined; readonly name: string; readonly mime?: string | undefined; readonly uri?: string | undefined }

// The bytes of a picture, read once per server and id: a thumbnail that scrolls away and back does not fetch again.
// Bounded, because a data URI can be large: the oldest read goes first. A failed read is dropped so the next try reads again.
const CACHE_LIMIT = 40
const pictures = new Map<string, Promise<string>>()

function cachedPicture(device: Device, id: string): Promise<string> {
  const key = `${device.server}|${id}`
  const hit = pictures.get(key)
  if (hit) return hit
  const read = attachmentPicture(device, id)
  pictures.set(key, read)
  const oldest = pictures.keys().next().value
  if (pictures.size > CACHE_LIMIT && oldest !== undefined) pictures.delete(oldest)
  read.catch(() => {
    if (pictures.get(key) === read) pictures.delete(key)
  })
  return read
}

export function PictureThumb({ file, device }: { file: ShownFile; device: Device | undefined }) {
  const [src, setSrc] = useState<string | undefined>(file.uri)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (file.uri || !device || !file.id) return
    let alive = true
    cachedPicture(device, file.id).then(
      (uri) => alive && setSrc(uri),
      () => alive && setFailed(true)
    )
    return () => {
      alive = false
    }
  }, [device, file.id, file.uri])

  if (failed) {
    return (
      <View style={styles.frame}>
        <T kind="small" tone="muted" numberOfLines={2} style={styles.center}>
          {t("mobile.box.pictureFailed")}
        </T>
      </View>
    )
  }
  if (!src) {
    return (
      <View style={styles.frame}>
        <ActivityIndicator color={color.accentText} />
      </View>
    )
  }
  return (
    <>
      <Pressable accessibilityRole="imagebutton" accessibilityLabel={t("mobile.box.picture", { name: file.name })} accessibilityHint={t("mobile.box.openPicture", { name: file.name })} onPress={() => setOpen(true)} style={styles.frame}>
        <Image source={{ uri: src }} style={styles.image} resizeMode="cover" />
      </Pressable>
      {open && <PictureViewer uri={src} name={file.name} onClose={() => setOpen(false)} />}
    </>
  )
}

const styles = StyleSheet.create({
  frame: { width: size.picture, height: size.picture, borderRadius: radius.bubble, overflow: "hidden", backgroundColor: color.surface, alignItems: "center", justifyContent: "center", padding: space.m },
  image: { width: "100%", height: "100%" },
  center: { textAlign: "center" }
})
