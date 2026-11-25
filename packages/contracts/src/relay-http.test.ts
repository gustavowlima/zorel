import { describe, expect, test } from "bun:test"
import { decodeRequest, decodeResponse, encodeRequest, encodeResponse } from "./relay-http.ts"

const enc = new TextEncoder()

describe("the request and answer envelopes", () => {
  test("a request comes back as it was sent", () => {
    const sent = { method: "POST", path: "/api/chats?x=1", headers: { "content-type": "application/json" }, body: enc.encode("{}") }
    const got = decodeRequest(encodeRequest(sent))
    expect(got).toEqual(sent)
  })

  test("an answer comes back as it was sent", () => {
    const sent = { status: 201, headers: { "content-type": "application/json" }, body: enc.encode('{"ok":true}') }
    expect(decodeResponse(encodeResponse(sent))).toEqual(sent)
  })

  test("bytes that aren't an envelope are refused", () => {
    expect(decodeRequest(new Uint8Array([0, 0, 0, 99, 1, 2]))).toBeUndefined()
    expect(decodeRequest(encodeResponse({ status: 200, headers: {}, body: new Uint8Array() }))).toBeUndefined()
    expect(decodeRequest(encodeRequest({ method: "GET", path: "no-slash", headers: {}, body: new Uint8Array() }))).toBeUndefined()
    expect(decodeResponse(enc.encode("not an envelope"))).toBeUndefined()
  })
})
