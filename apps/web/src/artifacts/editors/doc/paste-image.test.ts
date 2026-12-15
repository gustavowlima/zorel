import { expect, test, vi } from "vitest"

const upload = vi.hoisted(() => vi.fn(async () => ({ id: "img-1" })))
vi.mock("../../../screens/artifacts/upload", () => ({ uploadArtifact: upload }))

import { insertPictures, MAX_PICTURE_BYTES, pictureFiles } from "./paste-image"

const file = (name: string, type: string, size = 10) => new File([new Uint8Array(size)], name, { type })

test("only images that fit are taken from a paste or a drop", () => {
  const data = { files: [file("a.png", "image/png"), file("b.txt", "text/plain"), file("c.png", "image/png", MAX_PICTURE_BYTES + 1), file("e.png", "image/png", 0)] } as unknown as DataTransfer
  expect(pictureFiles(data).map((f) => f.name)).toEqual(["a.png"])
  expect(pictureFiles(null)).toEqual([])
})

test("a pasted picture is uploaded for the document and inserted where asked", async () => {
  const insert = vi.fn(() => "tr")
  const dispatch = vi.fn()
  const create = vi.fn((attrs: unknown) => ({ attrs, nodeSize: 1 }))
  const view = { state: { selection: { from: 3 }, doc: { content: { size: 40 } }, schema: { nodes: { image: { create } } }, tr: { insert } }, dispatch } as never
  await insertPictures(view, [file("print.png", "image/png")], "doc-1")
  expect(upload).toHaveBeenCalledWith(expect.any(File), { parent: "doc-1" })
  expect(create).toHaveBeenCalledWith({ src: "/api/artifacts/img-1/bytes", alt: "print" })
  expect(insert).toHaveBeenCalledWith(3, expect.anything())
  expect(dispatch).toHaveBeenCalled()
})

import { clampWidth, MIN_IMAGE_WIDTH } from "./image-view"

test("a dragged width stays between the minimum and the room there is", () => {
  expect(clampWidth(10, 600)).toBe(MIN_IMAGE_WIDTH)
  expect(clampWidth(900, 600)).toBe(600)
  expect(clampWidth(300.4, 600)).toBe(300)
})
