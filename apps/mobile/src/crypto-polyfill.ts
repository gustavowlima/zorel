// Hermes has no Web Crypto: the sealed pairing (@noble, in @zorel/contracts/seal) reads globalThis.crypto.getRandomValues
// when it loads, so without this the claim throws before any request goes out. expo-crypto's getRandomValues is the phone's
// own random source. Imported first in app/_layout.tsx, before anything that loads the crypto libraries.
import { getRandomValues } from "expo-crypto"

const g = globalThis as { crypto?: { getRandomValues?: typeof getRandomValues } }
if (!g.crypto) g.crypto = {} as NonNullable<typeof g.crypto>
if (typeof g.crypto.getRandomValues !== "function") g.crypto.getRandomValues = getRandomValues
