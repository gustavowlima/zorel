// How an icon id becomes the name of its component. Shared by the build, the map and the codemod (no imports: the build runs before names.ts exists).
/** ids whose PascalCase would shadow a browser global when imported (`Error`, `Image`, `File`): their component gets the suffix `Icon` */
export const GLOBAL_CLASH = new Set(["error", "document", "image", "file", "text", "comment", "history"])

export const pascal = (id: string) => `${id.split("-").map((p) => p[0]!.toUpperCase() + p.slice(1)).join("")}${GLOBAL_CLASH.has(id) ? "Icon" : ""}`
