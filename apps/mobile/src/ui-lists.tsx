import type { ColorValue } from "react-native"
// Lists on the phone: a card with inset dividers, a row, a section head and a pill of state.
import { Children, Fragment, isValidElement, type ReactNode } from "react"
import { Pressable, type StyleProp, View, type ViewStyle } from "react-native"
import { color, size, space } from "./theme"
import { T, type Tone } from "./ui-text"
import { styles } from "./ui-styles"

// A card (opaque surface, radius 16, hairline). `divided` puts an inset hairline between its children, starting at
// `inset` (the text column: 56 after a 28 face, margin.card for rows without one).
export function Card({ children, divided = false, inset = size.rowInset, style }: { children: ReactNode; divided?: boolean; inset?: number; style?: StyleProp<ViewStyle> }) {
  const items = divided ? Children.toArray(children).filter(isValidElement) : null
  return (
    <View style={[styles.card, style]}>
      {items
        ? items.map((child, i) => (
            <Fragment key={child.key ?? i}>
              {i > 0 && <Divider inset={inset} />}
              {child}
            </Fragment>
          ))
        : children}
    </View>
  )
}

export function Divider({ inset = size.rowInset }: { inset?: number }) {
  return <View style={[styles.divider, { marginLeft: inset }]} />
}

// A row in a card (60 high): a face or icon, the title over a muted sub, the time top right, a trailing slot (a
// status word, a switch, a chevron). Pressable when it has onPress; `selected` is the white 8% fill.
type RowProps = {
  title: string
  sub?: string | undefined
  lead?: ReactNode
  trailing?: ReactNode
  time?: string | undefined
  onPress?: (() => void) | undefined
  label?: string | undefined // the screen reader's name when the title alone isn't enough
  hint?: string | undefined
  strong?: boolean // 600 title (a card with an action)
  subTone?: Tone
  selected?: boolean
  expanded?: boolean // a row that folds others under it
  lines?: number // the sub's lines (1)
}
export function Row({ title, sub, lead, trailing, time, onPress, label, hint, strong = false, subTone = "muted", selected = false, expanded, lines = 1 }: RowProps) {
  const body = (
    <>
      {lead}
      <View style={styles.grow}>
        <T kind="row" strong={strong ? "semibold" : "medium"} numberOfLines={1}>
          {title}
        </T>
        {sub ? (
          <T kind="small" tone={subTone} numberOfLines={lines}>
            {sub}
          </T>
        ) : null}
      </View>
      {time ? (
        <T kind="small" tone="dim" style={styles.time}>
          {time}
        </T>
      ) : null}
      {trailing}
    </>
  )
  const look = [styles.row, selected && styles.selected]
  if (!onPress) return <View style={look}>{body}</View>
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? [title, sub, time].filter(Boolean).join(", ")}
      accessibilityHint={hint}
      accessibilityState={{ selected, expanded }}
      onPress={onPress}
      style={({ pressed }) => [look, pressed && { backgroundColor: color.fillFaint }]}
    >
      {body}
    </Pressable>
  )
}

// A section's head over a card: 15/600 as on the desktop, an optional count beside it, an optional quiet action at the right.
export function Section({ title, count, action }: { title: string; count?: number | string | undefined; action?: { label: string; onPress: () => void; hint?: string } | undefined }) {
  return (
    <View style={styles.section}>
      <T kind="lead" strong="semibold" accessibilityRole="header">
        {title}
        {count !== undefined ? <T kind="section" tone="muted">{`  ${count}`}</T> : null}
      </T>
      <View style={styles.grow} />
      {action && (
        <Pressable accessibilityRole="link" accessibilityLabel={action.label} accessibilityHint={action.hint} onPress={action.onPress} hitSlop={space.m}>
          <T kind="section" tone="muted">
            {action.label}
          </T>
        </Pressable>
      )}
    </View>
  )
}

// A pill of state (Início's "3 pendências"): the faint fill, a hairline, a dot in a tone.
export function Pill({ label, dot }: { label: string; dot?: ColorValue | undefined }) {
  return (
    <View style={styles.pill}>
      {dot ? <View style={[styles.pillDot, { backgroundColor: dot }]} /> : null}
      <T kind="small" tone="secondary">
        {label}
      </T>
    </View>
  )
}
