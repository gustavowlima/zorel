// @zorel/comment-core (specs/044-artifacts/comments.md): the rules of comments, shared by the server, the agent tools and the web.
// Pure TypeScript: anchors per kind, the body and its @mentions, the thread status machine, orphans and order.
export const PACKAGE = "@zorel/comment-core"

export * from "./types"
export * from "./anchors"
export * from "./body"
export * from "./thread"
