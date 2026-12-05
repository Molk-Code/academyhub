import { differenceInCalendarDays, format } from 'date-fns'
import type { PlanDeadline } from '@/types'

/** A deadline without a time is reminded at this hour */
export const DEFAULT_REMINDER_TIME = '08:00'

/** The instant the reminder goes out, in the device's time zone */
export function deadlineInstant(date: string, time: string | null): Date {
  return new Date(`${date}T${time ?? DEFAULT_REMINDER_TIME}:00`)
}

/** Whole days from today to the deadline: 0 today, negative once passed */
export function daysUntilDeadline(d: PlanDeadline, now = new Date()): number {
  return differenceInCalendarDays(new Date(`${d.date}T12:00:00`), now)
}

/** Shown on the dashboards from a week before, through the day itself */
export function deadlineThisWeek(d: PlanDeadline | undefined, now = new Date()): d is PlanDeadline {
  if (!d) return false
  const days = daysUntilDeadline(d, now)
  return days >= 0 && days <= 7
}

export function formatDeadline(d: Pick<PlanDeadline, 'date' | 'time'>): string {
  const day = format(new Date(`${d.date}T12:00:00`), 'EEE d MMM')
  return d.time ? `${day} at ${d.time}` : day
}

export function deadlineCountdown(d: PlanDeadline, now = new Date()): string {
  const days = daysUntilDeadline(d, now)
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  return days > 0 ? `In ${days} days` : 'Passed'
}
