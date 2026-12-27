import { expect, test } from "vitest"
import { follows, isAddress, matching, projectRequest, repoName, suggestedName } from "./project-form"

test("a repository names its folder", () => {
  expect(repoName("https://github.com/me/app.git")).toBe("app")
  expect(repoName("git@github.com:me/zorel.git")).toBe("zorel")
  expect(repoName("https://gitlab.com/team/site/")).toBe("site")
  expect(repoName("  ")).toBeUndefined()
})

test("the name follows the repository, else the folder, until it is typed", () => {
  expect(suggestedName("/Users/me/dev/app/", "")).toBe("app")
  expect(suggestedName("/", "")).toBe("")
  expect(suggestedName("/x/app", "https://github.com/me/zorel.git")).toBe("zorel")
  expect(suggestedName("", "zor")).toBe("") // a search, not a repository yet
  expect(follows({ named: false, applied: "" }, "app")).toBe(true)
  expect(follows({ named: false, applied: "app" }, "app")).toBe(false)
  expect(follows({ named: false, applied: "app" }, "other")).toBe(true)
  expect(follows({ named: true, applied: "app" }, "other")).toBe(false)
})

test("the field searches the list, or holds an address", () => {
  const all = [{ name: "me/Zorel" }, { name: "team/site" }]
  expect(matching(all, "")).toEqual(all)
  expect(matching(all, " zor ")).toEqual([{ name: "me/Zorel" }])
  expect(matching(all, "https://github.com/me/zorel")).toEqual([])
  expect(["git@github.com:me/a.git", "ssh://git@x/a", "me/a", ""].map(isAddress)).toEqual([true, true, false, false])
})

test("a name is enough; a repository and a folder go when they are given", () => {
  expect(projectRequest({ name: " Atlas ", repo: "", folder: " " })).toEqual({ body: { name: "Atlas", brief: "", path: null } })
  expect(projectRequest({ name: "A", repo: "", folder: "~/dev/a" })).toEqual({ body: { name: "A", brief: "", path: "~/dev/a" } })
  expect(projectRequest({ name: "A", repo: "https://github.com/me/app.git", folder: "" })).toEqual({ body: { name: "A", brief: "", path: null, repository: "https://github.com/me/app.git" } })
  expect(projectRequest({ name: " ", repo: "", folder: "" })).toEqual({ missing: "name" })
  expect(projectRequest({ name: "A", repo: "zor", folder: "" })).toEqual({ missing: "repository" }) // searched, none picked
})
