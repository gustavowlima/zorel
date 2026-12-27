// The styles shared by the phone's pieces (ui-*.tsx) and the screens that reuse them.
import { StyleSheet } from "react-native"
import { color, face, margin, radius, size, space } from "./theme"

// A segment's height (the segmented control's options).
export const SEGMENT_H = 28

export const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  center: { textAlign: "center" },
  button: { flexDirection: "row", gap: space.s, minHeight: size.touch, paddingHorizontal: space.xl, alignItems: "center", justifyContent: "center", borderRadius: radius.button },
  iconButton: { width: size.send, height: size.send, borderRadius: radius.control, alignItems: "center", justifyContent: "center" },
  card: { backgroundColor: color.surface, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: color.border, overflow: "hidden" },
  divider: { height: 1, marginRight: space.l, backgroundColor: color.border },
  row: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: size.row, paddingVertical: space.s + 2, paddingHorizontal: space.l },
  selected: { backgroundColor: color.fill, borderWidth: 1, borderColor: color.border },
  time: { alignSelf: "flex-start", marginTop: 3 },
  section: { flexDirection: "row", alignItems: "baseline", gap: space.s, paddingHorizontal: space.xs, paddingTop: space.s },
  pill: { flexDirection: "row", alignItems: "center", gap: 6, height: 28, paddingHorizontal: 11, borderRadius: radius.round, backgroundColor: color.fillFaint, borderWidth: 1, borderColor: color.border },
  pillDot: { width: 7, height: 7, borderRadius: 4 },
  switch: { width: 36, height: 20, padding: 2, borderRadius: radius.round, justifyContent: "center" },
  box: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: color.dim, alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: color.accent, borderColor: color.accent },
  knob: { width: 16, height: 16, borderRadius: 8, backgroundColor: color.onAccent },
  field: { gap: space.s },
  input: { minHeight: size.field, borderRadius: radius.control, paddingHorizontal: space.m, backgroundColor: color.field, color: color.text, borderWidth: 1, borderColor: color.borderStrong },
  notice: { flexDirection: "row", alignItems: "center", gap: space.m, marginHorizontal: margin.card, marginVertical: space.s, paddingHorizontal: space.l, paddingVertical: space.m, borderRadius: radius.card, borderWidth: 1, backgroundColor: color.float },
  noticeDot: { width: space.s, height: space.s, borderRadius: space.xs },
  noticeAction: { minHeight: size.touch, justifyContent: "center" },
  sheetBack: { flex: 1, justifyContent: "flex-end", backgroundColor: color.scrim },
  sheet: { backgroundColor: color.raised, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingHorizontal: margin.list, paddingTop: space.s, gap: space.m },
  sheetHead: { alignItems: "center", justifyContent: "center", minHeight: 28 },
  sheetLead: { position: "absolute", left: 0 },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, backgroundColor: color.borderStrong, marginBottom: space.s },
  skeletonRow: { flexDirection: "row", alignItems: "center", gap: space.m },
  skeletonFace: { width: face.xl, height: face.xl, borderRadius: face.xl / 2, backgroundColor: color.surface },
  skeletonLine: { height: space.m, borderRadius: space.m / 2, backgroundColor: color.surface },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.s, padding: margin.connect },
  segments: { flexDirection: "row", alignSelf: "stretch", gap: 2, padding: 3, borderRadius: radius.control, backgroundColor: color.fillFaint, borderWidth: 1, borderColor: color.border },
  segment: { flex: 1, height: SEGMENT_H, paddingHorizontal: space.m, alignItems: "center", justifyContent: "center", borderRadius: radius.segment },
  segmentOn: { backgroundColor: color.controlActive }
})
