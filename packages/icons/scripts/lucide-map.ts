// The map from every name the repo imported from the old icon package to the Zorel icon id. COMPLETE: there is no name without a target
// (an import of a name that is not here is reported by scripts/migrate.ts and fails src/migrate.test.ts). The codemod is scripts/migrate.ts.
// Several old names share one id (Link and Link2, Home and House); approximate mappings are listed in MIGRATION.md.
import { ICON_NAMES } from "../src/names"

export const MAP: Readonly<Record<string, string>> = {
  AlarmClock: "clock", AlertCircle: "error", AlertTriangle: "warning", AlignCenter: "align-center", AlignCenterHorizontal: "align-objects-middle", AlignCenterVertical: "align-objects-center",
  AlignEndHorizontal: "align-objects-bottom", AlignEndVertical: "align-objects-right", AlignHorizontalDistributeCenter: "distribute-h", AlignHorizontalSpaceBetween: "distribute-h", AlignLeft: "align-left", AlignRight: "align-right",
  AlignStartHorizontal: "align-objects-top", AlignStartVertical: "align-objects-left", AlignVerticalDistributeCenter: "distribute-v", AppWindow: "panel-top", Archive: "archive",
  ArrowDown: "arrow-down", ArrowDownAZ: "sort-asc", ArrowDownToLine: "row-below", ArrowLeft: "arrow-left", ArrowRight: "arrow-right", ArrowUp: "arrow-up", ArrowUpAZ: "sort-desc", ArrowUpToLine: "row-above",
  AtSign: "mention", Ban: "ban", Baseline: "text-color", Bell: "bell", Bold: "bold", Box: "package", Brain: "brain", BringToFront: "bring-to-front",
  Calendar: "calendar", CalendarClock: "calendar-clock", CalendarDays: "calendar", CalendarPlus: "calendar-plus", CaseSensitive: "match-case", ChartColumn: "chart",
  Check: "check", ChevronDown: "chevron-down", ChevronLeft: "chevron-left", ChevronRight: "chevron-right", ChevronUp: "chevron-up", ChevronsDownUp: "collapse",
  CircleAlert: "error", CircleCheck: "success", CircleChevronDown: "select", CircleHelp: "help", CircleStop: "stop", CircleUser: "person", CircleX: "error",
  ClipboardCopy: "clipboard", ClipboardPaste: "paste", Clock: "clock", CloudOff: "cloud-off", Code: "code", Code2: "code", Columns2: "column-left", Columns3: "column-right",
  Copy: "copy", CornerDownRight: "corner-down-right", CornerUpLeft: "corner-up-left", Cpu: "chip", Crosshair: "locate", Database: "database", DecimalsArrowLeft: "decimals-fewer", DecimalsArrowRight: "decimals-more", Dot: "dot",
  Download: "download", Ellipsis: "more", Eraser: "eraser", ExternalLink: "external-link", Eye: "eye", EyeOff: "eye-off",
  File: "file", FileCode: "file", FileDiff: "diff", FileDown: "file-download", FileImage: "file-image", FileJson: "file", FilePlus: "file-plus", FileText: "document", FileX: "file-x",
  Filter: "filter", Folder: "folder", FolderOpen: "folder-open", Frame: "frame", Funnel: "filter", Gauge: "gauge", GitBranch: "branch", GitPullRequest: "pull-request", Globe: "globe",
  Grid2x2: "grid-2x2", Grid3x3: "grid-3x3", GripVertical: "grip", Group: "group", Hand: "hand", Hash: "hash", Heading1: "heading-1", Heading2: "heading-2", Heading3: "heading-3",
  Highlighter: "highlighter", History: "history", Home: "house", House: "house", Image: "image", ImageDown: "image-download", ImageIcon: "image", ImagePlus: "image-plus", Inbox: "inbox", Info: "info", Italic: "italic",
  KeyRound: "key", Laptop: "laptop", Layers: "layers", LayoutDashboard: "board", LayoutGrid: "grid-2x2", Link: "link", Link2: "link", Link2Off: "unlink", List: "list", ListChecks: "list-check", ListOrdered: "list-ordered",
  Lock: "lock", LockKeyholeOpen: "unlock", LockOpen: "unlock", Mail: "mail", Maximize: "maximize", Maximize2: "maximize", MessageCircle: "comment", MessageCirclePlus: "comment-plus",
  MessageSquare: "comment", MessageSquarePlus: "comment-plus", Minimize2: "collapse", Minus: "minus", MoreHorizontal: "more", MousePointer2: "cursor", MousePointerClick: "cursor", MoveHorizontal: "width",
  Orbit: "agent", PaintBucket: "paint-bucket", Palette: "paint-bucket", PanelBottom: "panel-bottom", PanelLeft: "panel-left", PanelLeftClose: "panel-left", PanelLeftOpen: "panel-left", PanelRight: "panel-right", PanelTop: "panel-top",
  Paperclip: "paperclip", Pause: "pause", Pencil: "pencil", PictureInPicture2: "embed", Pilcrow: "pilcrow", Pin: "pin", PinOff: "pin-off", Play: "play", Plug: "plug", Plus: "plus", Puzzle: "puzzle", Quote: "quote",
  Redo2: "redo", RefreshCw: "refresh", Regex: "regex", RemoveFormatting: "clear-format", Repeat: "repeat", RotateCcw: "rotate-left", RotateCw: "rotate-right", Rows2: "row-below",
  Save: "save", Scan: "fit", Scissors: "scissors", Search: "search", Send: "send", SendToBack: "send-to-back", Server: "server", Settings: "sliders", Share2: "share", Sheet: "sheet",
  Shield: "shield", ShieldAlert: "shield-alert", ShieldCheck: "shield-check", Sigma: "sigma", SlidersHorizontal: "sliders", Smartphone: "smartphone", Snowflake: "freeze", Sparkles: "agent", Spline: "curve", Split: "split",
  Square: "rectangle", SquareCheck: "checkbox", SquareDashed: "rectangle", SquarePen: "pencil", SquareRoundCorner: "corner-radius", SquareTerminal: "terminal-window", StickyNote: "note", Strikethrough: "strikethrough",
  Sun: "sun", Table: "table", Table2: "table", Terminal: "terminal", Trash2: "trash", TriangleAlert: "warning", Type: "text", Underline: "underline", Undo2: "undo", Ungroup: "ungroup", Unlink: "unlink",
  Upload: "upload", UserPen: "person", Users: "people", WholeWord: "whole-word", Wrench: "wrench", WrapText: "wrap-text", X: "close", Zap: "bolt", ZoomIn: "zoom-in", ZoomOut: "zoom-out"
}

/** the type names of the old package and what replaces them, per target (web: @zorel/icons, native: @zorel/icons/native) */
export const TYPE_MAP: Readonly<Record<"web" | "native", Readonly<Record<string, string>>>> = {
  web: { LucideIcon: "ZIcon", LucideProps: "ZIconProps" },
  native: { LucideIcon: "ZNativeIcon", LucideProps: "ZNativeIconProps" }
}

export { pascal } from "./naming"

/** ids in the map that do not exist in the set (must be empty) */
export const brokenTargets = () => [...new Set(Object.values(MAP).filter((v) => !(ICON_NAMES as readonly string[]).includes(v)))]
