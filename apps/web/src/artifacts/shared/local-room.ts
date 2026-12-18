// A room with no one else in it: an old version or a viewer's copy opens as a local Y.Doc, read-only, with no presence.
import type * as Y from "yjs"
import type { LiveRoom } from "../shell/types"

const NO_AWARENESS: LiveRoom["awareness"] = { setLocal: () => {}, states: () => new Map(), onChange: () => () => {} }

export const localRoomOf = (doc: Y.Doc): LiveRoom => ({ doc, awareness: NO_AWARENESS })
