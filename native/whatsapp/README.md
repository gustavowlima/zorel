# zorel-whatsapp

A small program that keeps one WhatsApp number linked and speaks JSON lines on stdin and stdout ([PROTOCOL.md](PROTOCOL.md)). It connects,
sends and receives. It has no rules: who may be answered, when and how often is the Zorel server's job (`apps/server/src/whatsapp`).

It uses [whatsmeow](https://github.com/tulir/whatsmeow), an independent implementation of WhatsApp's linked-device protocol. WhatsApp
does not support programs like this and can block a number that uses one.

## License

**GPL-3.0** (`LICENSE`), unlike the rest of this repository, which is Apache-2.0.

whatsmeow is MPL-2.0, and imports `go.mau.fi/libsignal`, which is GPL-3.0. Both are linked into this program, so the whole program is
GPL-3.0. `go list -deps . | grep libsignal` shows that it is really used, not only named. The other modules are under BSD, MIT, ISC,
Apache-2.0 and MPL-2.0 terms, which the GPL-3.0 accepts.

Zorel starts it as a separate process and exchanges lines of text with it. No code goes either way: nothing in this folder may be imported
by the rest of the repository, nor the other way round.

Whoever gives out the binary must also give its `LICENSE`, its `NOTICES.txt` (the build writes it from the modules listed in the
binary itself) and the source it was built from.

## Files

| File | Job |
| --- | --- |
| `main.go` | Flags, and the silence of the libraries |
| `wire.go` | The lines: requests, answers, events, error codes |
| `messages.go` | What WhatsApp sends, as the protocol says it |
| `audio.go` | Recordings: their sealed address, and fetching one |
| `session.go` | The session file and the connection |
| `files_*.go` | Private files, per system |

## Session file

`-db <path>` names an SQLite file made with permission 0600 in a 0700 folder. It holds the keys that are the linked device: whoever
has it can read and write as the person. It also holds what whatsmeow needs, such as the address book. The program writes no log, and
sends the libraries' own output nowhere.

## Build and test

Go 1.26 or newer; no C compiler (SQLite is in Go).

```sh
cd native/whatsapp && go vet ./... && go test ./...   # never contacts WhatsApp
bun apps/server/scripts/whatsapp.ts                   # from the root: apps/server/dist/whatsapp
ZOREL_PLATFORM=darwin ZOREL_ARCH=arm64 ZOREL_BUILD_DIR=/tmp/mac bun apps/server/scripts/whatsapp.ts
```

Any machine builds for all: `linux`, `darwin` and `win32`, `x64` and `arm64`. A server run from the source finds the program in
`apps/server/dist/whatsapp`; anywhere else, `ZOREL_WHATSAPP` is its path.

## Releases

Not done yet. What it takes:

1. **CI** (`ci.yml`): a job with `actions/setup-go` (`go-version-file: native/whatsapp/go.mod`), `go vet` and `go test`.
2. **Desktop** (`apps/desktop/scripts/stage-engine.ts`): add `whatsapp` to the build steps, and set `ZOREL_WHATSAPP` where
   `ZOREL_PLAYWRIGHT` is set (`engine_process.rs`). The release jobs need `setup-go` before it.
3. **Server** (`apps/server/scripts/release-linux.ts`): run the same script for each `arch`, and set `ZOREL_WHATSAPP` in
   `src/setup/plan.ts`, beside the others.
4. **Container** (`Dockerfile`): a `golang` stage that builds it, and `ZOREL_WHATSAPP` in the last one.
5. **Source**: attach to each release an archive of this folder after `go mod vendor`, which is the program's whole source, and say so
   next to the downloads.
6. **NOTICE**: it already says that this program is separate and under which license.

## The first real test

With a number that can be lost: WhatsApp may block it.

1. `bun apps/server/scripts/whatsapp.ts`, then `apps/server/dist/whatsapp/zorel-whatsapp -db /tmp/zorel-wa/test.db`.
2. Type `{"id":1,"method":"connect","params":{"link":true}}` and Enter. A `qr` line comes.
3. In another terminal, `qrencode -t ansiutf8 '<the code>'` (or any QR maker that works offline: the code links the account).
4. On the phone: WhatsApp › Settings › Linked devices › Link a device. Scan within 20 seconds, or use the next `qr` line.
5. `connected` comes, then many `contact` lines, and the phone lists "Zorel".
6. Write to the number from another phone: a `message` line. Copy its `chat` into
   `{"id":2,"method":"send","params":{"chat":"…","id":"3EB0000000000000000001","text":"hello"}}`: it arrives, and `receipt` lines follow.
7. Answer from the linked phone itself: a `message` with `fromMe: true`.
8. `{"id":3,"method":"logout"}` answers `told: true`, and "Zorel" leaves the phone's list. Ctrl+D ends the program; delete the folder.
