// What a person does to a fact, and what it leaves behind (spec 036): a change sent to the engine, the note of one that was
// refused, and the receipt of what left the list, with the change that puts it back. The memories are read again after
// every change that went through (the engine's `memories` notice would too, but this one is ours and must not wait).
import { EngineError } from "@zorel/client"
import { t } from "@zorel/i18n"
import { useCallback, useEffect, useRef, useState } from "react"
import { engine } from "../../engine"
import { m } from "./messages"
import { refusalNote, teachNote } from "./rules"
import type { Memory } from "./types"

/** How long a receipt waits for Undo. */
const RECEIPT_MS = 8000

export interface Receipt {
  id: string
  label: string
  text: string
  /** The change that puts the fact back. */
  undo: Record<string, unknown>
  generation: number
}

/** The engine's error tag (`Conflict`, `NotFound`...) of a failed call, when it sent one. */
const errorTag = (error: unknown): string | undefined =>
  error instanceof EngineError ? (error.body as { _tag?: string } | undefined)?._tag : undefined

export function useFactActions(reload: () => void) {
  const [failed, setFailed] = useState<{ id: string; note: string } | null>(null)
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const generation = useRef(0)

  // A receipt goes by itself after RECEIPT_MS (a newer one has its own clock).
  useEffect(() => {
    if (!receipt) return
    const timer = setTimeout(() => setReceipt((now) => (now?.generation === receipt.generation ? null : now)), RECEIPT_MS)
    return () => clearTimeout(timer)
  }, [receipt])

  const show = useCallback((next: Omit<Receipt, "generation">) => setReceipt({ ...next, generation: ++generation.current }), [])

  /** Changes one fact. `receipt`: what leaving the list says, with the change that puts it back. Returns whether it went through. */
  const patch = useCallback(
    async (fact: Memory, body: Record<string, unknown>, spec?: { label: string; undo: Record<string, unknown> }) => {
      try {
        await engine.memory.update(fact.id, body)
        // A change that went through clears the note an earlier refusal left on this fact.
        setFailed((now) => (now?.id === fact.id ? null : now))
        if (spec) show({ id: fact.id, label: spec.label, text: fact.text, undo: spec.undo })
        reload()
        return true
      } catch (error) {
        setFailed({ id: fact.id, note: refusalNote(errorTag(error)) })
        return false
      }
    },
    [reload, show]
  )

  const forget = useCallback((fact: Memory) => patch(fact, { state: "forgotten" }, { label: t("memory.forgot"), undo: { state: "active" } }), [patch])

  const undo = useCallback(async () => {
    if (!receipt) return
    const taken = receipt
    setReceipt(null)
    try {
      await engine.memory.update(taken.id, taken.undo)
      reload()
    } catch (error) {
      setFailed({ id: taken.id, note: refusalNote(errorTag(error)) })
    }
  }, [receipt, reload])

  /** Deletes a forgotten fact for good. */
  const remove = useCallback(
    async (id: string) => {
      try {
        await engine.memory.remove(id)
        reload()
      } catch {
        setFailed({ id, note: m("failed") })
      }
    },
    [reload]
  )

  /** Teaches the agents a sentence about `scope`. Returns why it was not kept (the words stay to try again), or null when it was. */
  const teach = useCallback(
    async (scope: string, text: string) => {
      try {
        await engine.memory.teach(scope, text)
        reload()
        return null
      } catch (error) {
        console.warn("the fact was not saved", error)
        return teachNote(errorTag(error))
      }
    },
    [reload]
  )

  return { failed, receipt, patch, forget, undo, remove, teach }
}
