// The page editor's schema lives in @zorel/doc-core (spec 044); the memory screen only gives it its own checkbox label.
import { createExtensions } from "@zorel/doc-core"
import { m } from "./messages"

export const extensions = createExtensions(() => m("taskDone"))
