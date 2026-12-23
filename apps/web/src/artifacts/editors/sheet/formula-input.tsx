// The one input a cell is typed in (over the cell and in the formula bar). A formula's references show in their colours: the text is
// drawn by a layer under the input, whose own text is transparent, and follows it as it scrolls.
import { cx } from "@zorel/ui"
import { useLayoutEffect, useRef, type CSSProperties, type InputHTMLAttributes, type Ref } from "react"
import { refsOf } from "./formula-refs"

export interface FormulaInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "className" | "style"> {
  readonly value: string
  /** Where the caret goes when the text was changed for the person (see `Editing.caret`). */
  readonly caret?: number | undefined
  /** The box: its place, size, fill and border. */
  readonly className?: string
  readonly style?: CSSProperties
  /** The space at both sides of the text. */
  readonly pad: string
  readonly inputRef?: Ref<HTMLInputElement>
}

const TEXT = "text-small [font-family:inherit] [letter-spacing:inherit]"

export function FormulaInput({ value, caret, className, style, pad, inputRef, ...input }: FormulaInputProps) {
  const refs = refsOf(value)
  const box = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  const follow = () => {
    const el = box.current?.querySelector("input")
    if (el && layer.current) layer.current.style.transform = `translateX(${-el.scrollLeft}px)`
  }
  useLayoutEffect(() => {
    const el = box.current?.querySelector("input")
    if (caret !== undefined && el && el === document.activeElement) el.setSelectionRange(caret, caret)
    follow()
  }, [value, caret])
  return (
    <div ref={box} className={cx("group/formula", className)} style={style}>
      {refs.length > 0 && (
        <div className={cx("pointer-events-none absolute inset-0 flex items-center overflow-hidden text-fg", TEXT, pad)} aria-hidden>
          <div ref={layer} data-part="formula-colors" className="whitespace-pre">
            {refs.map((ref, i) => (
              <span key={ref.from}>
                {value.slice(refs[i - 1]?.to ?? 0, ref.from)}
                <span className="rounded-tag bg-[color-mix(in_srgb,var(--ref)_18%,transparent)] text-(--ref)" style={{ "--ref": ref.color } as CSSProperties}>{value.slice(ref.from, ref.to)}</span>
              </span>
            ))}
            {value.slice(refs[refs.length - 1]!.to)}
          </div>
        </div>
      )}
      <input {...input} ref={inputRef} value={value} spellCheck={false} autoComplete="off" onScroll={follow} className={cx("absolute inset-0 size-full border-0 bg-transparent caret-fg outline-none", TEXT, pad, refs.length > 0 ? "text-transparent" : "text-fg")} />
    </div>
  )
}
