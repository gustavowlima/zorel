import type { ReactNode } from "react"
import { Switch as AriaSwitch, type SwitchProps as AriaSwitchProps } from "react-aria-components"

export function Switch({ children, ...props }: Omit<AriaSwitchProps, "children"> & { children: ReactNode }) {
  return (
    <AriaSwitch {...props} className="zr-switch">
      <span className="zr-switch-track"><span className="zr-switch-thumb" /></span>
      {children}
    </AriaSwitch>
  )
}
