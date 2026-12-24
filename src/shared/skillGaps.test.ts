import { describe, expect, it } from 'vitest'
import {
  findCoachingPatterns, matchSkillContent, summarizeSkillGaps, totalSkillContent, type CoachedDemo, type SkillScore,
} from './skillGaps.js'

const DAY = 86_400_000

/** One scored call per level; people take turns. */
function scores(levels: (number | null)[], opts: { key?: string; weight?: number; people?: number; name?: string; at?: number; source?: 'call' | 'demo' } = {}): SkillScore[] {
  const key = opts.key ?? 'k1'
  return levels.map((level, i) => ({
    source: opts.source ?? 'call', sourceId: `${key}-${i}`, at: (opts.at ?? 100) * DAY + i, ownerId: `p${i % (opts.people ?? 4)}`,
    assessmentName: 'Discovery', criteria: [{ key, name: opts.name ?? key, weight: opts.weight ?? 25, level }],
  }))
}

describe('Team Skill Gaps', () => {
  it('judges a criterion only with eight scores from three people, so an average is never one person', () => {
    expect(summarizeSkillGaps(scores([2, 2, 2, 2, 2, 2, 2]), []).enough).toBe(false)
    expect(summarizeSkillGaps(scores([2, 2, 2, 2, 2, 2, 2, 2], { people: 2 }), []).gaps).toEqual([])
    expect(summarizeSkillGaps(scores([2, 2, 2, 2, 2, 2, 2, 2], { people: 3 }), []).gaps).toHaveLength(1)
    // A score with no evidence does not count toward the eight.
    expect(summarizeSkillGaps(scores([2, 2, 2, 2, 2, 2, 2, null]), []).enough).toBe(false)
  })

  it('puts the largest weighted shortfall first and names a strength only when it is one', () => {
    const summary = summarizeSkillGaps([
      ...scores(Array(8).fill(2), { key: 'light', weight: 5 }),
      ...scores([3, 3, 3, 3, 2, 2, 3, 3], { key: 'heavy', weight: 40 }),
      ...scores(Array(8).fill(4), { key: 'good', source: 'demo' }),
      ...scores(Array(8).fill(3), { key: 'fine' }),
    ], [])
    expect(summary.gaps.map((g) => [g.key, g.avgLevel, g.change])).toEqual([['heavy', 2.8, null], ['light', 2, null]])
    expect(summary.strongest?.key).toBe('good')
    expect(summary).toMatchObject({ calls: 24, demos: 8, people: 4, enough: true })
    expect(summarizeSkillGaps(scores(Array(8).fill(3)), []).strongest).toBeNull()
  })

  it('compares with the period before only when that one had enough scores too', () => {
    const now = scores(Array(8).fill(2))
    expect(summarizeSkillGaps(now, scores(Array(8).fill(3), { at: 10 })).gaps[0]!.change).toBe(-1)
    expect(summarizeSkillGaps(now, scores([3, 3, 3], { at: 10 })).gaps[0]!.change).toBeNull()
  })

  it('shows a renamed criterion under its newest name', () => {
    const list = [...scores([2, 2, 2, 2], { name: 'Old', at: 1 }), ...scores([2, 2, 2, 2], { name: 'New', at: 50 })]
    expect(summarizeSkillGaps(list, []).gaps.map((g) => g.name)).toEqual(['New'])
  })
})

describe('Playbooks content that fits a skill', () => {
  const value = { name: 'Value tied to outcomes', lookFor: 'Features linked to the customer’s business results.' }

  it('matches a telling word of the name, or two of what it looks for', () => {
    const counts = matchSkillContent(value, [
      { kind: 'story', text: 'The outcome was a shorter month end' },
      { kind: 'open_question', text: 'Which business results matter most this year?' },
      { kind: 'objection', text: 'Is the business ready?' },
    ])
    expect(counts).toEqual({ open_question: 1, discovery: 0, value: 0, story: 1, objection: 0 })
    expect(totalSkillContent(counts)).toBe(2)
  })

  it('ignores words every rubric uses', () => {
    expect(totalSkillContent(matchSkillContent({ name: 'Questions handled clearly', lookFor: '' }, [{ kind: 'discovery', text: 'A question for the customer' }]))).toBe(0)
  })
})

describe('Across Your Demos', () => {
  /** One criterion over the demos, oldest first. */
  const demos = (levels: (number | null)[], key = 'k1', weight = 25): CoachedDemo[] =>
    levels.map((level, i) => ({ criteria: [{ key, name: key, weight, level, coaching: `tip ${i}` }] }))

  it('says nothing before the third coached demo', () => {
    expect(findCoachingPatterns(demos([1, 1]), true)).toEqual({ coached: 2, themes: [], improving: [] })
  })

  it('finds what came up in at least half, with the tip from the last time', () => {
    const [theme] = findCoachingPatterns(demos([2, 4, null, 1, 5]), false).themes
    expect(theme).toEqual({ key: 'k1', name: 'k1', hits: 3, of: 5, cameUp: [true, false, true, true, false], tip: 'tip 3' })
    expect(findCoachingPatterns(demos([2, 4, 4, 2, 5]), false).themes).toEqual([])
  })

  it('gives levels to a leader only', () => {
    const theme = findCoachingPatterns(demos([2, null, 1]), true).themes[0]!
    expect(theme).toMatchObject({ levels: [2, null, 1], avgLevel: 1.5 })
    expect(JSON.stringify(findCoachingPatterns(demos([2, null, 1]), false))).not.toMatch(/level/i)
  })

  it('calls it better, not a theme, once the newest three are clear', () => {
    expect(findCoachingPatterns(demos([1, 2, 1, 3, 4, 3]), false)).toEqual({ coached: 6, themes: [], improving: [{ name: 'k1', before: 3, since: 3 }] })
  })
})
