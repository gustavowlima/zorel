// The desktop's corners (packages/ui/src/tokens.css, --radius-*); desktop-look.test.ts fails when they part.
export const radius = {
  card: 12,
  sheet: 16, // top corners
  composer: 12,
  menuItem: 8,
  bubble: 16,
  bubbleTail: 4, // the person's bubble, bottom right
  button: 8,
  control: 8, // fields, wells, the segmented control's tray
  segment: 6, // the chosen option: the tray's corner minus its 3 of padding
  round: 999 // faces, chips, dots, switches
} as const
