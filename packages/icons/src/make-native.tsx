import type { ComponentProps, ReactElement, ReactNode } from "react"
import Svg from "react-native-svg"

type IconColor = NonNullable<ComponentProps<typeof Svg>["stroke"]>

export type ZNativeIconProps = {
  /** display size in dp; the one 24 drawing is scaled to it, default 20 */
  size?: number
  /** stroke colour, default black */
  color?: IconColor | undefined
  /** accepted and ignored: the set has no filled state (ICONS.md) */
  filled?: boolean
  /** ignored: the weight is part of each drawing */
  strokeWidth?: number | string
  /** ignored, like strokeWidth */
  absoluteStrokeWidth?: boolean
}

export type ZNativeIcon = (props: ZNativeIconProps) => ReactElement

export type NativeDrawing = (color: IconColor) => Readonly<{ stroke: number; body: ReactNode }>

export const makeNativeIcon = (name: string, drawing: NativeDrawing): ZNativeIcon => {
  // biome-ignore lint/correctness/noComponentHookFactories: one component per generated icon, created once at import
  const Icon: ZNativeIcon = ({ size = 20, color = "#000" }) => {
    const d = drawing(color)
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={d.stroke} strokeLinecap="round" strokeLinejoin="round">
        {d.body}
      </Svg>
    )
  }
  Object.defineProperty(Icon, "name", { value: `Icon(${name})` })
  return Icon
}
