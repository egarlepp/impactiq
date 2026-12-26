import { describe, expect, it } from 'vitest'
import { mixOver, quietDaysOf, startHere, timeOffSpans, type OneToOneDeal, type OneToOneDemos, type OneToOneWeek } from './oneToOne.js'
import type { FollowThroughItem } from './demoFollowThrough.js'

const TODAY = '2026-12-16'
/** Hours per week against a 30 h target, oldest first; the last one is the running week. */
const weeks = (hours: number[], target = 30): OneToOneWeek[] =>
  hours.map((h, i) => ({ week: `2026-${String(10 + Math.floor(i / 4)).padStart(2, '0')}-${String(1 + (i % 4) * 7).padStart(2, '0')}`, hours: h, target }))
const deal = (name: string, hours: number, quietDays: number | null): OneToOneDeal =>
  ({ name, account: null, stage: null, hours, lastActivity: '2026-12-01T00:00:00.000Z', quietDays })
const item = (kind: 'follow_up' | 'needs_review', due: string | null = null): FollowThroughItem =>
  ({ demoId: 'd', demoTitle: 'Demo', demoAt: null, ownerName: null, isOwner: false, kind, text: null, icon: null, iconColor: null, due })
const demos = (items: FollowThroughItem[], total = 0, done = 0): OneToOneDemos => ({ items, followUps: { total, done }, next: null })
const base = { weeks: weeks([25, 25, 25, 10]), deals: [], demos: null, skills: null }
const kinds = (d: Partial<Parameters<typeof startHere>[0]>) => startHere({ ...base, ...d }, TODAY).raise.map((p) => p.kind)

describe('startHere', () => {
  it('says nothing when nothing stands out', () => {
    expect(startHere(base, TODAY)).toEqual({ raise: [], praise: null })
  })

  it('needs three full weeks over target and leaves the running week out', () => {
    expect(kinds({ weeks: weeks([25, 40, 40, 40]) })).toEqual([])
    expect(startHere({ ...base, weeks: weeks([25, 40, 40, 38, 2]) }, TODAY).raise).toEqual([
      { kind: 'over_target', area: 'workload', count: 3, hours: 38, target: 30 },
    ])
    // A tenth over is not worth raising.
    expect(kinds({ weeks: weeks([33, 33, 33, 33, 0]) })).toEqual([])
  })

  it('skips a week wholly off instead of ending the streak', () => {
    const w = weeks([40, 40, 0, 40, 5])
    w[2]!.target = 0
    expect(startHere({ ...base, weeks: w }, TODAY).raise[0]).toMatchObject({ kind: 'over_target', count: 3 })
  })

  it('reports low hours only for someone who has logged before', () => {
    expect(kinds({ weeks: weeks([30, 5, 5, 5, 0]) })).toEqual(['low_hours'])
    expect(kinds({ weeks: weeks([0, 0, 0, 0, 0]) })).toEqual([])
  })

  it('names the quiet deal with the most hours and counts the rest', () => {
    const r = startHere({ ...base, deals: [deal('A', 4, 60), deal('B', 20, 35), deal('C', 50, null)] }, TODAY)
    expect(r.raise).toEqual([{ kind: 'quiet_deal', area: 'deals', name: 'B', hours: 20, count: 35, more: 1 }])
  })

  it('stops at four points, most urgent first', () => {
    const skill = { name: 'Discovery', improving: false } as never
    expect(kinds({
      weeks: weeks([40, 40, 40, 0]),
      deals: [deal('A', 4, 60)],
      demos: demos([item('follow_up', '2026-12-01'), item('needs_review')], 1, 0),
      skills: { prep: { praise: [], workOn: [skill] } as never },
    })).toEqual(['overdue_follow_ups', 'over_target', 'quiet_deal', 'needs_review'])
  })

  it('praises a skill first, else follow-ups when all are done', () => {
    const skill = { name: 'Storytelling', improving: true } as never
    expect(startHere({ ...base, demos: demos([], 3, 3), skills: { prep: { praise: [skill], workOn: [] } as never } }, TODAY).praise)
      .toEqual({ kind: 'praise_skill', area: 'skills', name: 'Storytelling', improving: true })
    expect(startHere({ ...base, demos: demos([], 3, 3) }, TODAY).praise).toEqual({ kind: 'praise_follow_ups', area: 'demos', count: 3 })
    expect(startHere({ ...base, demos: demos([item('follow_up', null)], 3, 2) }, TODAY).praise).toBeNull()
  })
})

describe('the smaller helpers', () => {
  it('a deal is quiet from 30 days on', () => {
    const now = new Date('2026-12-31T12:00:00Z')
    expect(quietDaysOf(new Date('2026-12-02T12:00:00Z'), now)).toBeNull()
    expect(quietDaysOf(new Date('2026-12-01T12:00:00Z'), now)).toBe(30)
  })

  it('joins days off over a weekend and splits on a worked day', () => {
    // Thu, Fri, (weekend), Mon; then Wed after a worked Tuesday.
    expect(timeOffSpans(['2026-12-21', '2026-12-17', '2026-12-18', '2026-12-23'])).toEqual([
      { from: '2026-12-17', to: '2026-12-21' },
      { from: '2026-12-23', to: '2026-12-23' },
    ])
  })

  it('adds up activity types over the shown weeks only', () => {
    const t = (week: string, name: string, hours: number) => ({ week, name, hours, color: null, icon: null })
    const shown = [{ week: '2026-12-07', hours: 0, target: 0 }, { week: '2026-12-14', hours: 0, target: 0 }]
    expect(mixOver([t('2026-11-30', 'Demo', 9), t('2026-12-07', 'Demo', 2), t('2026-12-14', 'Demo', 1.25), t('2026-12-14', 'RFx Work', 5)], shown)
      .map((r) => [r.name, r.hours])).toEqual([['RFx Work', 5], ['Demo', 3.3]])
  })
})
