// Notification links name the item they are about with ?focus=<doc id>. An element
// answers to its own id (data-focus-id) and to any other ids that lead to it
// (data-focus-alt, space-separated) – e.g. an equipment project card also answers
// to the booking it was set up from, so "booking confirmed / checked out / returned"
// notifications, which carry the booking id, still find the card.
export function focusSelector(id: string): string {
  const v = CSS.escape(id)
  return `[data-focus-id="${v}"], [data-focus-alt~="${v}"]`
}
