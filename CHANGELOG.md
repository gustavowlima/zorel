# Changelog

What changed in each version of Zorel. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org) (while in 0.x, a minor version may change things). Each
section is also the release's notes on GitHub.

## [Unreleased]

## [0.8.12] - 2026-12-29

### Added

- **Agents can come back at a time you agree on:** ask one to look again in 30 minutes and it ends its reply, then goes on by itself when the time comes. The chat shows the time on one quiet line, with Cancel; a request's card and Tasks say until when it waits.

### Fixed

- **On the phone, a task with a command left running no longer reads as Queued:** in Tasks it sits under Waiting and says what it waits for. One whose reply failed reads as Blocked, as on the computer.
- **Writing in a phone's browser:** the cursor stays beside the letters and the text is level with the buttons; Enter breaks the line, and Send keeps the keyboard open. The page no longer slides with the keyboard open, nor zooms on a double tap.
