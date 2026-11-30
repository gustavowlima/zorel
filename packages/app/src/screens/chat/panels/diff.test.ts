import { expect, test } from "vitest"
import { commentParagraph, parseDiff } from "./diff"

test("a patch reads as numbered lines", () => {
  const lines = parseDiff("--- a/x\n+++ b/x\n@@ -3,3 +3,4 @@ fn a()\n keep\n-old\n+new\n+more\n keep2\n\\ No newline at end of file\n")
  expect(lines.map((l) => [l.kind, l.old, l.new, l.text])).toEqual([
    ["hunk", null, null, "@@ -3,3 +3,4 @@ fn a()"],
    ["context", 3, 3, "keep"],
    ["removed", 4, null, "old"],
    ["added", null, 4, "new"],
    ["added", null, 5, "more"],
    ["context", 5, 6, "keep2"]
  ])
})

test("a comment names its lines and the side its pick ends on", () => {
  // 0 hunk · 1 keep (3, 3) · 2 −old (4, –) · 3 +new (–, 4) · 4 keep2 (5, 5)
  const lines = parseDiff("--- a/x\n+++ b/x\n@@ -3,3 +3,3 @@\n keep\n-old\n+new\n keep2\n")
  expect(commentParagraph("x.rs", lines, 3, 3, "rename")).toBe("Review comment on `x.rs` line 4 (new): rename")
  expect(commentParagraph("x.rs", lines, 2, 2, "why")).toBe("Review comment on `x.rs` line 4 (old): why")
  expect(commentParagraph("x.rs", lines, 1, 4, "wide")).toBe("Review comment on `x.rs` lines 3–5 (new): wide")
  expect(commentParagraph("x.rs", lines, 0, 0, "hunk")).toBeNull()
})
