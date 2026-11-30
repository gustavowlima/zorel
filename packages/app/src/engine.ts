import { createEngine } from "@zorel/client"
import { platformTransport } from "./platform-transport"

/** The engine, as every screen reads it. */
export const engine = createEngine(platformTransport)
