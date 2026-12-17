import type { CSSProperties, ComponentPropsWithoutRef, ReactElement, ReactNode } from "react"

export type ZIconProps = Omit<ComponentPropsWithoutRef<"svg">, "width" | "height" | "viewBox" | "stroke" | "strokeWidth" | "color" | "fill"> & {
  /** display size in px; the one 24 drawing is scaled to it (ICONS.md, Sizes), default 16 */
  size?: number | string
  /** accepted and ignored: the set has no filled state (ICONS.md); a selected state is styled with colour and background at the call site */
  filled?: boolean
  /** the icon colour (CSS `color`; the drawing uses currentColor), default: the inherited colour */
  color?: string
  /** a title: the icon becomes role="img" and is announced; without it (or an aria-label) the icon is aria-hidden */
  title?: string
  /** ignored: the weight is part of each drawing (kept so a call site written for a stroke-weight prop still compiles) */
  strokeWidth?: number | string
  /** ignored, like strokeWidth */
  absoluteStrokeWidth?: boolean
  /** ignored, like filled */
  fill?: string
}

/** the call signature the app uses for an icon component: a drop-in for the library type it replaces */
export type ZIcon = (props: ZIconProps) => ReactElement

export type WebDrawing = Readonly<{ stroke: number; body: ReactNode }>

export const makeIcon = (name: string, d: WebDrawing): ZIcon => {
  // biome-ignore lint/correctness/noComponentHookFactories: one component per generated icon, created once at import
  const Icon: ZIcon = ({ size = 16, filled: _f, color, title, strokeWidth: _w, absoluteStrokeWidth: _a, fill: _fill, className, style, "aria-hidden": hidden, "aria-label": label, ...rest }) => {
    const labelled = Boolean(title || label)
    const css: CSSProperties | undefined = color || style ? { ...(color ? { color } : null), ...style } : undefined
    return (
      <svg
        role={labelled ? "img" : undefined}
        {...rest}
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={d.stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        style={css}
        aria-label={label}
        aria-hidden={labelled ? undefined : (hidden ?? true)}
        data-icon={name}
      >
        {title ? <title>{title}</title> : null}
        {d.body}
      </svg>
    )
  }
  Object.defineProperty(Icon, "name", { value: `Icon(${name})` })
  return Icon
}
