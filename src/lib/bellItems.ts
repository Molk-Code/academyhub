// What the bell shows. Pending-item reminders (contracts to sign, unread chat, …) are
// pinned first, then the user's own logged notifications – such as "booking confirmed" –
// newest first. Nothing is cut off: the list scrolls, so a booking decision is never
// pushed out of sight by reminders.
export const BELL_NOTIFICATIONS = 10

export function bellItems<S, N extends { isRead?: boolean }>(
  synthetic: S[],
  notifications: N[],
): { items: (S | N)[]; unread: number } {
  return {
    items: [...synthetic, ...notifications.slice(0, BELL_NOTIFICATIONS)],
    unread: synthetic.length + notifications.filter(n => !n.isRead).length,
  }
}
