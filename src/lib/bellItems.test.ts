import { describe, expect, it } from 'vitest'
import { BELL_NOTIFICATIONS, bellItems } from './bellItems'

const reminder = (id: string) => ({ id, title: 'reminder' })
const notice = (id: string, isRead = false) => ({ id, title: 'notice', isRead })

describe('bellItems', () => {
  it('keeps a booking decision visible behind several reminders', () => {
    const synthetic = ['sign-1', 'sign-2', 'chat', 'equipment'].map(reminder)
    const confirmed = notice('booking-confirmed')
    const { items, unread } = bellItems(synthetic, [confirmed, notice('old', true)])
    expect(items.map(i => i.id)).toEqual(['sign-1', 'sign-2', 'chat', 'equipment', 'booking-confirmed', 'old'])
    expect(unread).toBe(5) // 4 reminders + the unread confirmation
  })

  it('shows at most BELL_NOTIFICATIONS logged notifications', () => {
    const many = Array.from({ length: 15 }, (_, i) => notice(`n${i}`, true))
    expect(bellItems([], many).items).toHaveLength(BELL_NOTIFICATIONS)
  })
})
