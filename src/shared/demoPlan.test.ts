import { describe, expect, it } from 'vitest'
import {
  MAX_MEETING_MINUTES, MIN_MEETING_MINUTES, buildDemoPlan, guessStepRole, meetingMinutesBetween, reserveMinutesFor,
  type PlanStepInput, type StepRole,
} from './demoPlan.js'

let n = 0
const step = (productId: string, position: number, durationMinutes: number, role: StepRole = 'core', optional = false): PlanStepInput => ({
  id: `s${++n}`,
  productId,
  position,
  title: `${productId}-${position}`,
  durationMinutes,
  optional,
  role,
})

// Two products, each with an opening, three main steps and a closing.
const a = [step('a', 0, 3, 'opening'), step('a', 1, 5), step('a', 2, 5), step('a', 3, 4, 'core', true), step('a', 4, 3, 'closing')]
const b = [step('b', 0, 3, 'opening'), step('b', 1, 4), step('b', 2, 6), step('b', 3, 5), step('b', 4, 2, 'closing')]
const titles = (steps: PlanStepInput[]) => steps.map((s) => s.title)

describe('buildDemoPlan', () => {
  it('runs one product as is when there is no meeting length', () => {
    const plan = buildDemoPlan(['a'], a, null)
    expect(titles(plan.steps)).toEqual(['a-0', 'a-1', 'a-2', 'a-3', 'a-4'])
    expect(plan.cut).toEqual([])
    expect(plan).toMatchObject({ budgetMinutes: null, reserveMinutes: 0, plannedMinutes: 20 })
  })

  it('uses one opening and one closing, from the first product picked', () => {
    const plan = buildDemoPlan(['b', 'a'], [...a, ...b], null)
    expect(titles(plan.steps)).toEqual(['b-0', 'b-1', 'b-2', 'b-3', 'a-1', 'a-2', 'a-3', 'b-4'])
    expect(plan.cut.map((c) => [c.step.title, c.reason])).toEqual([
      ['a-0', 'duplicate'],
      ['a-4', 'duplicate'],
    ])
  })

  it('fits the meeting: keeps time for discovery, required steps first, products taking turns', () => {
    // 30 min meeting: 25 min for steps, 6 of them on the opening and closing. Turns: a-1 (11), b-1 (15),
    // a-2 (20), b-2 would make 26 so it's left out, b-3 (25). The optional a-3 no longer fits.
    const plan = buildDemoPlan(['a', 'b'], [...a, ...b], 30)
    expect(plan).toMatchObject({ meetingMinutes: 30, reserveMinutes: 5, budgetMinutes: 25, plannedMinutes: 25 })
    expect(titles(plan.steps)).toEqual(['a-0', 'a-1', 'a-2', 'b-1', 'b-3', 'a-4'])
    expect(plan.cut.filter((c) => c.reason === 'time').map((c) => c.step.title)).toEqual(['a-3', 'b-2'])
  })

  it('gives every product its first steps before any gets its last', () => {
    const plan = buildDemoPlan(['a', 'b'], [...a, ...b], 30)
    expect(plan.steps.some((s) => s.productId === 'b' && s.role === 'core')).toBe(true)
  })

  it('keeps everything when the meeting is long enough', () => {
    const plan = buildDemoPlan(['a', 'b'], [...a, ...b], 120)
    expect(plan.cut.filter((c) => c.reason === 'time')).toEqual([])
    expect(plan.plannedMinutes).toBe(3 + 5 + 5 + 4 + 4 + 6 + 5 + 3)
  })

  it('drops optional steps before required ones', () => {
    const plan = buildDemoPlan(['a'], a, 30)
    expect(plan.cut).toEqual([])
    const tight = buildDemoPlan(['a'], [...a, step('a', 5, 6)], 30)
    expect(tight.cut.map((c) => c.step.title)).toEqual(['a-3'])
  })

  it('plans a meeting of any length, such as a 45 or 40 minute invite', () => {
    // 45 min: 8 kept back, 37 for steps, and all 35 minutes of steps fit.
    const plan = buildDemoPlan(['a', 'b'], [...a, ...b], 45)
    expect(plan).toMatchObject({ meetingMinutes: 45, reserveMinutes: 8, budgetMinutes: 37, plannedMinutes: 35 })
    expect(plan.cut.filter((c) => c.reason === 'time')).toEqual([])
    // 40 min: 7 kept back, 33 for steps, so the optional a-3 (which would make 35) is left out.
    const shorter = buildDemoPlan(['a', 'b'], [...a, ...b], 40)
    expect(shorter).toMatchObject({ reserveMinutes: 7, budgetMinutes: 33, plannedMinutes: 31 })
    expect(shorter.cut.filter((c) => c.reason === 'time').map((c) => c.step.title)).toEqual(['a-3'])
  })

  it('clamps a meeting length outside the allowed range', () => {
    expect(buildDemoPlan(['a'], a, 2).meetingMinutes).toBe(MIN_MEETING_MINUTES)
    expect(buildDemoPlan(['a'], a, 100_000).meetingMinutes).toBe(MAX_MEETING_MINUTES)
  })

  it('ignores a product picked twice', () => {
    expect(titles(buildDemoPlan(['a', 'a'], a, null).steps)).toEqual(['a-0', 'a-1', 'a-2', 'a-3', 'a-4'])
  })
})

