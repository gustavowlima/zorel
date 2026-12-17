# Migration: old icon package -> @zorel/icons

The map (`scripts/lucide-map.ts`) is complete: every name the apps imported has a target (217 names, 184 icons). `bun run migrate -- <path...> [--dry-run]` rewrites the imports and renames the identifiers (see ICONS.md, Migration). Stage 3b runs it on `apps/web` and `packages/ui`; `apps/mobile` imports nothing from the old package.

## Behaviour changes to handle

- `strokeWidth` and `absoluteStrokeWidth` are accepted and ignored (weights are in the drawings). Remove the prop at call sites when convenient.
- Sizes: under 18 -> the 16 drawing, 18 to 21 -> 20, 22 and up -> 24. Each drawing is pixel-exact only at its own size, so pick the call-site size from 16, 20 and 24. Native: default 20.
- Colour: web icons use `currentColor` (or the `color` prop); native takes `color`.
- Selected state: `filled` and `fill` are accepted and ignored (the set has no fills). Style a selected icon with colour and a background at the call site.
- Components named like a browser global get the suffix `Icon` (`ErrorIcon`, `DocumentIcon`, `ImageIcon`, `FileIcon`, `TextIcon`, `CommentIcon`, `HistoryIcon`).
- Local icon factories keep working until redrawn: `apps/web/src/artifacts/editors/board/controls/shape-icons.tsx`, `connector-icons.tsx`, `tool-icons.tsx` draw from other tables (their `LucideIcon` type becomes `ZIcon`).
- Merged names (same drawing): `Link` and `Link2`, `Code` and `Code2`, `Filter` and `Funnel`, `Ellipsis` and `MoreHorizontal`, `Image` and `ImageIcon`, `Home` and `House`, `Trash2`, `FileText` -> `document`. Review menus where two of them were shown together.
- Approximate mappings to confirm: `AlertCircle` / `CircleAlert` -> `error` (the old glyph was an exclamation mark in a circle; the new one is a cross), `AlignHorizontalSpaceBetween` -> `distribute-h` (the doc "wide" row should use `width`), `Sparkles` -> `agent` (hexagon, never a sparkle), `Orbit` -> `agent`, `Palette` -> `paint-bucket`, `Settings` -> `sliders`, `Rows2` / `Columns2` / `Columns3` -> the row and column insert icons, `Minimize2` -> `collapse`, `PanelLeftClose` / `PanelLeftOpen` -> `panel-left`, `SquareDashed` -> `rectangle`, `UserPen` -> `person`, `Box` -> `package`, `Send` -> `send` (arrow in a square, not a plane), `Zap` -> `bolt`, `Layers` -> `layers`, `Sun` -> `sun`.

## The map

