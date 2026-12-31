// Started in the place of zorel-whatsapp: it hands its lines to the test on the other end of a socket, and the test's back.
// The test is the program. Ends as the real one does: with its input, or when the test cuts the socket.
const socket = await Bun.connect({
  hostname: "127.0.0.1",
  port: Number(process.argv[2]),
  socket: {
    data: (_, bytes) => void process.stdout.write(bytes),
    close: () => process.exit(1)
  }
})
socket.write(`${JSON.stringify({ db: process.argv.at(-1) })}\n`)
for await (const bytes of Bun.stdin.stream()) socket.write(bytes)
process.exit(0)
export {}
