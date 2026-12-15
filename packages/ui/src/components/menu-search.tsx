import { SearchField, type SearchFieldProps } from "./search-field.tsx"

/** The search box at the top of a menu panel: the shared SearchField in its own list item, spaced like a row. */
export function MenuSearch(props: Omit<SearchFieldProps, "size" | "fill">) {
  return (
    <li role="presentation" className="zr-menu-search px-0.5 pb-1">
      <SearchField {...props} size="sm" fill />
    </li>
  )
}
