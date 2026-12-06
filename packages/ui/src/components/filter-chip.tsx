/** A type filter with its count; `selected` is exposed as `aria-pressed`. */
export function FilterChip({ label, count, selected, onPress }: { label: string; count?: number; selected?: boolean; onPress: () => void }) {
  return (
    <button type="button" className="zr-chip" aria-pressed={selected ?? false} onClick={onPress}>
      <span>{label}</span>
      {count !== undefined && <span className="zr-chip-count">{count}</span>}
    </button>
  )
}
