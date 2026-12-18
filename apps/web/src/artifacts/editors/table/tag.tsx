// An option as a tag: tinted fill and border, text of the same hue. The palette id picks the hue; an id the palette does not know
// (a file from elsewhere) draws as gray.
import type { Option } from "@zorel/table-core"
import { cx } from "@zorel/ui"

/** Each entry sets `--tag` to the palette's variable (complete class names, so Tailwind finds them). */
const HUES: Readonly<Record<string, string>> = {
  gray: "[--tag:var(--palette-c-gray)]",
  red: "[--tag:var(--palette-c-red)]",
  orange: "[--tag:var(--palette-c-orange)]",
  yellow: "[--tag:var(--palette-c-yellow)]",
  green: "[--tag:var(--palette-c-green)]",
  teal: "[--tag:var(--palette-c-teal)]",
  blue: "[--tag:var(--palette-c-blue)]",
  purple: "[--tag:var(--palette-c-purple)]",
  pink: "[--tag:var(--palette-c-pink)]"
}

export function Tag({ option }: { option: Pick<Option, "label" | "color"> }) {
  const hue = Object.hasOwn(HUES, option.color) ? HUES[option.color] : HUES.gray
  return (
    <span
      data-color={option.color}
      className={cx(hue, "box-border inline-flex h-5.5 max-w-full items-center overflow-hidden rounded-tag border border-[color-mix(in_srgb,var(--tag)_38%,transparent)] bg-[color-mix(in_srgb,var(--tag)_16%,transparent)] px-2 text-label leading-none font-medium text-ellipsis whitespace-nowrap text-[color:color-mix(in_srgb,var(--tag)_68%,var(--color-text))]")}
    >
      {option.label}
    </span>
  )
}
