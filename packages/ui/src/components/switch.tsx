import type { ReactNode } from "react"
import { Switch as AriaSwitch, type SwitchProps as AriaSwitchProps } from "react-aria-components"
import { cx } from "../cx"

export function Switch({ children, className, ...props }: Omit<AriaSwitchProps, "children" | "className"> & { children: ReactNode; className?: string }) {
  return (
    <AriaSwitch {...props} className={cx("zr-switch group inline-flex items-center gap-3", className)}>
      <span className="zr-switch-track h-5 w-9 flex-none rounded-full bg-border-field-hover p-0.5 transition-colors duration-150 group-data-[selected]:bg-accent">
        <span className="zr-switch-thumb block size-4 rounded-full bg-on-accent transition-transform duration-150 ease-out group-data-[selected]:translate-x-4" />
      </span>
      {children}
    </AriaSwitch>
  )
}
