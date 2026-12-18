import { Schema } from "effect"

// The pictures a chat's folder can show on the phone: raster types only. An SVG or a page can run script, so neither is
// sent as a picture, and the phone doesn't offer them.
export const PICTURE_TYPES: Readonly<Record<string, string>> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".bmp": "image/bmp", ".avif": "image/avif" }

// The picture type of a path, by its extension in any case; undefined when it isn't a picture type. A dotfile has no
// extension (".png" is a name), as in node's path.extname.
export const pictureTypeOf = (path: string): string | undefined => {
  const name = path.slice(path.lastIndexOf("/") + 1)
  const dot = name.lastIndexOf(".")
  return dot > 0 ? PICTURE_TYPES[name.slice(dot).toLowerCase()] : undefined
}

// A spreadsheet file read for viewing (csv, xlsx; spec 043 §2): what the server sends, parsed there with caps, so the
// page never loads a spreadsheet parser. Cells arrive formatted as text (dates and numbers by the cell's format).
export const SHEET_LIMITS = { rows: 2000, cols: 100, tabs: 10 } as const
export const SheetPreview = Schema.Struct({
  tabs: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      rows: Schema.Array(Schema.Array(Schema.String)),
      /** More rows or columns existed than the caps let through. */
      truncatedRows: Schema.Boolean,
      truncatedCols: Schema.Boolean
    })
  ),
  /** More tabs existed than the cap let through. */
  truncatedTabs: Schema.Boolean
}).annotate({ identifier: "SheetPreview" })
export type SheetPreview = typeof SheetPreview.Type
