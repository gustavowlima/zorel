// The card of rows shared by Notifications and Tasks: one rounded surface, rows split by a hairline that starts after the face.
// `ROW_LIST` goes on the list element, `ROW_RULE` on each row (VirtualRows `rowClassName`, or the `li`); the first row, windowed or not, has no rule.
// On a phone there is no card: the rows sit on the page.
export const ROW_LIST = "m-0 flex list-none flex-col overflow-hidden rounded-card border border-border bg-surface p-0 phone:rounded-none phone:border-0 phone:bg-transparent"
export const ROW_RULE = "relative before:absolute before:top-0 before:right-3.5 before:left-13.5 phone:before:right-0 phone:before:left-10 before:z-1 before:h-px before:bg-border first:before:hidden data-[index='0']:before:hidden"
