// Where this computer reaches phones (specs/021-mobile-app/relay.md).
// PHONE_PORT: the port the desktop serves its sealed endpoints on, on this computer's network. A phone on the same Wi-Fi
// pairs and talks to the desktop there, with no relay process. Only the sealed endpoints are served on it.
export const PHONE_PORT = 4318

// RELAY_URL: the relay's address, for a phone away from this network. Empty until the relay is deployed: the bridge then
// stays off the internet. Set it in a build, never from the environment (owner decision 1).
export const RELAY_URL: string | undefined = "wss://relay.zorel.dev"
