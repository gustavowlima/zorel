# Motion map — native client

Every screen moves the same way. This file lists what each screen does while it loads, how it arrives, and how
its parts move, so a new screen copies a row instead of inventing its own motion. Durations come from
`apps/native/src/ui/motion.rs`; everything is still under reduced motion (`cx.reduce_motion()`).

## The rules

1. **Arriving.** A page fades in and rises 6 px (`PAGE_MS` 180 ms, `app.rs › card`), keyed by its route; a
   Settings section does the same keyed by its section, so switching sections moves like switching pages.
2. **Loading.** Never a bare "Checking…" or a spinner in the middle of a page: a skeleton the shape of what will
   come (`ui/skeleton.rs`: lines, a face, rows, cards, a chart), with a slow shimmer. A spinner only inside a control
   or a row that is busy (a step running, a diff loading in its row).
3. **Lists.** Rows added after the first paint enter (`ENTER_MS` 220 ms, rise 8 px); the first paint doesn't animate.
   Reordering slides (`REORDER_MS`).
4. **Overlays.** Menus and selects enter from 4 px (`MENU_IN_MS` 140 ms); drawers slide in (`DRAWER_MS`); dialogs
   use the kit's fade and scale.
5. **States.** Colours ease (`motion::color`, `HOVER_MS`); presses sink 1 px (`PRESS_MS`); markers spring
   (`SLIDE_MS`, segmented, chevrons).
6. **Living things.** Faces blink and look at the pointer; the working ring turns; scenes float 3 px.

## Screens

| Screen | Arriving | While loading (skeleton) | Inside |
|---|---|---|---|
| Home | page | sections: 3 rows each until the store loads; Today: a card | new rows enter; chips spring |
| Chat | page | 3 message rows (face + lines) until the history loads | new messages enter; text reveals in frames; steps open with spring; side panel slides |
| Side panel tabs | tab swap fades | Files tree: rows; Git: card; diff: rows in place | — |
| Notifications | page | 3 card rows | decided items leave; tabs marker springs |
| Agents | page | a card of 4 rows | archive/restore move rows |
| Agent page | page | header + card rows; Activity: rows | tabs marker springs |
| Settings (each section) | section fade + rise | Providers: list rows; Skills/Connectors: cards; Processes: stat tiles + chart | dialogs fade |
| Usage | page | headline card + 4 tiles + chart | lines draw; tooltip follows |
| Processes | section | 2 tiles + chart card | live numbers ease |
| Sidebar | — | 3 rows per section until the store loads | chats reorder slide; sections collapse with spring |
| Palette, menus, selects | overlay | — | rows highlight ease |

## Building blocks

- `ui/motion.rs`: durations, `enter`, `slide_in`, `settle`, `color`, `sink`, `pointer`/`track`.
- `ui/skeleton.rs`: `line(w)`, `circle(d)`, `row()`, `rows(n)`, `card(h)`, `tiles(n)`, `chart()` — one shimmer for all.
- `ui/scene.rs`: empty states (a scene, not a skeleton, once loading is done and there's nothing).
