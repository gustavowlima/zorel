// The New project dialog's rules: what the name follows, which repositories the list shows, and what is sent.

/** The folder a repository suggests ("app" from https://github.com/me/app.git), as the engine names it (clone.ts). */
export function repoName(url: string): string | undefined {
  const last = url.trim().split(/[?#]/)[0]?.replace(/\/+$/, "").split(/[/:]/).pop() ?? ""
  const name = (last.endsWith(".git") ? last.slice(0, -4) : last).trim()
  return name === "" ? undefined : name
}

/** Whether the text is a repository's address, not a search in the list. */
export const isAddress = (text: string): boolean => /:\/\/|^[\w.-]+@[\w.-]+:/.test(text.trim())

/** What the name follows: the repository's name, else the folder's; nothing while a search is being typed. */
export function suggestedName(folder: string, repo: string): string {
  if (repo.trim() !== "") return isAddress(repo) ? (repoName(repo) ?? "") : ""
  return folder.trim().replace(/[/\\]+$/, "").split(/[/\\]/).pop() ?? ""
}

/** Whether the name takes `suggested` now: not once the person typed one, and not when it already shows it. */
export const follows = (form: { named: boolean; applied: string }, suggested: string) => !form.named && form.applied !== suggested

/** The repositories whose name holds what was typed; none once an address is in the field. */
export const matching = <R extends { name: string }>(all: readonly R[], typed: string): readonly R[] =>
  isAddress(typed) ? [] : all.filter((r) => r.name.toLowerCase().includes(typed.trim().toLowerCase()))

/** The request for the engine, or the key of what is missing (the dialog says it in words). With both, the repository is cloned into the folder. */
export function projectRequest(f: { name: string; repo: string; folder: string }): { body: { name: string; brief: string; path: string | null; repository?: string } } | { missing: "name" | "repository" } {
  const [name, repo, folder] = [f.name.trim(), f.repo.trim(), f.folder.trim()]
  if (repo !== "" && !isAddress(repo)) return { missing: "repository" }
  if (name === "") return { missing: "name" }
  return { body: { name, brief: "", path: folder === "" ? null : folder, ...(repo !== "" && { repository: repo }) } }
}
