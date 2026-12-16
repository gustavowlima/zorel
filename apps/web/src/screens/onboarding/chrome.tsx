// What stays over every step: the step pill, the Skip corner, the footer (Back, the step's moves, Continue) and the footnote.
import { t, type MessageKey } from "@zorel/i18n"
import { Button, cx } from "@zorel/ui"
import type { ComponentProps } from "react"
import { CHIP } from "./rows"
import { STEPS, enterHint, footnote, primary, secondary, type Move, type Step } from "./rules"

const STAGE: Record<Step, MessageKey> = { hello: "firstRun.stage.welcome", scan: "firstRun.stage.ais", ask: "firstRun.stage.agent", trust: "firstRun.stage.trust", perms: "firstRun.stage.permissions", suggest: "firstRun.stage.suggestions" }

/** A step's capsule in the pill: the current one long, the ones behind it lighter. */
const DOT = { now: "w-5.5 bg-fg", done: "bg-fg-muted", todo: "" } as const

/** The step pill at the top: where you are, by name and by a capsule per step (the current one long), the "ready" screen one past the last. */
export function Island({ at, ready = false }: { at: number; ready?: boolean }) {
  const title = ready ? t("firstRun.stage.ready") : t(STAGE[STEPS[at]!])
  return (
    <div className="absolute top-4.5 left-1/2 z-5 flex h-9 w-60 -translate-x-1/2 items-center justify-between rounded-full bg-frame pr-3.5 pl-4 ring-1 ring-border shadow-float" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length + 1} aria-valuenow={at + 1} aria-label={t("firstRun.progress", { n: at + 1, total: STEPS.length + 1 })}>
      <span className={cx("text-small font-semibold", ready && "text-success")}>{title}</span>
      <span className="flex items-center gap-1.5" aria-hidden>
        {/* biome-ignore lint/suspicious/noArrayIndexKey: a fixed row of progress capsules, drawn aria-hidden and never reordered. */}
        {Array.from({ length: STEPS.length + 1 }, (_, i) => <i key={i} className={cx("h-1.5 w-1.5 rounded-full bg-border-strong transition-[width,background-color] duration-400 ease-out", DOT[i === at ? "now" : i < at ? "done" : "todo"])} />)}
      </span>
    </div>
  )
}

/** The bar the steps end in, over the scrolling step: opaque down to the window's edge, so the text beneath shows neither through its buttons nor under them. */
export function FooterBar({ className, ...props }: ComponentProps<"footer">) {
  return <footer {...props} className={cx("absolute bottom-0 left-1/2 z-3 flex w-130 max-w-[calc(100%-3rem)] -translate-x-1/2 items-center gap-2 border-t border-border bg-frame pt-4 pb-10.5", className)} />
}

export function Footer({ step, busy, canContinue, onBack, onMove }: { step: Step; busy: boolean; canContinue: boolean; onBack: () => void; onMove: (move: Move) => void }) {
  const second = secondary(step)
  const main = primary(step)
  return (
    <>
      <FooterBar>
        {step !== "hello" && <Button variant="ghost" size="sm" isDisabled={busy} onPress={onBack}>{t("firstRun.back")}</Button>}
        <span className="min-w-0 flex-1" />
        {enterHint(step) && <span className="mr-1.5 inline-flex items-center gap-1 text-small-sm text-fg-dim">{t("firstRun.orPress")} <kbd className={CHIP}>↵</kbd></span>}
        {second && <Button variant="ghost" size="sm" id={second.id} isDisabled={busy} onPress={() => onMove(second.move)}>{t(second.label)}</Button>}
        <Button variant="primary" size="sm" id="onboarding-continue" isDisabled={busy || !canContinue} onPress={() => onMove(main.move)}>{t(main.label)}</Button>
      </FooterBar>
      {footnote(step) && <p className="absolute inset-x-0 bottom-3 z-3 m-0 text-center text-small text-fg-dim">{t(footnote(step)!)}</p>}
    </>
  )
}
