// The diff of version `n` against the one before it (the first version diffs against nothing), drawn by the kind's editor
// module. It lives in the history drawer's diff slot.
import type { ArtifactMeta, ArtifactVersion, EditableKind } from "@zorel/client"
import { CenterSpinner } from "@zorel/ui"
import { Failed } from "../../components/loaded"
import { useResource } from "../../state/resource"
import { EDITORS } from "../editors/registry"
import { artifactBytes } from "./bytes"
import { m } from "./messages"
import type { Snapshot } from "./types"

const snapshotOf = async (id: string, v: ArtifactVersion): Promise<Snapshot> => ({ n: v.n, bytes: new Uint8Array(await artifactBytes(id, v.n)), contentType: v.contentType })

export function VersionDiff({ artifact, versions, n }: { artifact: ArtifactMeta; versions: readonly ArtifactVersion[]; n: number }) {
  const { state, reload } = useResource(async () => {
    const to = versions.find((v) => v.n === n)
    if (!to) throw new Error(m("editorFailed"))
    const module = (await EDITORS[artifact.kind as EditableKind]()).default
    const before = [...versions].filter((v) => v.n < n).sort((a, b) => b.n - a.n)[0]
    const from = before ? await snapshotOf(artifact.id, before) : { n: 0, bytes: new Uint8Array(), contentType: to.contentType }
    return { module, from, to: await snapshotOf(artifact.id, to) }
  })
  if (state.kind === "loading") return <CenterSpinner label={m("loading")} />
  if (state.kind === "failed") return <Failed onRetry={reload} detail={state.message} />
  const Diff = state.data.module.Diff
  return <Diff from={state.data.from} to={state.data.to} />
}
