// The body of a place that reads as stacked sections and cards (Agentes, Rotinas, Memória, Ajustes): the black screen and
// a scroll with the list margin, the canvas's gap between a section head and its card, and room at the end.
import type { ReactNode } from "react"
import { ScrollView, StyleSheet, View } from "react-native"
import { color, margin, space } from "./theme.ts"

export function PlaceScreen({ children }: { children: ReactNode }) {
  return <View style={styles.screen}>{children}</View>
}

export function PlaceScroll({ children }: { children: ReactNode }) {
  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  body: { paddingHorizontal: margin.list, paddingTop: space.xs, paddingBottom: space.xxl * 2, gap: space.m }
})
