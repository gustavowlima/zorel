// The icon of every row of the artifact menus, by the row's id (one table, so "copy" or "delete" looks the same in the
// list, the doc, the sheet and the board). An id with a ":" falls back to the part before it (`color:red` -> `color`).
// No AI icons; a row with no entry gets the neutral dot of the shared menu.
import {
  DistributeH,
  SortAsc,
  SortDesc,
  RowBelow,
  RowAbove,
  BringToFront,
  Person,
  Paste,
  ColumnLeft,
  Copy,
  Download,
  Eraser,
  ExternalLink,
  FilePlus,
  DocumentIcon,
  Frame,
  Grid2x2,
  HistoryIcon,
  ImageIcon,
  ImagePlus,
  Link,
  Unlink,
  Maximize,
  CommentIcon,
  PaintBucket,
  Pencil,
  Plus,
  Refresh,
  Fit,
  Scissors,
  Search,
  SendToBack,
  Share,
  Freeze,
  Note,
  Table,
  Trash,
  TextIcon,
  Undo,
  Upload,
  Calendar,
  CalendarClock,
  CalendarPlus,
  Rectangle,
  ColumnRight,
  Collapse,
  Eye,
  EyeOff,
  Checkbox,
  Filter,
  ListCheck,
  ArrowLeft,
  Close,
  ArrowUp,
  ArrowDown,
  Clipboard,
  ImageDownload,
  Check as CheckIcon,
  FileDownload,
  Lock,
  Unlock,
  PanelLeft,
  PanelRight,
  Width,
  ClearFormat,
  Folder,
  ArrowRight,
  type ZIcon
} from "@zorel/icons"
import { KIND_ICON } from "../../screens/artifacts/kind-icons"
import { COMMANDS, type CommandId } from "../editors/doc/commands"

const ROWS: Readonly<Record<string, ZIcon>> = {
  // the list and the shell
  find: Search, open: ExternalLink, side: PanelRight, share: Share, download: Download, trash: Trash, restore: Undo, delete: Trash, history: HistoryIcon, copy: Copy,
  "as-sheet": Table, "new:table": KIND_ICON.table, "new:document": KIND_ICON.document, "new:sheet": KIND_ICON.sheet, "new:board": KIND_ICON.board, upload: Upload, agent: Person, "new:folder": Folder, move: ArrowRight,
  // all editors
  chat: CommentIcon, ask: CommentIcon, "ask-agent": CommentIcon, cut: Scissors, paste: Paste, clear: Eraser, edit: Pencil, duplicate: Copy, new: Plus,
  // the document
  rename: Pencil, link: Link, pageLink: Link, wrapDetails: Collapse, pages: PanelLeft,
  editLink: Link, openLink: ExternalLink, removeLink: Unlink, imageAlt: Pencil, imageRemove: Trash, table: Table, image: ImageIcon, wide: DistributeH,
  rowBefore: RowAbove, rowAfter: RowBelow, colBefore: ColumnLeft, colAfter: ColumnRight, rowDelete: Trash, colDelete: Trash, tableDelete: Trash,
  "field:updatedAt": CalendarClock, "field:createdAt": CalendarPlus, "field:today": Calendar,
  // the sheet
  "sort-asc": SortAsc, "sort-desc": SortDesc, "freeze-row": Freeze, "freeze-col": Freeze, unfreeze: Freeze, "col-left": ColumnLeft, "col-right": ColumnRight,
  "col-delete": Trash, "row-above": RowAbove, "row-below": RowBelow, "row-delete": Trash, "tab-rename": Pencil, "tab-add": Plus, "tab-delete": Trash, "clear-format": ClearFormat, "col-width-reset": Width,
  "row-hide": EyeOff, "col-hide": EyeOff, "row-unhide": Eye, "col-unhide": Eye, "row-up": ArrowUp, "row-down": ArrowDown, "col-back": ArrowLeft, "col-forward": ArrowRight, "col-size": Width,
  filter: Filter, list: ListCheck, checkbox: Checkbox, rules: PaintBucket, "google-sheets": ExternalLink, "download-xlsx": Download, "download-csv": FileDownload,
  // the table
  "sort-clear": Close, hide: EyeOff, "field-delete": Trash, "record-delete": Trash,
  // the board
  "embed-open": ExternalLink, "embed-refresh": Refresh,
  "pin-open": CommentIcon, "pin-resolve": CheckIcon, "pin-reopen": Undo, "pin-delete": Trash,
  comment: CommentIcon, "comment-here": CommentIcon, front: BringToFront, back: SendToBack, forward: ArrowUp, backward: ArrowDown, "paste-replace": Clipboard, "copy-png": ImageDownload, "export-png": FileDownload, "export-svg": FileDownload, "copy-link": Link, lock: Lock, unlock: Unlock, "unlock-all": Unlock, color: PaintBucket, "new:note": Note, "new:text": TextIcon, "new:rect": Rectangle, "new:frame": Frame, "new:image": ImagePlus, fit: Fit,
  // chat panel and filters
  all: Grid2x2, people: Person, agents: Person
}

/** The icon for a menu row id, if the table has one. */
export function menuIcon(id: string): ZIcon | undefined {
  const block = id.startsWith("to:") ? id.slice(3) : id
  if (block in COMMANDS) return COMMANDS[block as CommandId].icon
  return ROWS[id] ?? ROWS[id.split(":")[0] ?? id]
}
