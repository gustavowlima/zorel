// The list of pages with its actions: open, rename in place, duplicate, delete, copy link, drag to reorder, "+ New page" at the
// end. One component for every presentation (the dock dropdown and the pinned rail). Arrows move between
// rows, F2 renames, Delete deletes, Alt + arrows move the page.
import { ContextMenu, MenuList } from "@zorel/ui";
import type { Heading } from "@zorel/doc-core";
import { Plus } from "@zorel/icons";
import { useRef, useState } from "react";
import { menuIcon } from "../../../shared/menu-icons";
import { m } from "../messages";
import { ACTION_BY_KEY, dropResult, pageLabel, pageMenu } from "./page-model";
import { type DropMark, PageRow } from "./page-row";
import { OutlineList } from "./outline-list";
import type { PageActions } from "./use-page-actions";
import type { Pages } from "./use-pages";

interface Props {
  pages: Pages;
  actions: PageActions;
  canEdit: boolean;
  /** The sections of a page, and the one the reader is in (open page only); a click goes to a section of any page. */
  outline: (pageId: string) => readonly Heading[];
  activeHeading: string | null;
  onGo: (pageId: string, blockId: string) => void;
}

type Menu = { at: Element | { x: number; y: number }; id: string };

export function PageList({
  pages,
  actions,
  canEdit,
  outline,
  activeHeading,
  onGo,
}: Props) {
  const list = useRef<HTMLUListElement>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<{
    id: string;
    half: "before" | "after";
  } | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  // Which pages show their sections: the open one at first, then whatever the person toggles (this session only).
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const expandedOf = (id: string) => folded[id] ?? id === pages.active?.id;
  const ids = pages.pages.map((page) => page.id);
  const open = (id: string) => pages.setActive(id);
  const focusRow = (index: number) =>
    list.current
      ?.querySelectorAll<HTMLElement>(".doc-page-main[data-page]")
      [index]?.focus();

  const key = (event: React.KeyboardEvent<HTMLUListElement>) => {
    const row = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-page]",
    );
    const at = row ? ids.indexOf(row.dataset.page!) : -1;
    if (at < 0) return;
    const step =
      event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step && event.altKey && canEdit) {
      event.preventDefault();
      const to = at + step;
      if (to >= 0 && to < ids.length) {
        pages.move(ids[at]!, to);
        requestAnimationFrame(() => focusRow(to));
      }
    } else if (step) {
      event.preventDefault();
      focusRow(Math.max(0, Math.min(ids.length - 1, at + step)));
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      focusRow(event.key === "Home" ? 0 : ids.length - 1);
    } else if (
      event.key in ACTION_BY_KEY &&
      (canEdit || !["rename", "delete"].includes(ACTION_BY_KEY[event.key]!))
    ) {
      event.preventDefault();
      actions.run(ACTION_BY_KEY[event.key]!, pages.pages[at]!);
    }
  };

  const drop = () => {
    if (dragging && over && dragging !== over.id) {
      const { to } = dropResult(ids, dragging, over.id, over.half);
      pages.move(dragging, to);
    }
    setDragging(null);
    setOver(null);
  };
  const mark = (id: string): DropMark =>
    over?.id === id && dragging !== null && dragging !== id ? over.half : null;
  const target = menu
    ? pages.pages.find((page) => page.id === menu.id)
    : undefined;

  return (
    <>
      <MenuList
        label={m("pagesList")}
        role="menu"
        listRef={list}
        onKeyDown={key}
      >
        {pages.pages.map((page) => (
          <PageRow
            key={page.id}
            page={page}
            active={page.id === pages.active?.id}
            canEdit={canEdit}
            renaming={actions.renaming === page.id}
            dropMark={mark(page.id)}
            expanded={expandedOf(page.id)}
            onToggle={() =>
              setFolded({ ...folded, [page.id]: !expandedOf(page.id) })
            }
            onOpen={() => open(page.id)}
            onMenu={(at) => setMenu({ at, id: page.id })}
            onContextMenu={(x, y) => setMenu({ at: { x, y }, id: page.id })}
            onRename={(title) => actions.finishRename(page.id, title)}
            onDragStart={() => setDragging(page.id)}
            onDragOver={(half) => setOver({ id: page.id, half })}
            onDrop={drop}
            onDragEnd={() => (setDragging(null), setOver(null))}
          >
            <OutlineList
              headings={outline(page.id)}
              active={page.id === pages.active?.id ? activeHeading : null}
              onGo={(block) => onGo(page.id, block)}
            />
          </PageRow>
        ))}
      </MenuList>
      <p className="m-0 min-h-0 px-2 text-label text-fg-muted empty:hidden" role="status">
        {actions.copied ? m("pageLinkCopied") : ""}
      </p>
      {menu && target && (
        <ContextMenu
          at={menu.at}
          iconOf={menuIcon}
          label={pageLabel(target)}
          entries={pageMenu({ canEdit, count: ids.length })}
          onAction={(id) => actions.run(id as never, target)}
          onClose={() => setMenu(null)}
        />
      )}
      {actions.dialogs}
    </>
  );
}
