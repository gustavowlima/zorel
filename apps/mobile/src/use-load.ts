// One read from the paired computer for a screen: it runs once a device is there (and again when `deps` change, or on
// every focus with `focus`), keeps the last answer while reading again, and reports a failure the same way everywhere
// (a removed phone shows as removed; the rest is logged and `failed`).
import type { Project, Routine } from "@zorel/contracts"
import { useFocusEffect } from "expo-router"
import { type DependencyList, useCallback, useEffect, useRef, useState } from "react"
import { useLink } from "./link.tsx"
import type { Device } from "./pairing.ts"
import { listProjects, listRoutines } from "./server.ts"

export type Load<A> = { readonly data: A | undefined; readonly failed: boolean; readonly reload: () => void }

export function useLoad<A>(fn: (d: Device) => Promise<A>, deps: DependencyList, options: { readonly focus?: boolean } = {}): Load<A> {
  const { device, report } = useLink()
  const [data, setData] = useState<A | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const fnRef = useRef(fn)
  fnRef.current = fn
  const last = useRef(0)
  const reload = useCallback(() => {
    if (!device) return
    const n = ++last.current
    fnRef.current(device).then(
      (a) => {
        if (n !== last.current) return
        setData(a)
        setFailed(false)
      },
      (e: unknown) => {
        if (n !== last.current) return
        report(e)
        console.warn("zorel: a read failed", e)
        setFailed(true)
      }
    )
  }, [device, report, ...deps])
  const focus = !!options.focus
  useEffect(() => {
    if (!focus) reload()
  }, [focus, reload])
  useFocusEffect(
    useCallback(() => {
      if (focus) reload()
    }, [focus, reload])
  )
  return { data, failed, reload }
}

// The routines, read the same way by the menu and Tarefas › Agendados.
export const useRoutines = (): Load<ReadonlyArray<Routine>> => useLoad(listRoutines, [])

// The projects, read again on every focus: a project made or renamed on the computer shows when the screen comes back.
export const useProjects = (): Load<ReadonlyArray<Project>> => useLoad(listProjects, [], { focus: true })
