import { expect, test } from "bun:test"
import { pictureTypeOf } from "./files.ts"

test("a picture's type by its extension, any case; an SVG, a page and a dotfile are not pictures", () => {
  expect(["img/logo.PNG", "a/b.jpeg", "c.webp", "x.gif", "y.jpg"].map(pictureTypeOf)).toEqual(["image/png", "image/jpeg", "image/webp", "image/gif", "image/jpeg"])
  expect(["icon.svg", "page.html", "a.png.txt", "img", ".png", "dir.png/file"].map(pictureTypeOf)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined])
})
