// The closed value sets of the style model v1.1 (spec 044 board addendum, section 3). One table: the editor controls, the
// json reader, the ops validators and the agent tool errors all read these, so a value cannot be valid for one and not the other.

export const HEADS = ["none", "arrow", "open", "triangle", "dot", "diamond", "bar"] as const
export const SHAPE_KINDS = ["rect", "square", "ellipse", "diamond", "triangle", "triangle-down", "hexagon", "pentagon", "parallelogram", "cylinder", "document", "chevron", "speech"] as const
export const SIDES = ["top", "right", "bottom", "left", "auto"] as const

export const STYLE_ENUMS = {
  strokeWidth: ["thin", "regular", "bold", "heavy"],
  strokeStyle: ["solid", "dashed", "dotted", "none"],
  fill: ["solid", "subtle", "none"],
  corner: ["sharp", "rounded", "pill"],
  fontSize: ["auto", "s", "m", "l", "xl"],
  textAlign: ["left", "center", "right"],
  font: ["sans", "serif", "mono", "hand"],
  weight: ["regular", "medium", "bold"],
  shape: SHAPE_KINDS,
  route: ["straight", "elbow", "curved"],
  startHead: HEADS,
  endHead: HEADS,
  locked: ["all", "background"],
  noteSize: ["card", "square", "wide"],
  side: SIDES
} as const

export type EnumField = keyof typeof STYLE_ENUMS
export type EnumValue<F extends EnumField> = (typeof STYLE_ENUMS)[F][number]

export type StrokeWidth = EnumValue<"strokeWidth">
export type StrokeStyle = EnumValue<"strokeStyle">
export type FillMode = EnumValue<"fill">
export type Corner = EnumValue<"corner">
export type FontSize = EnumValue<"fontSize">
export type TextAlign = EnumValue<"textAlign">
export type FontFamily = EnumValue<"font">
export type FontWeight = EnumValue<"weight">
export type ShapeKind = (typeof SHAPE_KINDS)[number]
export type Route = EnumValue<"route">
export type Head = (typeof HEADS)[number]
export type LockMode = EnumValue<"locked">
export type NoteSize = EnumValue<"noteSize">

export const isEnum = <F extends EnumField>(field: F, v: unknown): v is EnumValue<F> => (STYLE_ENUMS[field] as readonly unknown[]).includes(v)
/** The valid values of a field, for error messages an agent can act on. */
export const listOf = (field: EnumField): string => STYLE_ENUMS[field].join("|")
