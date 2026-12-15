// An id out of the request's path, read the way the guard reads it (capabilities.ts canonicalPath): one that can't be read
// gives "" and no row has that id. `at` is Array.at on the path's segments ("/api/devices/x/pair": -2 is the id).
import { canonicalPath } from "@zorel/contracts/capabilities"
import type { HttpServerRequest } from "effect/http"

export const pathId = (req: HttpServerRequest.HttpServerRequest, at: number) => canonicalPath(req.url)?.split("/").at(at) ?? ""
