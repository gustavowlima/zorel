// The desktop's corners (packages/ui/src/tokens.css, --radius-*); desktop-look.test.ts fails when they part.
export const radius = {
  card: 16,
  sheet: 20, // top corners
  composer: 16,
  menuItem: 10,
  bubble: 18,
  bubbleTail: 4, // the person's bubble, bottom right
  button: 10,
  control: 10, // fields, wells, the segmented control's tray
  segment: 7, // the chosen option: the tray's corner minus its 3 of padding
  round: 999 // faces, chips, dots, switches
} as const
