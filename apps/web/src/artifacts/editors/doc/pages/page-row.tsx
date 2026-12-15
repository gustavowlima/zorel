// One page in the list: its name (a button that opens it, or the in-place rename field), the row's "…" button on hover, and
// drag to reorder. A reader gets the name and the "…" (copy link) only.
import type { PageEntry } from "@zorel/doc-core";
import { InlineInput, Tooltip, cx } from "@zorel/ui";
import { ChevronRight, DocumentIcon, More } from "@zorel/icons";
import type { ReactNode } from "react";
import { Button as AriaButton } from "react-aria-components";
import { m } from "../messages";
import { halfOf, pageLabel } from "./page-model";

export type DropMark = "before" | "after" | null;

const ROW = "group/row relative flex items-center gap-0.5 rounded-item focus-within:bg-hover hover:bg-hover data-[active]:bg-accent-soft data-[active]:text-accent-text";
/** The insertion line at the edge the dragged page would land on. */
const DROP = {
  before: "before:absolute before:inset-x-2 before:-top-px before:h-0.5 before:rounded-seg before:bg-accent before:content-['']",
  after: "after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-seg after:bg-accent after:content-['']",
} as const;
const MAIN = "flex h-(--control-h-sm) min-w-0 flex-1 cursor-default items-center gap-2 bg-transparent px-2 text-left text-small text-inherit outline-none";
const ICON = "flex-none text-fg-muted group-data-[active]/row:text-inherit";

interface Props {
  page: PageEntry;
  active: boolean;
  canEdit: boolean;
  renaming: boolean;
  dropMark: DropMark;
  expanded: boolean;
  onToggle: () => void;
  /** The page's sections, drawn under the row when it is expanded. */
  children?: ReactNode;
  onOpen: () => void;
  onMenu: (at: Element) => void;
  onContextMenu: (x: number, y: number) => void;
  onRename: (title: string | null) => void;
  onDragStart: () => void;
  onDragOver: (half: "before" | "after") => void;
  onDrop: () => void;
  onDragEnd: () => void;
}

export function PageRow({
  page,
  active,
  canEdit,
  renaming,
  dropMark,
  expanded,
  onToggle,
  children,
  onOpen,
  onMenu,
  onContextMenu,
  onRename,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: Props) {
  return (
    <li role="none">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: drag and context-menu handlers are pointer shortcuts; the row's own buttons and the page actions are the keyboard path. */}
      <div
        data-part="page-row"
        className={cx(ROW, dropMark && DROP[dropMark])}
        data-active={active || undefined}
        data-drop={dropMark ?? undefined}
        draggable={canEdit && !renaming}
        onDragStart={(event) => {
          event.dataTransfer.setData("text/plain", page.id)
          event.dataTransfer.effectAllowed = "move"
          onDragStart()
        }}
        onDragOver={(event) => {
          event.preventDefault();
          const box = event.currentTarget.getBoundingClientRect();
          onDragOver(halfOf(event.clientY, box.top, box.height));
        }}
        onDrop={(event) => (event.preventDefault(), onDrop())}
        onDragEnd={onDragEnd}
        onContextMenu={(event) => (
          event.preventDefault(),
          onContextMenu(event.clientX, event.clientY)
        )}
      >
        <Tooltip text={expanded ? m("pageCollapse") : m("pageExpand")}>
          <AriaButton
            className="zr-tool doc-page-toggle group/toggle"
            aria-label={expanded ? m("pageCollapse") : m("pageExpand")}
            aria-expanded={expanded}
            onPress={onToggle}
          >
            <ChevronRight size={14} aria-hidden className="transition-transform duration-150 ease-out group-aria-expanded/toggle:rotate-90 motion-reduce:transition-none" />
          </AriaButton>
        </Tooltip>
        {renaming ? (
          <span className={MAIN}>
            <DocumentIcon size={16} aria-hidden className={ICON} />
            <InlineInput
              className="min-w-0 flex-1 bg-transparent p-0 text-inherit outline-none [font:inherit]"
              value={page.title}
              label={m("pageName")}
              maxLength={120}
              onCommit={onRename}
              onCancel={() => onRename(null)}
            />
          </span>
        ) : (
          <button
            type="button"
            className={MAIN}
            data-page={page.id}
            aria-current={active ? "page" : undefined}
            onClick={onOpen}
          >
            <DocumentIcon size={16} aria-hidden className={ICON} />
            <span
              className="min-w-0 truncate data-[untitled]:text-fg-muted"
              data-untitled={page.title === "" || undefined}
            >
              {pageLabel(page)}
            </span>
          </button>
        )}
        {!renaming && (
          <Tooltip text={m("pageActions")}>
            <AriaButton
              className="zr-tool opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 aria-expanded:opacity-100"
              aria-label={m("pageActions")}
              onPress={(event) => onMenu(event.target)}
            >
              <More size={16} aria-hidden />
            </AriaButton>
          </Tooltip>
        )}
      </div>
      {expanded && children}
    </li>
  );
}
