import { expect, test } from "vitest"
import { follows, projectRequest, repoName, suggestedName } from "./project-form"

test("a repository names its folder", () => {
  expect(repoName("https://github.com/me/app.git")).toBe("app")
  expect(repoName("git@github.com:me/zorel.git")).toBe("zorel")
  expect(repoName("https://gitlab.com/team/site/")).toBe("site")
  expect(repoName("  ")).toBeUndefined()
})

test("the name follows the folder or the repository until it is typed", () => {
  expect(suggestedName("folder", "/Users/me/dev/app/", "")).toBe("app")
  expect(suggestedName("folder", "/", "")).toBe("")
  expect(suggestedName("repo", "", "https://github.com/me/zorel.git")).toBe("zorel")
  expect(suggestedName("none", "/x/app", "https://github.com/me/app.git")).toBe("")
  expect(follows({ named: false, applied: "" }, "app")).toBe(true)
  expect(follows({ named: false, applied: "app" }, "app")).toBe(false)
  expect(follows({ named: false, applied: "app" }, "other")).toBe(true)
  expect(follows({ named: true, applied: "app" }, "other")).toBe(false)
})

test("Add sends the name as typed and the place as it is", () => {
  const base = { where: "folder" as const, name: " Atlas ", folder: "/Users/me/dev/third", repo: "", cloneInto: "" }
  expect(projectRequest(base)).toEqual({ body: { name: "Atlas", brief: "", path: "/Users/me/dev/third" } })
  expect(projectRequest({ ...base, where: "none" })).toEqual({ body: { name: "Atlas", brief: "", path: null } })
  expect(projectRequest({ ...base, where: "repo", repo: "https://github.com/me/app.git", cloneInto: "~/x" })).toEqual({
    body: { name: "Atlas", brief: "", path: "~/x", repository: "https://github.com/me/app.git" }
  })
})

test("what is missing is named, the name first", () => {
  expect(projectRequest({ where: "none", name: " ", folder: "", repo: "", cloneInto: "" })).toEqual({ missing: "name" })
  expect(projectRequest({ where: "folder", name: "A", folder: " ", repo: "", cloneInto: "" })).toEqual({ missing: "folder" })
  expect(projectRequest({ where: "repo", name: "A", folder: "", repo: "", cloneInto: "" })).toEqual({ missing: "repository" })
})
