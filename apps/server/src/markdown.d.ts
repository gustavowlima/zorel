// Markdown read as text (`import x from "./f.md" with { type: "text" }`): Bun inlines it, also in the bundle.
declare module "*.md" {
  const text: string
  export default text
}
