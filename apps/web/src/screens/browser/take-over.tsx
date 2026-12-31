// Take over, on the page itself: the same dark pill in the corner of a browser's picture in a reply and in the browser
// panel. Dark on any page, light or dark, so its colours are fixed.
import { Cursor } from "@zorel/icons"
import { Button } from "@zorel/ui"

export function TakeOver({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Button
      size="sm"
      className="absolute right-3 bottom-3 rounded-full bg-canvas/90 pr-3.5 pl-2.5 text-fg shadow-float inset-ring-white/10 data-[hovered]:bg-canvas touch:h-11 touch:pr-4.5 touch:pl-3.5"
      onPress={onPress}
    >
      <Cursor size={16} aria-hidden />
      {label}
    </Button>
  )
}
