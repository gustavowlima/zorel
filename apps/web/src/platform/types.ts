// What only a shell can do (spec 036 D10). The React app asks the platform; the Tauri shell answers over IPC to the Rust
// process, the web build answers with the browser. Nothing in this package depends on the Tauri JS API (a test keeps it so).

/** What a desktop shell can do and a browser cannot: the UI hides or disables the control when it is not supported. */
export type Feature =
  | "openAtLogin"
  | "keepAwake"
  | "updates"
  | "places"
  | "teamPairing"
  | "phoneLink"
  | "folderPicker"
  | "tray"
  | "notifySettingsPage"

export type CallArgs = Record<string, unknown> | Uint8Array
export interface CallOptions {
  headers?: Record<string, string>
}

/** The two commands that stream: the engine's RPC streams and the engine's terminal and browser sockets. */
export type ChannelCommand = "engine_stream" | "engine_socket_open"

export interface ChannelHandle {
  /** The shell's id for the stream or socket; rejects when it could not open. */
  id: Promise<number>
  /** Stops delivering messages (the shell may still be closing its side). */
  mute(): void
}

export interface Platform {
  readonly kind: "tauri" | "web"
  /** One command and its answer: the Tauri command of that name, or its browser implementation. */
  call<T = unknown>(command: string, args?: CallArgs, options?: CallOptions): Promise<T>
  /** A command whose messages arrive on a channel (`engine_stream`, `engine_socket_open`). */
  openChannel<T = unknown>(command: ChannelCommand, args: Record<string, unknown>, onMessage: (message: T) => void): ChannelHandle
  supports(feature: Feature): boolean
}

/** A command or feature this shell does not have. */
export class UnsupportedError extends Error {
  constructor(what: string) {
    super(`not supported on this platform: ${what}`)
    this.name = "UnsupportedError"
  }
}
