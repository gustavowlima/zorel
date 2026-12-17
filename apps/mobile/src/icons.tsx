// Native versions of the same drawings used by the web. The controls supply accessibility labels.
import { Agent, ArrowUp as Up, Brain, Calendar, Check as CheckMark, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock, Close as Cross, CommentIcon, Folder, Globe, House, Inbox, More, Pause, Plus as Add, Sliders, Stop, Warning, type ZNativeIcon, type ZNativeIconProps } from "@zorel/icons/native"
import { View } from "react-native"
import { color as palette } from "./theme"

export const icon = (Icon: ZNativeIcon, size: number, color: ZNativeIconProps["color"]) =>
  ({ size: width = size, color: ink = color }: ZNativeIconProps) => <Icon size={width} color={ink} />

const CHEVRONS = { left: ChevronLeft, right: ChevronRight, up: ChevronUp, down: ChevronDown }
export function Chevron({ direction = "left", size = 16, color = palette.text }: ZNativeIconProps & { direction?: keyof typeof CHEVRONS }) {
  const Icon = CHEVRONS[direction]
  return <Icon size={size} color={color} />
}

export const ArrowUp = icon(Up, 18, palette.onAccent)
export const StopSquare = icon(Stop, 14, palette.onAccent)
export const Check = icon(CheckMark, 14, palette.success)
export const Dots = icon(More, 18, palette.text)
export function Dot({ size = 8, color = palette.accent }: ZNativeIconProps) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
}
export const Plus = icon(Add, 18, palette.text)
export const Close = icon(Cross, 18, palette.text)
export const HomeGlyph = icon(House, 18, palette.secondary)
export const InboxGlyph = icon(Inbox, 18, palette.secondary)
export const BubbleGlyph = icon(CommentIcon, 18, palette.secondary)
export const CompassGlyph = icon(Globe, 18, palette.secondary)
export const AgentGlyph = icon(Agent, 18, palette.secondary)
export const ClockGlyph = icon(Clock, 18, palette.secondary)
export const CalendarGlyph = icon(Calendar, 18, palette.secondary)
export const MemoryGlyph = icon(Brain, 18, palette.secondary)
export const FolderGlyph = icon(Folder, 18, palette.secondary)
export const GearGlyph = icon(Sliders, 18, palette.secondary)
export const PauseGlyph = icon(Pause, 14, palette.secondary)
export const AlertGlyph = icon(Warning, 14, palette.warning)