describe('reserveMinutesFor', () => {
  it('keeps a sixth of the meeting, between 5 and 30 minutes', () => {
    expect([30, 60, 90, 120].map(reserveMinutesFor)).toEqual([5, 10, 15, 20])
    expect(reserveMinutesFor(45)).toBe(8)
    expect(reserveMinutesFor(15)).toBe(5)
    expect(reserveMinutesFor(480)).toBe(30)
  })

  it('never keeps more than half of a very short meeting', () => {
    expect(reserveMinutesFor(8)).toBe(4)
  })
})

describe('meetingMinutesBetween', () => {
  it('reads the length off a calendar meeting', () => {
    expect(meetingMinutesBetween('2026-12-01T15:00:00Z', '2026-12-01T15:45:00Z')).toBe(45)
    expect(meetingMinutesBetween(new Date('2026-12-01T15:00:00Z'), new Date('2026-12-01T16:00:00Z'))).toBe(60)
  })

  it('answers null for a meeting with no usable length, and clamps the rest', () => {
    expect(meetingMinutesBetween('2026-12-01T15:00:00Z', '2026-12-01T15:00:00Z')).toBeNull()
    expect(meetingMinutesBetween('nope', '2026-12-01T15:00:00Z')).toBeNull()
    expect(meetingMinutesBetween('2026-12-01T15:00:00Z', '2026-12-01T15:03:00Z')).toBe(MIN_MEETING_MINUTES)
    expect(meetingMinutesBetween('2026-12-01T00:00:00Z', '2026-12-03T00:00:00Z')).toBe(MAX_MEETING_MINUTES)
  })
})

describe('guessStepRole', () => {
  it('opens with the first step and closes with a closing-sounding last step', () => {
    expect(guessStepRole(0, 5, 'Introduction')).toBe('opening')
    expect(guessStepRole(4, 5, 'Close and Next Steps')).toBe('closing')
    expect(guessStepRole(4, 5, 'Agent Monitoring and Wrap-Up')).toBe('closing')
    expect(guessStepRole(4, 5, 'Reports')).toBe('core')
    expect(guessStepRole(0, 1, 'Only step')).toBe('core')
  })
})

