// Who sees Skill Coverage and the Skill slipped line of What Changed
// (v1.622.0), against pglite: only readers who may see assessment scores, no
// person named, and nothing in what goes out the same for everyone.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { addDays, startOfWeek, subWeeks } from 'date-fns'
import type { TestDb } from '../../db/testDb.js'
import { DEFAULT_WHAT_CHANGED } from '../../../shared/whatChanged.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let schema: typeof import('../../../../drizzle/schema.js')
let testDb: TestDb
const ids = { team: '', lee: '', ann: '' }
const people = ['Ann', 'Bob', 'Cal']

const setGrant = (pageKey: string, hasAccess: boolean) => testDb.update(schema.rolePermissions).set({ hasAccess })
  .where(and(eq(schema.rolePermissions.role, 'leader'), eq(schema.rolePermissions.pageKey, pageKey)))

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: 't' }).returning()
  const user = async (name: string, role: 'contributor' | 'leader') => {
    const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${name}`, email: `${name}@example.com`, displayName: name }).returning()
    await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: u!.id, role })
    return u!.id
  }
  const owners: string[] = []
  for (const name of people) owners.push(await user(name, 'contributor'))
  ids.team = team!.id
  ids.ann = owners[0]!
  ids.lee = await user('Lee', 'leader')
  const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: team!.id, name: 'Discovery', sortOrder: 1 }).returning()
  const [assessment] = await testDb.insert(schema.aiAssessments).values({ teamId: team!.id, name: 'Discovery Quality' }).returning()
  const [criterion] = await testDb.insert(schema.aiAssessmentCriteria).values({ assessmentId: assessment!.id, name: 'Budget confirmed', weight: 25, sortOrder: 0 }).returning()
  const lastWeek = startOfWeek(subWeeks(new Date(), 1), { weekStartsOn: 1 })
  const score = async (ownerId: string, at: Date, level: number) => {
    const [act] = await testDb.insert(schema.activities).values({
      userId: ownerId, teamId: ids.team, title: 'Call', activityTypeId: type!.id, status: 'submitted', startDatetime: at, endDatetime: at, effortHours: '1.00',
    }).returning()
    await testDb.insert(schema.activityAiAssessmentScores).values({
      activityId: act!.id, teamId: ids.team, assessmentId: assessment!.id, assessmentName: 'Discovery Quality', assessmentVersion: 1,
      zeroedScore: 50, observedScore: 50, notObservedCount: 0, criteriaCount: 1, gongCallIds: [],
      criteria: [{ criterionId: criterion!.id, name: 'Budget confirmed', weight: 25, level, rationale: null, citations: [] }],
    })
  }
  for (let w = 1; w <= 3; w += 1) for (const o of owners) await score(o, addDays(subWeeks(lastWeek, w), 1), 4)
  for (const o of [...owners, ...owners]) await score(o, addDays(lastWeek, 2), 1)
  const { setDemosSettings } = await import('../demos/settings.js')
  await setDemosSettings({ enabled: true })
})

describe('Skill slipped on What Changed', () => {
  const read = async (readerId: string) => {
    const { detectAnomalies } = await import('../dashboards/anomalies.js')
    const { withSkillSlip } = await import('../dashboards/skillSlip.js')
    const everyone = await detectAnomalies({ teamIds: [ids.team], productCond: null })
    // What the event webhook sends and the AI summary is written from.
    expect(everyone.anomalies.some((a) => a.code === 'skill_slipped')).toBe(false)
    return { everyone, mine: await withSkillSlip(everyone, readerId, { teamIds: [ids.team], productIds: [], weekShift: 0 }) }
  }
  const save = async (more: { on: boolean; maxFindings?: number }) => {
    const { saveTeamWhatChanged } = await import('../config/whatChangedSettings.js')
    await saveTeamWhatChanged(ids.team, {
      ...DEFAULT_WHAT_CHANGED, maxFindings: more.maxFindings ?? DEFAULT_WHAT_CHANGED.maxFindings,
      checks: { ...DEFAULT_WHAT_CHANGED.checks, sync_failures: false, skill_slipped: more.on },
    }, ids.lee)
  }

  it('is off until the team turns it on', async () => {
    const { everyone, mine } = await read(ids.lee)
    expect(mine).toBe(everyone)
  })

  it('is one team level line, for readers who may see scores only', async () => {
    await save({ on: true })
    const { mine } = await read(ids.lee)
    const line = mine.anomalies.filter((a) => a.code === 'skill_slipped')
    expect(line).toEqual([expect.objectContaining({
      subjectType: 'skill', subjectId: null, severity: 'medium', params: { name: 'Budget confirmed', level: 1, usual: 4, count: 6, max: 5 },
    })])
    for (const name of people) expect(JSON.stringify(line)).not.toContain(name)

    const ann = await read(ids.ann)
    expect(ann.mine).toBe(ann.everyone)
    await setGrant('activities.ai_assessments', false)
    try {
      const without = await read(ids.lee)
      expect(without.mine).toBe(without.everyone)
    } finally {
      await setGrant('activities.ai_assessments', true)
    }
  })

  it('never pushes another finding out of a full list', async () => {
    await save({ on: true })
    const { everyone } = await read(ids.lee)
    const { withSkillSlip } = await import('../dashboards/skillSlip.js')
    const full = { ...everyone, settings: { ...everyone.settings, maxFindings: everyone.anomalies.length } }
    const out = await withSkillSlip(full, ids.lee, { teamIds: [ids.team], productIds: [], weekShift: 0 })
    expect(out.anomalies).toEqual(everyone.anomalies)
    expect(out.suppressed).toBe(everyone.suppressed + 1)
  })
})

describe('Skill Coverage', () => {
  const load = async (readerId: string) => (await import('./coverage.js')).loadSkillCoverage(readerId)

  it('lists the weak skill and counts approved content only', async () => {
    await testDb.insert(schema.demoOpenQuestions).values({ question: 'Has the budget been signed off?', approvedAt: null })
    const before = await load(ids.lee)
    expect(before).toMatchObject({ visible: true, enough: true, rows: [{ name: 'Budget confirmed', avgLevel: 2.8, counts: { open_question: 0, story: 0 } }] })
    await testDb.insert(schema.demoOpenQuestions).values({ question: 'Who confirmed the budget?' })
    expect((await load(ids.lee)).rows[0]!.counts.open_question).toBe(1)
    for (const name of people) expect(JSON.stringify(before)).not.toContain(name)
  })

  it('is hidden without score access or its own Role Management row', async () => {
    expect(await load(ids.ann)).toEqual({ visible: false, enough: false, rows: [] })
    for (const key of ['playbooks.skill_coverage', 'activities.ai_assessments']) {
      await setGrant(key, false)
      try {
        expect((await load(ids.lee)).visible).toBe(false)
      } finally {
        await setGrant(key, true)
      }
    }
  })
})
