// How the owner's app proves itself to the local server (the server's main.ts; the desktop app's engine/mod.rs). No
// dependencies: the clients import it as they are.
export const SESSION_HEADER = "x-zorel-token" // the desktop app adds it to its requests
export const SESSION_ENV = "ZOREL_SESSION" // the secret in the environment: development and tests only
// The desktop app sets this and writes the secret on the server's stdin: an environment variable stays readable in the
// process's starting environment (/proc/<pid>/environ, `ps eww`) by anything running as the same user.
export const SESSION_STDIN_ENV = "ZOREL_SESSION_STDIN"
export const SESSION_BYTES = 32 // random bytes in a secret (hex: twice as many characters)
