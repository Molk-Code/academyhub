import { beforeAll, describe, expect, it } from 'vitest'
import { focusSelector } from './focus'

beforeAll(() => {
  // node test environment: no CSS.escape
  ;(globalThis as { CSS?: unknown }).CSS ??= { escape: (s: string) => s.replace(/"/g, '\\"') }
})

describe('focusSelector', () => {
  it('matches the element itself or one that lists the id as an alternative', () => {
    expect(focusSelector('abc123')).toBe('[data-focus-id="abc123"], [data-focus-alt~="abc123"]')
  })
  it('escapes the id', () => {
    expect(focusSelector('a"b')).toContain('a\\"b')
  })
})
