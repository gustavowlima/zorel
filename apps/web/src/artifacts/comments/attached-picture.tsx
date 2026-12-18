// A picture attached to a comment: loaded through the shell like any artifact's bytes, shown small and inside the card.
import { artifactBytesPath } from "@zorel/client"
import { useBlobUrl } from "../../components/viewers/use-blob-url"
import { platform } from "../../platform"
import { toBytes } from "../../platform/bytes"

export function AttachedPicture({ id }: { id: string }) {
  const { state } = useBlobUrl({
    key: id,
    name: id,
    mime: "image/*",
    bytes: async () => toBytes(await platform.call<ArrayBuffer | number[]>("engine_download", { path: artifactBytesPath(id) })).buffer as ArrayBuffer
  })
  if (state.kind !== "ready") return <div className="h-20 w-32 rounded-tag bg-control" aria-hidden />
  return <img src={state.data} alt="" className="max-h-40 max-w-full self-start rounded-tag border border-border object-contain" />
}
