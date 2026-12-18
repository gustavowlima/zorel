import { Branch, Cursor, FileIcon, Lock, PullRequest, Search, Terminal } from "@zorel/icons/native"
import type { ReactNode } from "react"
import { type ColorValue, StyleSheet, View } from "react-native"
import { icon } from "./icons"
import { color, radius, space } from "./theme"

export const BranchGlyph = icon(Branch, 15, color.secondary)
export const PrGlyph = icon(PullRequest, 15, color.secondary)
export const FileGlyph = icon(FileIcon, 15, color.secondary)
export const LockGlyph = icon(Lock, 13, color.muted)
export const PromptGlyph = icon(Terminal, 18, color.secondary)
export const PointerGlyph = icon(Cursor, 18, color.accent)
export const SearchGlyph = icon(Search, 16, color.dim)

export const TILE = space.xxl + space.xs
export function Tile({ children, tint = color.fillFaint }: { children: ReactNode; tint?: ColorValue }) {
  return <View style={[styles.tile, { backgroundColor: tint }]}>{children}</View>
}

const styles = StyleSheet.create({
  tile: { width: TILE, height: TILE, borderRadius: radius.control - space.xs + 1, alignItems: "center", justifyContent: "center" }
})