describe('buildDemoPlan with a script (v1.570.0)', () => {
  const inCase = (s: PlanStepInput, useCaseId: string): PlanStepInput => ({ ...s, useCaseId })
  // Product a: opening and its first main step in use case x, the other two main steps in y. Product b: all in z.
  const sa = [inCase(a[0]!, 'x'), inCase(a[1]!, 'x'), inCase(a[2]!, 'y'), inCase(a[3]!, 'y'), a[4]!]
  const sb = b.map((s) => inCase(s, 'z'))
  const all = [...sa, ...sb]

  it('runs the picked use cases in the script\'s order, between the demo\'s own opening and closing', () => {
    const plan = buildDemoPlan(['a', 'b'], all, null, [{ useCaseId: 'z', skipStepIds: [] }, { useCaseId: 'x', skipStepIds: [] }])
    expect(titles(plan.steps)).toEqual(['a-0', 'b-1', 'b-2', 'b-3', 'a-1', 'a-4'])
    expect(plan.scripted).toBe(true)
    // The other product's opening and closing are still left out as duplicates; nothing is cut for time. The main
    // steps of the use case the script does not pick are listed as left out by the script (v1.571.0), in story order.
    expect(plan.cut.map((c) => `${c.step.title}:${c.reason}`)).toEqual(['a-2:script', 'a-3:script', 'b-0:duplicate', 'b-4:duplicate'])
  })

  it('leaves out the steps unticked', () => {
    const plan = buildDemoPlan(['a'], sa, null, [{ useCaseId: 'y', skipStepIds: [sa[3]!.id] }])
    expect(titles(plan.steps)).toEqual(['a-0', 'a-2', 'a-4'])
    // Both the unticked step and the unpicked use case's step are named as left out.
    expect(plan.cut.map((c) => `${c.step.title}:${c.reason}`)).toEqual(['a-1:script', 'a-3:script'])
  })

  it('cuts nothing for time: a script longer than the meeting runs over', () => {
    const plan = buildDemoPlan(['a', 'b'], all, 20, [{ useCaseId: 'x', skipStepIds: [] }, { useCaseId: 'y', skipStepIds: [] }, { useCaseId: 'z', skipStepIds: [] }])
    expect(plan.cut.every((c) => c.reason === 'duplicate')).toBe(true)
    expect(plan.scripted).toBe(true)
    expect(plan.budgetMinutes).toBe(15)
    expect(plan.plannedMinutes).toBe(3 + 5 + 5 + 4 + 4 + 6 + 5 + 3)
  })

  it('reads an empty script, or one naming no use case of these steps, as no script', () => {
    const plain = buildDemoPlan(['a', 'b'], all, 30)
    expect(plain.scripted).toBe(false)
    expect(buildDemoPlan(['a', 'b'], all, 30, [])).toEqual(plain)
    expect(buildDemoPlan(['a', 'b'], all, 30, [{ useCaseId: 'gone', skipStepIds: [] }])).toEqual(plain)
    // A use case of a product no longer picked counts as gone too.
    expect(buildDemoPlan(['a'], all, 30, [{ useCaseId: 'z', skipStepIds: [] }])).toEqual(buildDemoPlan(['a'], all, 30))
  })
})

describe('steps kept for All products (v1.585.0)', () => {
  const shared = (position: number, minutes: number, role: StepRole = 'core'): PlanStepInput => ({
    id: `all${++n}`, productId: null, position, title: `all-${position}`, durationMinutes: minutes, optional: false, role,
  })

  it('tells them first, after the opening, whatever products are picked', () => {
    const all = [shared(0, 2), shared(1, 2)]
    expect(titles(buildDemoPlan(['b', 'a'], [...a, ...b, ...all], null).steps))
      .toEqual(['b-0', 'all-0', 'all-1', 'b-1', 'b-2', 'b-3', 'a-1', 'a-2', 'a-3', 'b-4'])
  })

  it('opens and closes with the All products list when it has such a step', () => {
    const all = [shared(0, 1, 'opening'), shared(1, 2), shared(2, 1, 'closing')]
    const plan = buildDemoPlan(['a'], [...a, ...all], null)
    expect(titles(plan.steps)).toEqual(['all-0', 'all-1', 'a-1', 'a-2', 'a-3', 'all-2'])
    expect(plan.cut.map((c) => [c.step.title, c.reason])).toEqual([['a-0', 'duplicate'], ['a-4', 'duplicate']])
  })

  it('gives them the first turn when fitting the meeting, and lists the cut ones first', () => {
    const all = [shared(0, 4), shared(1, 30)]
    const plan = buildDemoPlan(['a'], [...a, ...all], 30)
    // 30 minutes keeps 25 for steps: opening 3 + closing 3 + all-0 4 + a-1 5 + a-2 5 + a-3 4 = 24.
    expect(titles(plan.steps)).toEqual(['a-0', 'all-0', 'a-1', 'a-2', 'a-3', 'a-4'])
    expect(plan.cut.map((c) => [c.step.title, c.reason])).toEqual([['all-1', 'time']])
  })

  it('follows a script that picks one of their use cases', () => {
    const all = [{ ...shared(0, 2), useCaseId: 'shared' }]
    const mine = a.map((s) => (s.title === 'a-1' ? { ...s, useCaseId: 'own' } : s))
    const plan = buildDemoPlan(['a'], [...mine, ...all], null, [{ useCaseId: 'own', skipStepIds: [] }, { useCaseId: 'shared', skipStepIds: [] }])
    expect(plan.scripted).toBe(true)
    expect(titles(plan.steps)).toEqual(['a-0', 'a-1', 'all-0', 'a-4'])
  })
})
