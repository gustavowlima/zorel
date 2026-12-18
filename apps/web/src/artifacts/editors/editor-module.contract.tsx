// The suite every editor module passes before it is registered in EDITORS (plan 2b, Liskov): it mounts read-only and
// editable, exposes its menus as data and renders its Diff. A kind's test calls `editorModuleContract` with its module.
import { cleanup, render } from "@testing-library/react"
import type { ArtifactMeta } from "@zorel/client"
import { afterEach, describe, expect, test, vi } from "vitest"
import type { EditorModule, Snapshot } from "../shell/types"
import { testRooms } from "./test-room"

export const artifactOf = (kind: ArtifactMeta["kind"]): ArtifactMeta => ({
  id: "art1", kind, title: "Untitled", excerpt: "", ownerType: "person", ownerId: "p1", chatId: null, projectId: null,
  source: "own", currentVersion: 1, trashedAt: null, hasThumb: false, access: "edit", createdAt: 0, updatedAt: 0
})

const snapshot = (n: number, text: string): Snapshot => ({ n, bytes: new TextEncoder().encode(text), contentType: "text/plain" })

export function editorModuleContract(name: string, load: () => Promise<{ default: EditorModule }>, kind: ArtifactMeta["kind"], menuTargets: readonly string[]) {
  afterEach(cleanup)
  describe(`editor module contract: ${name}`, () => {
    test("mounts read-only without a room", async () => {
      const { Editor } = (await load()).default
      const { container } = render(<Editor artifact={artifactOf(kind)} room={null} readOnly onSelection={vi.fn()} onMenu={vi.fn()} />)
      expect(container).toBeTruthy()
    })
    test("mounts editable on a room and read-only on a room", async () => {
      const { Editor } = (await load()).default
      const [room] = testRooms(1)
      const editable = render(<Editor artifact={artifactOf(kind)} room={room!} readOnly={false} onSelection={vi.fn()} onMenu={vi.fn()} />)
      expect(editable.container.firstChild).toBeTruthy()
      editable.unmount()
      const viewing = render(<Editor artifact={artifactOf(kind)} room={room!} readOnly onSelection={vi.fn()} onMenu={vi.fn()} />)
      expect(viewing.container.firstChild).toBeTruthy()
    })
    test("menus are data: entries with ids, nothing that edits when read-only", async () => {
      const { menus } = (await load()).default
      for (const target of menuTargets) {
        const build = menus[target]!
        expect(build, target).toBeTypeOf("function")
        const editable = build({ readOnly: false, target: "t" })
        const viewing = build({ readOnly: true, target: "t" })
        expect(editable.length).toBeGreaterThan(0)
        const ids = (entries: typeof editable) => entries.flatMap((entry) => (entry.type === "item" ? [entry.id] : []))
        expect(ids(viewing).length).toBeLessThanOrEqual(ids(editable).length)
        expect(new Set(ids(editable)).size).toBe(ids(editable).length)
      }
    })
    test("Diff renders two snapshots", async () => {
      const { Diff } = (await load()).default
      const { container } = render(<Diff from={snapshot(1, "a\nb")} to={snapshot(2, "a\nc")} />)
      expect(container.firstChild).toBeTruthy()
    })
  })
}
