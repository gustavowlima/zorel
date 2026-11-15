// Why the team server ended one of this phone's sockets (apps/server live-sessions.ts, security review S3), from its
// close code. The browser's and the terminals' sockets close with it; the conversation's (RPC) is cut without one, so
// the link finds out by asking the server again (link.tsx).
//   4401 session_ended  — the session's hour is up: sign a new one and reconnect;
//   4403 device_removed — this phone, or its person, is out: pair again;
//   4409 access_changed — role or projects changed: reconnect to see what's still theirs.
export type Cut = "session_ended" | "device_removed" | "access_changed"

export const cutOf = (code: number | undefined): Cut | undefined =>
  code === 4401 ? "session_ended" : code === 4403 ? "device_removed" : code === 4409 ? "access_changed" : undefined