| Old names | Id | Component |
|---|---|---|
| Orbit, Sparkles | `agent` | `Agent` |
| AlignCenter | `align-center` | `AlignCenter` |
| AlignLeft | `align-left` | `AlignLeft` |
| AlignEndHorizontal | `align-objects-bottom` | `AlignObjectsBottom` |
| AlignCenterVertical | `align-objects-center` | `AlignObjectsCenter` |
| AlignStartVertical | `align-objects-left` | `AlignObjectsLeft` |
| AlignCenterHorizontal | `align-objects-middle` | `AlignObjectsMiddle` |
| AlignEndVertical | `align-objects-right` | `AlignObjectsRight` |
| AlignStartHorizontal | `align-objects-top` | `AlignObjectsTop` |
| AlignRight | `align-right` | `AlignRight` |
| Archive | `archive` | `Archive` |
| ArrowDown | `arrow-down` | `ArrowDown` |
| ArrowLeft | `arrow-left` | `ArrowLeft` |
| ArrowRight | `arrow-right` | `ArrowRight` |
| ArrowUp | `arrow-up` | `ArrowUp` |
| Ban | `ban` | `Ban` |
| Bell | `bell` | `Bell` |
| LayoutDashboard | `board` | `Board` |
| Bold | `bold` | `Bold` |
| Zap | `bolt` | `Bolt` |
| Brain | `brain` | `Brain` |
| GitBranch | `branch` | `Branch` |
| BringToFront | `bring-to-front` | `BringToFront` |
| Calendar, CalendarDays | `calendar` | `Calendar` |
| CalendarClock | `calendar-clock` | `CalendarClock` |
| CalendarPlus | `calendar-plus` | `CalendarPlus` |
| ChartColumn | `chart` | `Chart` |
| Check | `check` | `Check` |
| SquareCheck | `checkbox` | `Checkbox` |
| ChevronDown | `chevron-down` | `ChevronDown` |
| ChevronLeft | `chevron-left` | `ChevronLeft` |
| ChevronRight | `chevron-right` | `ChevronRight` |
| ChevronUp | `chevron-up` | `ChevronUp` |
| Cpu | `chip` | `Chip` |
| RemoveFormatting | `clear-format` | `ClearFormat` |
| ClipboardCopy | `clipboard` | `Clipboard` |
| AlarmClock, Clock | `clock` | `Clock` |
| X | `close` | `Close` |
| CloudOff | `cloud-off` | `CloudOff` |
| Code, Code2 | `code` | `Code` |
| ChevronsDownUp, Minimize2 | `collapse` | `Collapse` |
| Columns2 | `column-left` | `ColumnLeft` |
| Columns3 | `column-right` | `ColumnRight` |
| MessageCircle, MessageSquare | `comment` | `CommentIcon` |
| MessageCirclePlus, MessageSquarePlus | `comment-plus` | `CommentPlus` |
| Copy | `copy` | `Copy` |
| CornerDownRight | `corner-down-right` | `CornerDownRight` |
| SquareRoundCorner | `corner-radius` | `CornerRadius` |
| MousePointer2, MousePointerClick | `cursor` | `Cursor` |
| Spline | `curve` | `Curve` |
| Database | `database` | `Database` |
| DecimalsArrowLeft | `decimals-fewer` | `DecimalsFewer` |
| DecimalsArrowRight | `decimals-more` | `DecimalsMore` |
| FileDiff | `diff` | `Diff` |
| AlignHorizontalDistributeCenter, AlignHorizontalSpaceBetween | `distribute-h` | `DistributeH` |
| AlignVerticalDistributeCenter | `distribute-v` | `DistributeV` |
| FileText | `document` | `DocumentIcon` |
| Dot | `dot` | `Dot` |
| Download | `download` | `Download` |
| PictureInPicture2 | `embed` | `Embed` |
| Eraser | `eraser` | `Eraser` |
| AlertCircle, CircleAlert, CircleX | `error` | `ErrorIcon` |
| ExternalLink | `external-link` | `ExternalLink` |
| Eye | `eye` | `Eye` |
| EyeOff | `eye-off` | `EyeOff` |
| File, FileCode, FileJson | `file` | `FileIcon` |
| FileDown | `file-download` | `FileDownload` |
| FileImage | `file-image` | `FileImage` |
| FilePlus | `file-plus` | `FilePlus` |
| FileX | `file-x` | `FileX` |
| Filter, Funnel | `filter` | `Filter` |
| Scan | `fit` | `Fit` |
| Folder | `folder` | `Folder` |
| FolderOpen | `folder-open` | `FolderOpen` |
| Frame | `frame` | `Frame` |
| Snowflake | `freeze` | `Freeze` |
| Gauge | `gauge` | `Gauge` |
| Globe | `globe` | `Globe` |
| Grid2x2, LayoutGrid | `grid-2x2` | `Grid2x2` |
| Grid3x3 | `grid-3x3` | `Grid3x3` |
| GripVertical | `grip` | `Grip` |
| Group | `group` | `Group` |
| Hand | `hand` | `Hand` |
| Hash | `hash` | `Hash` |
| Heading1 | `heading-1` | `Heading1` |
| Heading2 | `heading-2` | `Heading2` |
| Heading3 | `heading-3` | `Heading3` |
| CircleHelp | `help` | `Help` |
| Highlighter | `highlighter` | `Highlighter` |
| History | `history` | `HistoryIcon` |
| Home, House | `house` | `House` |
| Image, ImageIcon | `image` | `ImageIcon` |
| ImageDown | `image-download` | `ImageDownload` |
| ImagePlus | `image-plus` | `ImagePlus` |
| Inbox | `inbox` | `Inbox` |
| Info | `info` | `Info` |
| Italic | `italic` | `Italic` |
| KeyRound | `key` | `Key` |
| Laptop | `laptop` | `Laptop` |
| Layers | `layers` | `Layers` |
| Link, Link2 | `link` | `Link` |
| List | `list` | `List` |
| ListChecks | `list-check` | `ListCheck` |
| ListOrdered | `list-ordered` | `ListOrdered` |
| Crosshair | `locate` | `Locate` |
| Lock | `lock` | `Lock` |
| Mail | `mail` | `Mail` |
| CaseSensitive | `match-case` | `MatchCase` |
| Maximize, Maximize2 | `maximize` | `Maximize` |
| AtSign | `mention` | `Mention` |
| Minus | `minus` | `Minus` |
| Ellipsis, MoreHorizontal | `more` | `More` |
| StickyNote | `note` | `Note` |
| Box | `package` | `Package` |
| PaintBucket, Palette | `paint-bucket` | `PaintBucket` |
| PanelBottom | `panel-bottom` | `PanelBottom` |
| PanelLeft, PanelLeftClose, PanelLeftOpen | `panel-left` | `PanelLeft` |
| PanelRight | `panel-right` | `PanelRight` |
| AppWindow, PanelTop | `panel-top` | `PanelTop` |
| Paperclip | `paperclip` | `Paperclip` |
| ClipboardPaste | `paste` | `Paste` |
| Pause | `pause` | `Pause` |
| Pencil, SquarePen | `pencil` | `Pencil` |
| Users | `people` | `People` |
| CircleUser, UserPen | `person` | `Person` |
| Pilcrow | `pilcrow` | `Pilcrow` |
| Pin | `pin` | `Pin` |
| PinOff | `pin-off` | `PinOff` |
| Play | `play` | `Play` |
| Plug | `plug` | `Plug` |
| Plus | `plus` | `Plus` |
| GitPullRequest | `pull-request` | `PullRequest` |
| Puzzle | `puzzle` | `Puzzle` |
| Quote | `quote` | `Quote` |
| Square, SquareDashed | `rectangle` | `Rectangle` |
| Redo2 | `redo` | `Redo` |
| RefreshCw | `refresh` | `Refresh` |
| Regex | `regex` | `Regex` |
| Repeat | `repeat` | `Repeat` |
| RotateCcw | `rotate-left` | `RotateLeft` |
| RotateCw | `rotate-right` | `RotateRight` |
| ArrowUpToLine | `row-above` | `RowAbove` |
| ArrowDownToLine, Rows2 | `row-below` | `RowBelow` |
| Save | `save` | `Save` |
| Scissors | `scissors` | `Scissors` |
| Search | `search` | `Search` |
| CircleChevronDown | `select` | `Select` |
| Send | `send` | `Send` |
| SendToBack | `send-to-back` | `SendToBack` |
| Server | `server` | `Server` |
| Share2 | `share` | `Share` |
| Sheet | `sheet` | `Sheet` |
| Shield | `shield` | `Shield` |
| ShieldAlert | `shield-alert` | `ShieldAlert` |
| ShieldCheck | `shield-check` | `ShieldCheck` |
| Sigma | `sigma` | `Sigma` |
| Settings, SlidersHorizontal | `sliders` | `Sliders` |
| Smartphone | `smartphone` | `Smartphone` |
| ArrowDownAZ | `sort-asc` | `SortAsc` |
| ArrowUpAZ | `sort-desc` | `SortDesc` |
| Split | `split` | `Split` |
| CircleStop | `stop` | `Stop` |
| Strikethrough | `strikethrough` | `Strikethrough` |
| CircleCheck | `success` | `Success` |
| Sun | `sun` | `Sun` |
| Table, Table2 | `table` | `Table` |
| Terminal | `terminal` | `Terminal` |
| SquareTerminal | `terminal-window` | `TerminalWindow` |
| Type | `text` | `TextIcon` |
| Baseline | `text-color` | `TextColor` |
| Trash2 | `trash` | `Trash` |
| Underline | `underline` | `Underline` |
| Undo2 | `undo` | `Undo` |
| Ungroup | `ungroup` | `Ungroup` |
| Link2Off, Unlink | `unlink` | `Unlink` |
| LockKeyholeOpen, LockOpen | `unlock` | `Unlock` |
| Upload | `upload` | `Upload` |
| AlertTriangle, TriangleAlert | `warning` | `Warning` |
| WholeWord | `whole-word` | `WholeWord` |
| MoveHorizontal | `width` | `Width` |
| WrapText | `wrap-text` | `WrapText` |
| Wrench | `wrench` | `Wrench` |
| ZoomIn | `zoom-in` | `ZoomIn` |
| ZoomOut | `zoom-out` | `ZoomOut` |
