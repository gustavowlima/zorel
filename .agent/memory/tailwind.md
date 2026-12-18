# tailwind
keywords: tailwind, utilities, cx, cva, buttonStyles, theme.css, tokens.css, @theme, className, css migration
status: active
updated: 2026-12-07

## current

- Tailwind v4 (CSS-first, no tailwind.config) with `@tailwindcss/vite` in apps/web. Entry: apps/web/src/styles.css (layers `theme, base, components, utilities`; NO preflight; a `@layer base` rule gives every box `border: 0 solid`).
- Tokens stay the single source: packages/ui/src/tokens.css declares them in `@theme static` (so every token is also a plain CSS variable), after clearing Tailwind's default colour/radius/text/leading/shadow/ease/font namespaces. Utilities therefore exist only for our tokens: `rounded-card`, `text-body`, `leading-body`, `shadow-float`, `bg-accent`, `border-border`, `ease-out`.
- Short colour names live in packages/ui/src/theme.css (`@theme inline` aliases): `bg-canvas`, `bg-surface`, `bg-raised`, `bg-control`, `bg-hover`, `bg-field`, `text-fg`, `text-fg-secondary`, `text-fg-muted`, `text-fg-dim`. Other colours use their token name (`bg-accent`, `text-danger`, `border-border-strong`).
- Non-namespace tokens (`--control-h*`, `--dialog-w-*`, `--topbar-h`, `--dur*`, `--page-pad`) are used with the arbitrary-value syntax: `h-(--control-h)`, `duration-(--dur-fast)`, `px-(--page-pad)`. No raw px, hex or rgb in a class (the tokens-only rule).
- `cx(...)` from `@zorel/ui` (packages/ui/src/cx.ts) joins classes and runs tailwind-merge configured with our token names (`TOKEN_THEME`; cx.test.ts fails when tokens.css gains a token the list lacks). Never template literals in className.
- Variants: `cva` (class-variance-authority) inside the component in packages/ui; export the styles function when a link or a non-button must look the same (`buttonStyles`). The variant and size travel on `data-variant` / `data-size`; tests assert those, never class names.
- Screens compose the shared components; utilities in a screen are for layout only (flex, grid, gap, padding, sizing). A look that repeats goes into a component in packages/ui (React composition: `Thing`, `Thing.Part`).
- States use React Aria's data attributes: `data-[hovered]:`, `data-[pressed]:`, `data-[disabled]:`, `data-[focus-visible]:`, `data-[selected]:`, `aria-expanded:`. Hover styles only behind `data-[hovered]` (it already respects pointer type).
- Motion: tokens `ease-out`, `ease-spring`, `duration-(--dur)`; `motion-reduce:` to drop transforms. Keyframes that remain go in `@theme` as `--animate-*` or stay in a small css file.
- A hook class (`zr-button`, `zr-icon-button`, `zr-select-trigger`) may stay on an element when OTHER css or a test still finds it by that name. Remove it when nothing references it.
- Legacy css files are unlayered, so they beat any utility. When a component is migrated its legacy rules are deleted in the same change; a leftover rule silently overrides the utilities.
- screens/projects: its repeated look lives in parts.tsx (Block, Rows, Row, NameSub...); Rows is its own opaque card (no `zr-card`, whose legacy padding would beat utilities).
- Unlayered css must never match a shared component's own class: `.zr-field` (the Field component) was caught by the doc editor's live-field chip rule, so it is now `span.zr-field`. Onboarding steps ask/perms/suggest/ready are utilities (BODY, CAPTION, MOCK, MockChip, Hero in screens/onboarding/rows.tsx); a className made only of undefined `zr-*` names means its rule was deleted (script idea: build, collect `.class` selectors from dist css, list className literals with no defined token).

## avoid

- Tailwind's default palette/spacing names (`bg-blue-500`, `text-gray-400`): they do not exist here (cleared) and must not come back.
- Arbitrary px/hex values (`p-[13px]`, `bg-[#222]`): add or reuse a token.
- `@apply` in new css, and classes assembled by string concatenation (`"p-" + n`): Tailwind only sees complete literal class names.
- `dark:` variants: the app is dark only for now (light theme postponed).
- Conditional classes built with template literals; use `cx("a", cond && "b")`.
