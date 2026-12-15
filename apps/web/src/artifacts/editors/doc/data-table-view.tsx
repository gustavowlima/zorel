// How the `dataTable` block draws in the document: the table artifact inline (data-table/data-table-block.tsx, loaded on first
// use so a document without tables does not carry the table editor). The node holds only the reference; a damaged one draws nothing.
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react"
import { CenterSpinner } from "@zorel/ui"
import { lazy, Suspense } from "react"
import { DataTableLoading } from "./data-table/data-table-frame"
import { useDataTableHost } from "./data-table/data-table-context"
import { dataTableBlock } from "./data-table/create"
import { m } from "./data-table/messages"
import { refOfNode } from "./embed-view"

const Block = lazy(() => import("./data-table/data-table-block"))

export function DataTableNodeView({ node, editor, deleteNode, getPos }: NodeViewProps) {
  const host = useDataTableHost()
  const reference = refOfNode(node.attrs.ref)
  const duplicated = (id: string) => {
    const at = getPos()
    if (typeof at === "number") editor.chain().insertContentAt(at + node.nodeSize, dataTableBlock(id)).run()
  }
  return (
    <NodeViewWrapper className="zr-datatable my-4" data-datatable="" contentEditable={false}>
      {reference && host && (
        <Suspense fallback={<DataTableLoading><CenterSpinner label={m("loading")} /></DataTableLoading>}>
          <Block reference={{ ...reference, mode: "live" }} docId={host.docId} editable={editor.isEditable && host.editable} onUnlink={deleteNode} onDuplicated={duplicated} />
        </Suspense>
      )}
    </NodeViewWrapper>
  )
}
