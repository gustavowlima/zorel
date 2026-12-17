// A small S3-compatible server for tests (path style, no signature check): put, multipart, get with Range, head,
// delete and list-objects-v2. It is what `s3BlobStore` is tested against, so CI needs no object-store service; the
// spec still wants one run against a real RustFS or SeaweedFS before relying on the same code in production.
export interface S3Fake {
  readonly endpoint: string
  readonly bucket: string
  readonly objects: Map<string, { body: Uint8Array; modified: number }>
  /** Test hook: a PUT of a key it answers true for fails with a 500 (a store that breaks midway). */
  failPut: (key: string) => boolean
  readonly requests: string[]
  stop: () => void
}

const xml = (body: string, status = 200) => new Response(`<?xml version="1.0" encoding="UTF-8"?>${body}`, { status, headers: { "content-type": "application/xml" } })
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;")

export const startS3Fake = (bucket = "zorel-test"): S3Fake => {
  const objects = new Map<string, { body: Uint8Array; modified: number }>()
  const uploads = new Map<string, Map<number, Uint8Array>>()
  const requests: string[] = []
  const fake: S3Fake = { endpoint: "", bucket, objects, failPut: () => false, requests, stop: () => undefined }

  const server = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url)
      requests.push(`${req.method} ${url.pathname}${url.search}`)
      if (!req.headers.get("authorization")) return xml("<Error><Code>AccessDenied</Code></Error>", 403)
      const [, b, ...rest] = url.pathname.split("/")
      const key = decodeURIComponent(rest.join("/"))
      if (b !== bucket) return xml("<Error><Code>NoSuchBucket</Code></Error>", 404)
      const q = url.searchParams

      if (key === "" && req.method === "GET") {
        const prefix = q.get("prefix") ?? ""
        const max = Number(q.get("max-keys") ?? 1000)
        const after = q.get("continuation-token") ?? q.get("start-after") ?? ""
        const all = [...objects.keys()].filter((k) => k.startsWith(prefix) && k > after).sort()
        const page = all.slice(0, max)
        const more = all.length > page.length
        const items = page.map((k) => `<Contents><Key>${esc(k)}</Key><LastModified>${new Date(objects.get(k)!.modified).toISOString()}</LastModified><Size>${objects.get(k)!.body.byteLength}</Size><ETag>"x"</ETag></Contents>`).join("")
        return xml(`<ListBucketResult><Name>${bucket}</Name><Prefix>${esc(prefix)}</Prefix><KeyCount>${page.length}</KeyCount><MaxKeys>${max}</MaxKeys><IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${esc(page[page.length - 1]!)}</NextContinuationToken>` : ""}${items}</ListBucketResult>`)
      }

      if (req.method === "POST" && q.has("uploads")) {
        const id = crypto.randomUUID()
        uploads.set(id, new Map())
        return xml(`<InitiateMultipartUploadResult><Bucket>${bucket}</Bucket><Key>${esc(key)}</Key><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`)
      }
      if (req.method === "POST" && q.has("uploadId")) {
        const parts = uploads.get(q.get("uploadId")!)
        if (!parts) return xml("<Error><Code>NoSuchUpload</Code></Error>", 404)
        const ordered = [...parts.entries()].sort((a, c) => a[0] - c[0]).map((p) => p[1])
        const body = new Uint8Array(ordered.reduce((n, p) => n + p.byteLength, 0))
        let at = 0
        for (const p of ordered) {
          body.set(p, at)
          at += p.byteLength
        }
        objects.set(key, { body, modified: Date.now() })
        uploads.delete(q.get("uploadId")!)
        return xml(`<CompleteMultipartUploadResult><Key>${esc(key)}</Key><ETag>"x"</ETag></CompleteMultipartUploadResult>`)
      }
      if (req.method === "DELETE" && q.has("uploadId")) return (uploads.delete(q.get("uploadId")!), new Response(null, { status: 204 }))
      if (req.method === "PUT") {
        const body = new Uint8Array(await req.arrayBuffer())
        if (q.has("partNumber")) {
          uploads.get(q.get("uploadId")!)?.set(Number(q.get("partNumber")), body)
          return new Response(null, { status: 200, headers: { etag: `"p${q.get("partNumber")}"` } })
        }
        if (fake.failPut(key)) return xml("<Error><Code>InternalError</Code></Error>", 500)
        objects.set(key, { body, modified: Date.now() })
        return new Response(null, { status: 200, headers: { etag: '"x"' } })
      }
      if (req.method === "DELETE") return (objects.delete(key), new Response(null, { status: 204 })) // like S3: deleting what is not there succeeds
      const found = objects.get(key)
      if (!found) return xml("<Error><Code>NoSuchKey</Code></Error>", 404)
      const headers = { "content-length": String(found.body.byteLength), "last-modified": new Date(found.modified).toUTCString(), etag: '"x"', "accept-ranges": "bytes" }
      if (req.method === "HEAD") return new Response(null, { status: 200, headers })
      const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get("range") ?? "")
      if (m) {
        const start = Number(m[1])
        const end = Math.min(m[2] === "" ? found.body.byteLength - 1 : Number(m[2]), found.body.byteLength - 1)
        const slice = found.body.slice(start, end + 1)
        return new Response(slice, { status: 206, headers: { ...headers, "content-length": String(slice.byteLength), "content-range": `bytes ${start}-${end}/${found.body.byteLength}` } })
      }
      return new Response(found.body.slice(0), { headers })
    }
  })
  return Object.assign(fake, { endpoint: `http://127.0.0.1:${server.port}`, stop: () => void server.stop(true) })
}
