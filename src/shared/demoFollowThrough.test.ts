import { describe, it, expect } from 'vitest'
import { followThroughStatus, sortFollowThrough, summarizeFollowThrough, type FollowThroughItem } from './demoFollowThrough.js'

const item = (demoId: string, kind: FollowThroughItem['kind'], due: string | null = null): FollowThroughItem => ({
  demoId, demoTitle: demoId, demoAt: '2026-03-01T10:00:00.000Z', ownerName: null, isOwner: false, kind, text: kind === 'follow_up' ? 'Send it' : null, icon: null, iconColor: null, due,
})
const TODAY = '2026-03-10'

describe('followThroughStatus', () => {
  it('reads a follow-up against the day', () => {
    expect(followThroughStatus(item('a', 'follow_up', '2026-03-09'), TODAY)).toBe('overdue')
    expect(followThroughStatus(item('a', 'follow_up', '2026-03-10'), TODAY)).toBe('due_soon')
    expect(followThroughStatus(item('a', 'follow_up', '2026-03-17'), TODAY)).toBe('due_soon')
    expect(followThroughStatus(item('a', 'follow_up', '2026-03-18'), TODAY)).toBe('upcoming')
    expect(followThroughStatus(item('a', 'follow_up'), TODAY)).toBe('no_date')
    expect(followThroughStatus(item('a', 'needs_review'), TODAY)).toBe('needs_review')
  })
})

describe('summarizeFollowThrough', () => {
  it('counts each kind and the oldest overdue follow-up', () => {
    const items = [item('a', 'follow_up', '2026-03-01'), item('a', 'follow_up', '2026-03-08'), item('b', 'follow_up', '2026-03-12'), item('b', 'needs_review'), item('c', 'no_transcript'), item('c', 'follow_up')]
    expect(summarizeFollowThrough(items, TODAY)).toEqual({ overdue: 2, oldestOverdueDays: 9, dueSoon: 1, openFollowUps: 4, needsReview: 1, noTranscript: 1, demos: 3 })
  })
})

describe('sortFollowThrough', () => {
  it('puts the oldest overdue first, then reviews, due soon, transcripts and the rest', () => {
    const sorted = sortFollowThrough([item('t', 'no_transcript'), item('n', 'follow_up'), item('s', 'follow_up', '2026-03-12'), item('r', 'needs_review'), item('o2', 'follow_up', '2026-03-08'), item('o1', 'follow_up', '2026-03-01')], TODAY)
    expect(sorted.map((i) => i.demoId)).toEqual(['o1', 'o2', 'r', 's', 't', 'n'])
  })
})
