import { expect, test } from "bun:test"
import { generateKeyPairSync, sign } from "node:crypto"
import { releaseOf } from "./release"

// A key and a signer that write what Tauri's do: minisign's files, in base64 once more.
function signer(id = "12345678") {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519")
  const file = (...lines: string[]) => Buffer.from(`${lines.join("\n")}\n`).toString("base64")
  const raw = Buffer.from(publicKey.export({ format: "jwk" }).x!, "base64url")
  return {
    pubkey: file("untrusted comment: minisign public key", Buffer.concat([Buffer.from(`Ed${id}`), raw]).toString("base64")),
    sign: (text: string) => file("untrusted comment: signature", Buffer.concat([Buffer.from(`ED${id}`), sign(null, new Bun.CryptoHasher("blake2b512").update(text).digest(), privateKey)]).toString("base64"), "trusted comment: x", "")
  }
}
const release = { version: "0.9.0", bundles: { x64: "a".repeat(64), arm64: "b".repeat(64) }, image: `ghcr.io/gustavowlima/zorel@sha256:${"c".repeat(64)}` }

test("a release is what its key signed, letter by letter", () => {
  const [ours, other] = [signer(), signer()]
  const text = JSON.stringify(release)
  expect(releaseOf(ours.pubkey, text, ours.sign(text))).toEqual(release)
  expect(releaseOf(ours.pubkey, text.replace("0.9.0", "0.9.1"), ours.sign(text))).toBeUndefined()
  expect(releaseOf(ours.pubkey, text, other.sign(text))).toBeUndefined()
  for (const sig of ["", "nonsense", Buffer.from("a\nb").toString("base64")]) expect(releaseOf(ours.pubkey, text, sig)).toBeUndefined()
  expect(releaseOf("", text, ours.sign(text))).toBeUndefined()
})

test("signed or not, an image without its digest, or a version that isn't one, is refused", () => {
  const ours = signer()
  for (const wrong of [{ ...release, image: "ghcr.io/gustavowlima/zorel:latest" }, { ...release, image: `--privileged@sha256:${"c".repeat(64)}` }, { ...release, version: "latest" }, { ...release, bundles: { x64: "a" } }]) {
    const text = JSON.stringify(wrong)
    expect(releaseOf(ours.pubkey, text, ours.sign(text))).toBeUndefined()
  }
})
