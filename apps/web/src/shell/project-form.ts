// The New project dialog's rules (GPUI sidebar_actions.rs): where the files live, what the name follows, and what is sent.
export type Where = "none" | "folder" | "repo"

/** The folder a repository suggests ("app" from https://github.com/me/app.git), as the engine names it (clone.ts). */
export function repoName(url: string): string | undefined {
  const last = url.trim().split(/[?#]/)[0]?.replace(/\/+$/, "").split(/[/:]/).pop() ?? ""
  const name = (last.endsWith(".git") ? last.slice(0, -4) : last).trim()
  return name === "" ? undefined : name
}

/** What the name follows: the folder's name for a folder, the repository's for a clone, nothing without a folder. */
export function suggestedName(where: Where, folder: string, repo: string): string {
  if (where === "folder") return folder.trim().replace(/[/\\]+$/, "").split(/[/\\]/).pop() ?? ""
  if (where === "repo") return repoName(repo) ?? ""
  return ""
}

/** Whether the name takes `suggested` now: not once the person typed one, and not when it already shows it. */
export const follows = (form: { named: boolean; applied: string }, suggested: string) => !form.named && form.applied !== suggested

interface ProjectFields {
  where: Where
  name: string
  folder: string
  repo: string
  cloneInto: string
}

/** The request for the engine, or the key of what is missing (the dialog says it in words). */
export function projectRequest(f: ProjectFields): { body: { name: string; brief: string; path: string | null; repository?: string } } | { missing: "name" | "folder" | "repository" } {
  const name = f.name.trim()
  if (name === "") return { missing: "name" }
  const [folder, repo, into] = [f.folder.trim(), f.repo.trim(), f.cloneInto.trim()]
  if (f.where === "folder") return folder === "" ? { missing: "folder" } : { body: { name, brief: "", path: folder } }
  if (f.where === "repo") return repo === "" ? { missing: "repository" } : { body: { name, brief: "", path: into === "" ? null : into, repository: repo } }
  return { body: { name, brief: "", path: null } }
}
