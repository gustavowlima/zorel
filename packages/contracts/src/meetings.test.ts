import { expect, test } from "bun:test"
import { Schema } from "effect"
import { cleanName, Meeting, meetingKey, MeetingState, NAME_MAX, Segment } from "./meetings"

test("a participant name becomes one safe line of at most 80 characters", () => {
  expect(cleanName("  Ana\n\tLima \u202e ")).toBe("Ana Lima")
  expect(cleanName("a".repeat(200))).toHaveLength(NAME_MAX)
  expect(cleanName("\u0000\u200b")).toBe("")
})

test("one Meet call is one key, whatever the link looks like", () => {
  expect(meetingKey("https://meet.google.com/ABC-defg-hij?authuser=1")).toBe("google-meet:abc-defg-hij")
  expect(meetingKey("https://meet.google.com/abc-defg-hij/")).toBe("google-meet:abc-defg-hij")
  expect(meetingKey("http://meet.google.com/abc-defg-hij")).toBeUndefined()
  expect(meetingKey("https://evil.example/meet.google.com/abc-defg-hij")).toBeUndefined()
  expect(meetingKey("https://meet.google.com/lookup/xyz")).toBeUndefined()
  expect(meetingKey("not a link")).toBeUndefined()
})

test("states and segments are closed shapes", () => {
  expect(Schema.is(MeetingState)("in_call")).toBe(true)
  expect(Schema.is(MeetingState)("running")).toBe(false)
  expect(Schema.is(Segment)({ meetingId: "m", seq: 0, startMs: 0, endMs: 5, speaker: null, text: "oi", gap: false })).toBe(true)
  expect(Schema.is(Segment)({ meetingId: "m", seq: -1, startMs: 0, endMs: 5, speaker: null, text: "", gap: true })).toBe(false)
  expect(Schema.is(Meeting)({ id: "m" })).toBe(false)
})
