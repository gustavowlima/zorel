// The pictures a chat's folder can show on the phone: raster types only. An SVG or a page can run script, so neither is
// sent as a picture, and the phone doesn't offer them.
export const PICTURE_TYPES: Readonly<Record<string, string>> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp" }

// The picture type of a path, by its extension in any case; undefined when it isn't a picture type. A dotfile has no
// extension (".png" is a name), as in node's path.extname.
export const pictureTypeOf = (path: string): string | undefined => {
  const name = path.slice(path.lastIndexOf("/") + 1)
  const dot = name.lastIndexOf(".")
  return dot > 0 ? PICTURE_TYPES[name.slice(dot).toLowerCase()] : undefined
}
