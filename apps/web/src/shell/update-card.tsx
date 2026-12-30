// An update in the sidebar, above the AIs' limits: what there is, how it goes, and the one step the person may take. It is
// there only while there is something to say. Folded, it is its icon, and the words come on hover.
import { Clock, Close, Download, ErrorIcon } from "@zorel/icons"
import { Button, IconButton, Tooltip, cx } from "@zorel/ui"

const ICONS = { ready: Download, busy: Download, waiting: Clock, failed: ErrorIcon }

export interface UpdateCardProps {
  folded: boolean
  /** `busy` shows a line that moves: the steps are known, not how much of each is done. */
  state: keyof typeof ICONS
  title: string
  detail: string
  action?: { label: string; run: () => void } | undefined
  dismiss?: { label: string; run: () => void } | undefined
}

export function UpdateCard({ folded, state, title, detail, action, dismiss }: UpdateCardProps) {
  const Icon = ICONS[state]
  const tone = state === "failed" ? "text-warning" : "text-fg-muted"
  if (folded) {
    const words = `${title}. ${detail}`
    return (
      <Tooltip text={words}>
        <IconButton icon={Icon} label={action ? `${words}. ${action.label}` : words} className={cx("mb-2", tone, state === "busy" && "animate-pulse motion-reduce:animate-none")} {...(action && { onPress: action.run })} />
      </Tooltip>
    )
  }
  return (
    <div role="status" className="mb-2 flex w-full flex-none animate-[zr-fade_var(--dur)_ease-out] items-center gap-2.5 rounded-row bg-surface py-2 pr-1.5 pl-2.5">
      <Icon size={16} aria-hidden className={cx("flex-none", tone)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-small font-medium text-fg">{title}</span>
        <span className="truncate text-label leading-label text-fg-muted">{detail}</span>
        {state === "busy" && (
          <span className="mt-1.5 mr-1 block h-0.5 overflow-hidden rounded-full bg-hover" aria-hidden>
            <i className="block h-full w-1/3 animate-[zr-travel_1.4s_ease-in-out_infinite_alternate] rounded-full bg-primary motion-reduce:w-full motion-reduce:animate-none motion-reduce:opacity-60" />
          </span>
        )}
      </div>
      {action && <Button variant="ghost" size="xs" className="flex-none text-fg touch:min-h-11" onPress={action.run}>{action.label}</Button>}
      {dismiss && <IconButton icon={Close} size="xs" iconSize={14} label={dismiss.label} className="-ml-2 flex-none text-fg-muted" onPress={dismiss.run} />}
    </div>
  )
}
