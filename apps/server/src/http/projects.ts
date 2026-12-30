import { folderAllowed, FolderRoots, listFolders, sameFolder } from "#server/workspace/folders"
import { Api, isTeammate, WorkspaceInvalid } from "@zorel/contracts"
import { Effect, type FileSystem } from "effect"
import type { ChildProcessSpawner } from "effect/process"
import { HttpApiBuilder } from "effect/http-api"
import { DataDir } from "#server/storage/data-dir"
import { Store } from "../db"
import { cloneRepo, cloneTarget } from "#server/git/clone"
import { makeGitHub } from "#server/git/github"
import { Git } from "#server/git/git"
import { Actor } from "#server/access/access"
import { Actions, Audit, changed } from "#server/access/audit"
import { forgetConnector, Secrets } from "../secrets"
import { Tools } from "#server/connectors/tools"
import { notFound, seen } from "./route-helpers"
import { Workspace } from "#server/workspace/workspace"
import { projectFor } from "#server/memory/chat"
import { found } from "./shared"

export const Projects = HttpApiBuilder.group(Api, "projects", (h) =>
  Effect.gen(function* () {
    const store = yield* Store
    const { hub } = yield* Tools
    const secrets = yield* Secrets
    const workspace = yield* Workspace
    const audit = yield* Audit
    const github = yield* makeGitHub
    const git = yield* Git
    // A folder is stored only after the Workspace accepts it (absolute, real, a directory, not root/home/data).
    const withPath = <T extends { path?: string | null | undefined }>(input: T) =>
      input.path ? Effect.map(workspace.validate(input.path), (path) => ({ ...input, path })) : Effect.succeed(input)
    const dataDir = yield* DataDir
    const platform = yield* Effect.context<ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem>()
    // A team server (QA C1): a project's folder, picked or cloned into, is an admin's choice and lies inside the roots
    // the folder picker lists (folders.ts), judged by its real path; else its agents would read and write wherever a
    // member pointed them (~/.ssh, /etc). Checked before anything is cloned. Sending the folder it already has (the
    // desktop's settings send it with a new name) isn't a choice. Locally (one person, their own computer): no limit.
    const folderChoice = (input: { path?: string | null | undefined; repository?: string | null | undefined }, current?: string | null) =>
      Effect.gen(function* () {
        const limit = yield* FolderRoots
        const target = input.repository ? cloneTarget(input.path, input.repository) : input.path
        if (!limit || !target) return
        if (!input.repository && current && sameFolder(target, current)) return
        const forbidden = new WorkspaceInvalid({ reason: "forbidden" })
        if ((yield* Actor).role === "member") return yield* forbidden
        if (!folderAllowed({ ...limit, hide: [...(limit.hide ?? []), dataDir] }, target)) return yield* forbidden
      })
    return h
      .handle("list", () => Effect.flatMap(seen, (v) => Effect.map(store.projects(), (all) => all.filter((p) => v.project(p.id)))))
      // The subfolders of one folder, to pick a project's folder (names and paths only).
      .handle("folders", ({ query }) =>
        Effect.gen(function* () {
          const limit = yield* FolderRoots // a team server: only inside its roots, never into Zorel's data
          return yield* Effect.try({
            try: () => listFolders(query.dir, undefined, limit && { ...limit, hide: [...(limit.hide ?? []), dataDir] }),
            catch: (e) => (e instanceof WorkspaceInvalid ? e : new WorkspaceInvalid({ reason: "forbidden" }))
          })
        })
      )
      .handle("create", ({ payload }) =>
        Effect.gen(function* () {
          yield* folderChoice(payload)
          const make = (input: typeof payload) =>
            Effect.flatMap(withPath(input), store.createProject).pipe(Effect.tap((p) => audit.record(Actions.projectCreated, { target: p, after: { name: p.name, path: p.path } })))
          if (!payload.repository) return yield* Effect.uninterruptible(make(payload))
          // With a repository: cloned first (clone.ts limits what it may reach), and the clone is the project's folder.
          // Who leaves while it clones gives it up: nothing stays on the disk, and asking again works.
          const opts = { server: process.env.ZOREL_SERVER === "1", dataDir }
          const repository = payload.repository
          return yield* github.as(null, Effect.succeed(repository), (env) =>
            Effect.flatMap(github.settings(env, repository), (config) => cloneRepo(repository, cloneTarget(payload.path, repository), { ...opts, env, config }, (path) => make({ ...payload, path })))
          ).pipe(Effect.provide(platform))
        })
      )
      .handle("update", ({ params, payload }) =>
        Effect.gen(function* () {
          const before = yield* store.project(params.id)
          // Its crew (spec 041): any teammate can be added; a team must be global or this project's.
          const agents = yield* store.agents()
          if (!(payload.agentIds ?? []).every((id) => agents.some((a) => a.id === id && isTeammate(a)))) return yield* notFound()
          const teams = yield* store.teams()
          if (!(payload.teamIds ?? []).every((id) => teams.some((t) => t.id === id && (t.projectId === null || t.projectId === params.id)))) return yield* notFound()
          yield* folderChoice(payload, before?.path)
          const after = yield* Effect.flatMap(withPath(payload), (p) => found(store.updateProject(params.id, p)))
          if (before) yield* audit.record(Actions.projectUpdated, { target: after, ...changed(before, after, ["name", "brief", "path", "agentIds", "teamIds", "sharedBrowser", "color"]) })
          return after
        })
      )
      .handle("repositories", () => github.repositories)
      .handle("repository", ({ params }) =>
        Effect.gen(function* () {
          const project = yield* store.project(params.id)
          if (!project) return yield* notFound()
          return { url: project.path ? yield* git.repository(project.path) : null }
        })
      )
      .handle("files", ({ params, query }) =>
        Effect.gen(function* () {
          const project = yield* store.project(params.id)
          if (!project) return yield* notFound()
          // Marks are relative to the chat's first checkpoint: what this conversation changed.
          const since = query.chatId ? yield* store.firstTree(query.chatId) : null
          const chat = query.chatId ? yield* store.chat(query.chatId) : undefined
          return yield* workspace.files((chat ? projectFor(chat, project) : project)!, since ?? null)
        })
      )
      .handle("remove", ({ params }) =>
        Effect.gen(function* () {
          const servers = (yield* store.unscopedMcpServers()).filter((s) => s.projectId === params.id)
          const project = yield* store.project(params.id)
          yield* Effect.forEach(servers, (s) => forgetConnector(secrets, s.id), { discard: true })
          yield* store.removeProject(params.id)
          yield* Effect.forEach(servers, (s) => hub.close(s.id), { concurrency: "unbounded", discard: true }) // once they're gone, so no turn connects to them again
          if (project) yield* audit.record(Actions.projectDeleted, { target: project })
        }).pipe(Effect.uninterruptible)
      )
      .handle("reorder", ({ payload }) => Effect.flatMap(seen, (v) => store.reorderProjects(payload.ids.filter(v.project))))
  })
)
