import { expect, test } from "bun:test"
import { join } from "node:path"
import { SAMPLE_RATE } from "./audio"
import { samplesOfOpus } from "./opus"

// One second at 440 Hz, in stereo and with packets longer than one entry of a page's list of sizes.
const file = Buffer.from(await Bun.file(join(import.meta.dir, "../fixtures/voice.ogg")).arrayBuffer())

test("an Opus recording becomes the sound it holds, in one channel", async () => {
  const samples = await samplesOfOpus(file, 5_000)
  expect(samples.length / SAMPLE_RATE).toBeCloseTo(1, 1)
  const middle = samples.subarray(SAMPLE_RATE / 4, (SAMPLE_RATE * 3) / 4)
  const rises = middle.reduce((n, sample, i) => (i && middle[i - 1]! < 0 && sample >= 0 ? n + 1 : n), 0)
  expect(rises).toBeGreaterThan(215)
  expect(rises).toBeLessThan(225)
  expect(Math.max(...middle)).toBeGreaterThan(0.1)
})

test("what isn't one, is broken, or is too long throws", async () => {
  await expect(samplesOfOpus(file, 500)).rejects.toThrow("too long")
  await expect(samplesOfOpus(Buffer.from("ID3 a song"), 5_000)).rejects.toThrow("not an Ogg file")
  await expect(samplesOfOpus(Buffer.alloc(0), 5_000)).rejects.toThrow("not an Opus recording")
  await expect(samplesOfOpus(file.subarray(0, 20), 5_000)).rejects.toThrow("not an Ogg file")
  const noise = Buffer.from(file)
  noise.fill(0xff, 2_000)
  await expect(samplesOfOpus(noise, 5_000)).rejects.toThrow()
})

test("it still works after the bundler, as in the compiled server", async () => {
  const built = await Bun.build({ entrypoints: [join(import.meta.dir, "opus.ts")], target: "bun", minify: true })
  const url = URL.createObjectURL(built.outputs[0]!)
  const { samplesOfOpus: compiled } = (await import(url)) as { samplesOfOpus: typeof samplesOfOpus }
  expect((await compiled(file, 5_000)).length).toBe((await samplesOfOpus(file, 5_000)).length)
})
