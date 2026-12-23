import type { OpenRouterAudioModel } from "@zorel/contracts"

const CATALOG = "https://openrouter.ai/api/v1/models"
const FRESH_MS = 60 * 60_000

// Cheap and efficient for transcribing, picked from the catalog on 2026-12-18: a current-generation Flash-Lite with an explicit audio price
// (US$ 0.30 per million tokens), not a preview or a batch variant. A suggestion shown first in the list, never chosen for the person.
export const RECOMMENDED_AUDIO_MODEL = "google/gemini-3.5-flash-lite"

interface Entry {
  id?: string
  name?: string
  architecture?: { input_modalities?: string[]; output_modalities?: string[] }
  pricing?: { audio?: string; prompt?: string }
}

// The models that can transcribe: audio in, text out (a music model takes audio too, but returns none). Routers (negative price) and
// batch variants (asynchronous) are left out. The recommended one first, then by name.
export const audioModelsOf = (entries: ReadonlyArray<Entry>): OpenRouterAudioModel[] =>
  entries
    .filter((m): m is Entry & { id: string } => !!m.id && !m.id.endsWith(":batch") && !(Number(m.pricing?.prompt) < 0) && !!m.architecture?.input_modalities?.includes("audio") && !!m.architecture.output_modalities?.includes("text"))
    .map((m) => {
      const price = Number(m.pricing?.audio)
      return { id: m.id, name: m.name ?? m.id, audioPrice: Number.isFinite(price) && price > 0 ? price * 1e6 : null, ...(m.id === RECOMMENDED_AUDIO_MODEL && { recommended: true as const }) }
    })
    .sort((a, b) => Number(!!b.recommended) - Number(!!a.recommended) || a.name.localeCompare(b.name))

let cached: { at: number; models: OpenRouterAudioModel[] } | undefined

// OpenRouter's public catalog (no key, no data sent), kept for an hour; the last copy serves if a read fails.
export async function openRouterAudioModels(fetcher: typeof fetch = fetch, now = Date.now()): Promise<OpenRouterAudioModel[]> {
  if (cached && now - cached.at < FRESH_MS) return cached.models
  try {
    const response = await fetcher(CATALOG, { signal: AbortSignal.timeout(8_000), headers: { accept: "application/json" } })
    if (!response.ok) throw Error(`HTTP ${response.status}`)
    const body = await response.json() as { data?: Entry[] }
    cached = { at: now, models: audioModelsOf(body.data ?? []) }
    return cached.models
  } catch (error) {
    if (cached) return cached.models
    throw error
  }
}

export const forgetOpenRouterModels = () => { cached = undefined }
