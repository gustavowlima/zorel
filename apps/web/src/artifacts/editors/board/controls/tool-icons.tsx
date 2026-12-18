// A ZIcon from raw SVG children, for the board's own option glyphs (connector heads and routes).
import type { ZIcon } from "@zorel/icons"
import { createElement, type ReactNode } from "react"

export const stroke = (...children: ReactNode[]): ZIcon =>
  (({ size = 16, strokeWidth = 1.6, className }: { size?: number | string; strokeWidth?: number | string; className?: string }) =>
    createElement("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth, strokeLinecap: "round", strokeLinejoin: "round", className, "aria-hidden": true }, ...children)) as unknown as ZIcon
