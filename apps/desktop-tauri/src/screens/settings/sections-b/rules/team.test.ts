import { expect, test } from "vitest"
import { deviceHint, isAdmin, mayManage, roleOf, rolesFor } from "./team"

test("an admin manages people, and an owner only an owner", () => {
  const ana = { userId: "ana", role: "member" }
  const boss = { userId: "boss", role: "owner" }
  expect(mayManage("member", "me", ana)).toBe(false)
  expect(mayManage("admin", "me", ana)).toBe(true)
  expect(mayManage("admin", "ana", ana)).toBe(false) // not myself
  expect(mayManage("admin", "me", boss)).toBe(false)
  expect(mayManage("owner", "me", boss)).toBe(true)
  expect(isAdmin("member")).toBe(false)
})

test("only an owner gives the owner role", () => {
  expect(rolesFor("admin")).toEqual(["member", "admin"])
  expect(rolesFor("owner")).toEqual(["member", "admin", "owner"])
})

test("a stored role list counts its first", () => {
  expect(roleOf("admin,member")).toBe("admin")
  expect(roleOf("")).toBe("member")
})

test("a device says whose it is, and which one is this computer", () => {
  const team = { me: { id: "me", role: "admin" }, members: [{ userId: "ana", name: "Ana", role: "member", since: 0 }, { userId: "me", name: "Bia", role: "admin", since: 0 }] } as never
  expect(deviceHint({ id: "d1", personId: "ana", name: "PC" }, team, "d9", "this computer")).toBe("Ana")
  expect(deviceHint({ id: "d9", personId: "me", name: "Mac" }, team, "d9", "this computer")).toBe("this computer")
  expect(deviceHint({ id: "d2", personId: "me", name: "Phone" }, team, "d9", "this computer")).toBe("")
})
