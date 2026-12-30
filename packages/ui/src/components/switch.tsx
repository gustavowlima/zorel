import type { ReactNode } from "react"
import { Switch as AriaSwitch, type SwitchProps as AriaSwitchProps } from "react-aria-components"
import { cx } from "../cx"

export function Switch({ children, className, ...props }: Omit<AriaSwitchProps, "children" | "className"> & { children: ReactNode; className?: string }) {
  return (
    <AriaSwitch {...props} className={cx("zr-switch group inline-flex items-center gap-3 data-[disabled]:opacity-50", className)}>
      <span className="zr-switch-track h-5 w-9 flex-none touch:h-6 touch:w-11 rounded-full bg-border-field-hover p-0.5 transition-colors duration-(--dur) group-data-[selected]:bg-primary">
        <span className="zr-switch-thumb block h-4 w-4 touch:size-5 rounded-full bg-on-accent group-data-[selected]:bg-on-primary shadow-knob transition-[translate,width] duration-(--dur) ease-out group-data-[pressed]:w-5 touch:group-data-[pressed]:w-6 group-data-[selected]:translate-x-4 touch:group-data-[selected]:translate-x-5 group-data-[selected]:group-data-[pressed]:translate-x-3 touch:group-data-[selected]:group-data-[pressed]:translate-x-4 motion-reduce:transition-none" />
      </span>
      {children}
    </AriaSwitch>
  )
}
