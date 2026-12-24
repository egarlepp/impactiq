// pglite-backed: Demo Data lives in its own team, never touches real teams or
// real users' notifications, and serves the fixture calendar only to demo
// users and the admin who generated it.
import { whatChangedProblems } from '../../../shared/whatChanged.js'
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest'
import { eq, like } from 'drizzle-orm'
import type { TestDb } from '../../db/testDb.js'
import { SCRIPTS } from './gongFixtures.js'
import { DEMO_CUSTOM_SECTIONS } from './profileFixtures.js'
import * as content from './demoContentFixtures.js'
import * as library from './scriptLibraryFixtures.js'
import * as useCaseFixtures from './useCaseFixtures.js'
import { DEMO_STEP_DO_ACTION_MAX, DEMO_STEP_KEY_POINT_MAX, DEMO_STEP_MAX_MINUTES, DEMO_STEP_TITLE_MAX } from '../../../shared/demoSteps.js'
import { COMPETITOR_POINTS_MAX, DEMO_QUESTION_MAX, RESCUE_KEYWORDS_MAX, cleanRescueKeywords, discoveryOptionsProblem } from '../../../shared/demoContent.js'
import { PRODUCT_RESONATED_ITEM_MAX, PRODUCT_TAGLINE_MAX } from '../../../shared/demos.js'
import { DEMO_BASE_OPEN_QUESTIONS } from '../demos/baseOpenQuestions.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let gen: typeof import('./generator.js')
let schema: typeof import('../../../../drizzle/schema.js')
let testDb: TestDb

beforeAll(async () => {
  gen = await import('./generator.js')
  schema = await import('../../../../drizzle/schema.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
})

describe('demo data', () => {
  // One demo set at a time: clear it even when a test fails, so one
  // failure doesn't cascade into "already present" in the next test.
  afterEach(async () => {
    await gen.removeDemoData()
  })

  it('generates into its own team, scopes the calendar, and removes cleanly', async () => {
    const [realTeam] = await testDb.insert(schema.teams).values({ name: 'Real', slug: 'real' }).returning()
    const [admin] = await testDb.insert(schema.users).values({ oktaId: 'okta-admin', email: 'admin@example.com', displayName: 'Admin', isAppAdmin: true }).returning()
    const [other] = await testDb.insert(schema.users).values({ oktaId: 'okta-other', email: 'other@example.com', displayName: 'Other' }).returning()
    await testDb.insert(schema.notifications).values({ userId: other!.id, teamId: realTeam!.id, kind: 'nudge', message: 'real nudge' })

    const result = await gen.generateDemoData({ contributorCount: 3, weeksBack: 2, includeAdmin: true, adminUserId: admin!.id, now: new Date('2026-10-21T12:00:00Z') })
    expect(result.teamId).not.toBe(realTeam!.id)
    expect(result.usersCreated).toBe(3)

    const [demoTeam] = await testDb.select().from(schema.teams).where(eq(schema.teams.slug, gen.DEMO_TEAM_SLUG))
    expect(demoTeam?.id).toBe(result.teamId)
    expect(await testDb.select().from(schema.activities).where(eq(schema.activities.teamId, realTeam!.id))).toHaveLength(0)
    expect(await testDb.select().from(schema.teamMembers).where(eq(schema.teamMembers.teamId, realTeam!.id))).toHaveLength(0)
    const demoActivities = await testDb.select().from(schema.activities).where(eq(schema.activities.teamId, result.teamId))
    expect(demoActivities.length).toBe(result.activitiesCreated)

    const products = await testDb.select({ name: schema.products.name }).from(schema.products).where(like(schema.products.name, '[Demo] %'))
    expect(products.map((p) => p.name)).toContain('[Demo] Core Platform')

    const [demoUser] = await testDb.select().from(schema.users).where(like(schema.users.email, `%${gen.DEMO_EMAIL_SUFFIX}`)).limit(1)
    expect(await gen.isDemoCalendarUser(admin!.id)).toBe(true)
    expect(await gen.isDemoCalendarUser(demoUser!.id)).toBe(true)
    expect(await gen.isDemoCalendarUser(other!.id)).toBe(false)

    await expect(gen.generateDemoData({ contributorCount: 1, weeksBack: 1, includeAdmin: true, adminUserId: admin!.id })).rejects.toBeInstanceOf(gen.DemoDataExistsError)

    // The richer data the dashboards need, all inside the demo team.
    const [cost] = await testDb.select().from(schema.costGroupTeams).where(eq(schema.costGroupTeams.teamId, result.teamId))
    expect(cost).toBeDefined()
    expect(await testDb.select().from(schema.subteams).where(eq(schema.subteams.teamId, result.teamId))).toHaveLength(2)
    expect(await testDb.select().from(schema.attachRateFields).where(eq(schema.attachRateFields.teamId, result.teamId))).toHaveLength(1)
    expect((await testDb.select().from(schema.crmOpportunityCoverage)).length).toBeGreaterThan(10)
    expect((await testDb.select().from(schema.crmHistoricalEvents)).every((r) => r.teamId === result.teamId)).toBe(true)
    const now = new Date('2026-10-21T12:00:00Z')
    expect(demoActivities.every((a) => a.startDatetime.getTime() <= now.getTime())).toBe(true)
    const oppLinked = demoActivities.filter((a) => a.crmWhatType === 'Opportunity')
    expect(oppLinked.length).toBeGreaterThan(0)
    expect(oppLinked.every((a) => !!a.salesStage && !!a.forecastCategory && !!a.oppCloseDate)).toBe(true)
    expect(demoActivities.some((a) => !!a.subtypeId)).toBe(true)
    const calendarLinked = demoActivities.filter((a) => a.outlookEventId)
    expect(calendarLinked.length).toBeGreaterThan(0)
    const stored = await testDb.select({ id: schema.outlookEvents.id }).from(schema.outlookEvents)
    const storedIds = new Set(stored.map((r) => r.id))
    expect(calendarLinked.filter((a) => a.userId !== admin!.id).every((a) => storedIds.has(a.outlookEventId!))).toBe(true)
    // A few rows in each exception state.
    expect(demoActivities.some((a) => a.status === 'draft')).toBe(true)
    expect(demoActivities.filter((a) => a.crmSyncStatus === 'failed')).toHaveLength(3)
    expect(demoActivities.filter((a) => a.crmSyncStatus === 'failed').every((a) => a.crmNextRetryAt === null)).toBe(true)
    expect(demoActivities.some((a) => a.crmSyncStatus === 'synced' && a.crmRecordId?.startsWith('demo-'))).toBe(true)
    expect(demoActivities.some((a) => a.crmWhatDeleted)).toBe(true)
    expect(demoActivities.some((a) => a.userId === admin!.id && a.outlookDeletedAt && !a.crmRecordId)).toBe(true)
    expect((await testDb.select().from(schema.nonActivityEvents)).length).toBeGreaterThan(0)
    // The fixture calendar is the same whatever window is requested.
    const day = gen.generateDemoOutlookEvents('2026-10-19T00:00:00Z', '2026-10-20T00:00:00Z', demoUser!.id, { name: demoUser!.displayName, email: demoUser!.email })
    const week = gen.generateDemoOutlookEvents('2026-10-19T00:00:00Z', '2026-10-26T00:00:00Z', demoUser!.id, { name: demoUser!.displayName, email: demoUser!.email })
    expect(week.slice(0, day.length).map((e) => e.id)).toEqual(day.map((e) => e.id))

    // Sample Gong calls with transcripts, links and AI Notes (v1.459.0).
    const demoCalls = await testDb.select().from(schema.gongCalls)
    expect(demoCalls.length).toBeGreaterThan(0)
    expect(demoCalls.every((c) => c.id.startsWith('demo-gong-') && c.url === null)).toBe(true)
    expect(await testDb.select().from(schema.gongTranscriptCache)).toHaveLength(demoCalls.length)
    const links = await testDb.select().from(schema.activityGongCalls)
    expect(links.length).toBeGreaterThan(0)
    const demoActivityIds = new Set(demoActivities.map((a) => a.id))
    expect(links.every((l) => demoActivityIds.has(l.activityId))).toBe(true)
    expect(links.length).toBeLessThan(demoCalls.length) // some are left as suggestions
    const aiNotes = await testDb.select().from(schema.activityAiNotes)
    expect(aiNotes.length).toBeGreaterThan(0)
    expect(aiNotes.every((n) => n.model === 'Demo sample' && n.providerId === null)).toBe(true)
    const statuses = new Set((await testDb.select().from(schema.activityAiNoteItems)).map((i) => i.status))
    expect(statuses).toEqual(new Set(['to_review', 'kept']))
    expect(demoTeam?.aiNotesEnabled).toBe(true)
    // AI Assessments assigned to the demo team, with scores (v1.464.0).
    const rubrics = await testDb.select().from(schema.aiAssessments)
    expect(rubrics.length).toBeGreaterThan(0)
    expect(rubrics.every((r) => r.teamId === demoTeam!.id)).toBe(true)
    expect((await testDb.select().from(schema.aiAssessmentAssignments)).length).toBe(rubrics.length)
    const scores = await testDb.select().from(schema.activityAiAssessmentScores)
    expect(scores.length).toBeGreaterThan(0)
    expect(scores.every((sc) => demoActivityIds.has(sc.activityId) && sc.model === 'Demo sample' && sc.zeroedScore >= 0 && sc.zeroedScore <= 100)).toBe(true)
    expect(new Set(scores.map((sc) => sc.zeroedScore)).size).toBeGreaterThan(1)
    // Settings Profiles: one starred Default, each assessment on its own
    // profile, one Replace, and demo AI Note items in their custom sections (v1.473.0).
    const profiles = await testDb.select().from(schema.aiNoteProfiles).where(eq(schema.aiNoteProfiles.teamId, demoTeam!.id))
    expect(profiles.filter((p) => p.isDefault)).toHaveLength(1)
    expect(profiles.some((p) => p.combineMode === 'replace')).toBe(true)
    const profileIds = new Set(profiles.map((p) => p.id))
    expect(rubrics.every((r) => r.aiNoteProfileId !== null && profileIds.has(r.aiNoteProfileId))).toBe(true)
    // Which activities get a demo AI Note depends on the date, so the custom
    // sections are checked on the scripts, and on any seeded items.
    const scriptSections = new Set(Object.values(SCRIPTS).flatMap((sc) => sc.items.map((i) => i.section)))
    expect(Object.values(DEMO_CUSTOM_SECTIONS).every((c) => scriptSections.has(c.key))).toBe(true)
    const customItems = (await testDb.select().from(schema.activityAiNoteItems)).filter((i) => i.section.startsWith('c_'))
    expect(customItems.every((i) => i.sectionMeta !== null)).toBe(true)

    // Team templates for Plan a Demo (v1.494.0), each with products.
    const templates = await testDb.select().from(schema.demoTemplates)
    expect(templates.length).toBeGreaterThan(0)
    expect(templates.every((tpl) => tpl.scope === 'team' && tpl.teamId === demoTeam!.id)).toBe(true)
    const templateProducts = await testDb.select().from(schema.demoTemplateProducts)
    expect(new Set(templateProducts.map((tp) => tp.templateId)).size).toBe(templates.length)
    // Some sample demos were planned from a template and some were not (v1.498.0).
    const seededDemos = await testDb.select().from(schema.demos)
    const fromTemplate = seededDemos.filter((d) => d.templateId !== null)
    expect(fromTemplate.length).toBeGreaterThan(0)
    expect(fromTemplate.length).toBeLessThan(seededDemos.length)
    expect(fromTemplate.every((d) => templates.some((tpl) => tpl.id === d.templateId && tpl.name === d.templateName))).toBe(true)
    // v1.532.1: upcoming demos with no activity keep an Opportunity's Stage, Forecast, Amount and Close
    // date, and stored customer meetings carry the record a calendar sync would suggest.
    // v1.585.0: with no CRM connected, one names its company and deal as typed text instead.
    const typed = seededDemos.filter((d) => d.dealName)
    expect(typed).toHaveLength(1)
    expect([typed[0]!.crmWhatId, typed[0]!.noDeal, typed[0]!.dealName]).toEqual([null, false, 'Platform rollout'])
    const standalone = seededDemos.filter((d) => d.activityId === null && !d.dealName)
    expect(standalone.length).toBeGreaterThan(0)
    expect(standalone.every((d) => d.crmWhatType === 'Opportunity' && !!d.crmSalesStage && !!d.crmForecastCategory && d.crmAmount !== null && !!d.crmCloseDate)).toBe(true)
    // Which subjects land on which days depends on the date and the generated user ids, so every stored
    // meeting is checked against the subject rule rather than expecting one customer to appear.
    const storedMeetings = await testDb.select().from(schema.outlookEvents)
    const customerMeetings = storedMeetings.filter((m) => !!gen.suggestedCrmColumns(m.subject ?? '', new Date()).suggestedCrmAccountId)
    expect(customerMeetings.length).toBeGreaterThan(0)
    expect(customerMeetings.every((m) => {
      const want = gen.suggestedCrmColumns(m.subject ?? '', new Date())
      return m.suggestedCrmAccountId === want.suggestedCrmAccountId && m.suggestedCrmOpportunityId === want.suggestedCrmOpportunityId && !!m.suggestedCrmAccountName
    })).toBe(true)
    expect(customerMeetings.filter((m) => (m.subject ?? '').includes('BetaCo')).every((m) => m.suggestedCrmOpportunityId === 'demo-opp-002')).toBe(true)
    const internalMeetings = storedMeetings.filter((m) => !gen.suggestedCrmColumns(m.subject ?? '', new Date()).suggestedCrmAccountId)
    expect(internalMeetings.every((m) => m.suggestedCrmOpportunityId === null && m.suggestedCrmAccountId === null)).toBe(true)

    const removed = await gen.removeDemoData()
    expect(removed.teams).toBe(1)
    expect(await testDb.select().from(schema.demoTemplates)).toHaveLength(0)
    expect(removed.users).toBe(3)
    expect(removed.activities).toBe(result.activitiesCreated)
    expect(await testDb.select().from(schema.teams).where(eq(schema.teams.slug, gen.DEMO_TEAM_SLUG))).toHaveLength(0)
    expect(await testDb.select().from(schema.notifications).where(eq(schema.notifications.userId, other!.id))).toHaveLength(1)
    expect(await gen.isDemoCalendarUser(admin!.id)).toBe(false)
    expect(await gen.demoDataStatus()).toMatchObject({ team: null, users: 0, activities: 0, capacityGroups: 0 })
    expect(await testDb.select().from(schema.crmOpportunityCoverage)).toHaveLength(0)
    expect(await testDb.select().from(schema.crmHistoricalEvents)).toHaveLength(0)
    expect(await testDb.select().from(schema.outlookEvents)).toHaveLength(0)
    expect(await testDb.select().from(schema.costGroups).where(like(schema.costGroups.name, '[Demo] %'))).toHaveLength(0)
    expect(await testDb.select().from(schema.subteamUsers)).toHaveLength(0)
    expect(await testDb.select().from(schema.gongCalls)).toHaveLength(0)
    expect(await testDb.select().from(schema.gongTranscriptCache)).toHaveLength(0)
    expect(await testDb.select().from(schema.activityAiNotes)).toHaveLength(0)
    expect(await testDb.select().from(schema.aiAssessments)).toHaveLength(0)
    expect(await testDb.select().from(schema.activityAiAssessmentScores)).toHaveLength(0)
    expect(await testDb.select().from(schema.aiNoteProfiles)).toHaveLength(0)
  })

  it('plants the anomalies the What changed panel looks for', async () => {
    const [admin] = await testDb.insert(schema.users).values({ oktaId: 'okta-admin-2', email: 'admin2@example.com', displayName: 'Admin Two', isAppAdmin: true }).returning()
    const now = new Date('2026-10-21T12:00:00Z')
    const result = await gen.generateDemoData({ contributorCount: 4, weeksBack: 8, includeAdmin: false, adminUserId: admin!.id, now })
    const rows = await testDb.select().from(schema.activities).where(eq(schema.activities.teamId, result.teamId))
    const lastWeekStart = new Date('2026-10-12T00:00:00Z').getTime()
    const lastWeekEnd = new Date('2026-10-19T00:00:00Z').getTime()
    const hoursBy = new Map<string, number>()
    for (const r of rows) {
      if (r.startDatetime.getTime() < lastWeekStart || r.startDatetime.getTime() >= lastWeekEnd) continue
      hoursBy.set(r.userId, (hoursBy.get(r.userId) ?? 0) + Number(r.effortHours))
    }
    const totals = [...hoursBy.values()].sort((a, b) => b - a)
    expect(totals[0]).toBeGreaterThan(37.5)
    expect(hoursBy.size).toBe(3)
    await gen.removeDemoData()
  })

  it('makes the What changed panel fire on a real run', async () => {
    const [admin] = await testDb.insert(schema.users).values({ oktaId: 'okta-admin-3', email: 'admin3@example.com', displayName: 'Admin Three', isAppAdmin: true }).returning()
    // detectAnomalies reads the real clock, so generate against it too.
    const result = await gen.generateDemoData({ contributorCount: 5, weeksBack: 12, includeAdmin: false, adminUserId: admin!.id })
    const { detectAnomalies } = await import('../dashboards/anomalies.js')
    const found = await detectAnomalies({ teamIds: [result.teamId], productCond: null })
    expect(found.insufficientHistory).toBe(false)
    const codes = found.anomalies.map((a) => a.code)
    expect(codes).toEqual(expect.arrayContaining(['account_burn_spike', 'contributor_logging_stopped', 'contributor_over_capacity', 'activity_type_surge']))
    await gen.removeDemoData()
  })

  it('creates a demo leader whose sign-in stays shown on Current state', async () => {
    const { verifyPassword } = await import('../auth/password.js')
    // Two weeks, not one: early on a Monday (UTC) the current week has no
    // past days yet, so a one-week run makes no activities to park below.
    const [admin] = await testDb.insert(schema.users).values({ oktaId: 'okta-admin-5', email: 'admin5@example.com', displayName: 'Admin Five', isAppAdmin: true }).returning()
    const result = await gen.generateDemoData({ contributorCount: 2, weeksBack: 2, includeAdmin: false, adminUserId: admin!.id, createLeaderLogin: true })
    expect(result.leaderLogin?.email).toBe(gen.DEMO_LEADER_EMAIL)
    const [leader] = await testDb.select().from(schema.users).where(eq(schema.users.email, gen.DEMO_LEADER_EMAIL))
    expect(leader?.authMethod).toBe('password')
    // Not forced to change: Current state keeps showing this password.
    expect(leader?.mustChangePassword).toBe(false)
    expect(verifyPassword(result.leaderLogin!.password, leader!.passwordHash!)).toBe(true)
    const status = await gen.demoDataStatus()
    expect(status.leader).toEqual({ email: gen.DEMO_LEADER_EMAIL, password: result.leaderLogin!.password, passwordWorks: true })
    // Stored encrypted, never as plain text.
    const [flagRow] = await testDb.select().from(schema.systemSettings).where(eq(schema.systemSettings.key, gen.DEMO_OUTLOOK_FLAG_KEY))
    expect(JSON.stringify(flagRow?.value)).not.toContain(result.leaderLogin!.password)
    const memberships = await testDb.select().from(schema.teamMembers).where(eq(schema.teamMembers.userId, leader!.id))
    expect(memberships).toEqual([expect.objectContaining({ teamId: result.teamId, role: 'leader' })])

    // Demo rows never reach a CRM: the write-back guard parks them.
    const { parkDemoActivitySync, DEMO_SYNC_ERROR } = await import('./ids.js')
    const [row] = await testDb.select({ id: schema.activities.id }).from(schema.activities).where(eq(schema.activities.teamId, result.teamId)).limit(1)
    expect(await parkDemoActivitySync(row!.id)).toBe(true)
    const [parked] = await testDb.select().from(schema.activities).where(eq(schema.activities.id, row!.id))
    expect(parked).toMatchObject({ crmSyncStatus: 'failed', crmSyncError: DEMO_SYNC_ERROR, crmNextRetryAt: null })

    const removed = await gen.removeDemoData()
    expect(removed.users).toBe(3)
    expect(await testDb.select().from(schema.users).where(eq(schema.users.email, gen.DEMO_LEADER_EMAIL))).toHaveLength(0)
  })

  it('adds Leads, Campaigns, nudge history and announcements', async () => {
    const [admin] = await testDb.insert(schema.users).values({ oktaId: 'okta-admin-6', email: 'admin6@example.com', displayName: 'Admin Six', isAppAdmin: true }).returning()
    const result = await gen.generateDemoData({ contributorCount: 4, weeksBack: 8, includeAdmin: false, adminUserId: admin!.id, createLeaderLogin: true })
    const rows = await testDb.select().from(schema.activities).where(eq(schema.activities.teamId, result.teamId))
    expect(rows.some((r) => r.crmWhoType === 'Lead' && r.crmWhoId?.startsWith('demo-lead-'))).toBe(true)
    const campaignRows = rows.filter((r) => r.crmWhatType === 'Campaign')
    expect(campaignRows.length).toBeGreaterThan(0)
    expect(campaignRows.every((r) => r.marketingEventName === r.crmWhatName)).toBe(true)
    expect((await testDb.select().from(schema.crmLeadAccountLink)).map((l) => l.accountId).sort()).toEqual(['demo-acc-003', 'demo-acc-005'])
    const events = await testDb.select().from(schema.nudgeEvents).where(eq(schema.nudgeEvents.teamId, result.teamId))
    expect(events.length).toBeGreaterThan(0)
    expect(events.every((e) => !e.message.includes('{'))).toBe(true)
    expect(new Set(events.map((e) => e.triggerType)).size).toBeGreaterThan(1)
    expect((await testDb.select().from(schema.nudgeDismissals)).length).toBeGreaterThan(0)
    const notes = await testDb.select().from(schema.announcements).where(eq(schema.announcements.teamId, result.teamId))
    expect(notes.map((n) => n.targetType).sort()).toEqual(['subteam', 'team', 'team', 'user'])
    // Nothing running targets the whole team, so the admin gets no banner.
    const today = new Date().toISOString().slice(0, 10)
    expect(notes.filter((n) => n.targetType === 'team').every((n) => n.startDate > today || (n.endDate !== null && n.endDate < today))).toBe(true)

    await gen.removeDemoData()
    expect(await testDb.select().from(schema.crmLeadAccountLink)).toHaveLength(0)
    expect(await testDb.select().from(schema.nudgeEvents)).toHaveLength(0)
    expect(await testDb.select().from(schema.nudgeDismissals)).toHaveLength(0)
    expect(await testDb.select().from(schema.announcements)).toHaveLength(0)
  })

  it('speaks HubSpot when HubSpot is the CRM', async () => {
    const { setCrmProviderId } = await import('../crm/providerSetting.js')
    const { HUBSPOT_PROJECTS_OBJECT_TYPE_ID } = await import('../../../shared/hubspot.js')
    await setCrmProviderId('hubspot')
    try {
      const [admin] = await testDb.insert(schema.users).values({ oktaId: 'okta-admin-7', email: 'admin7@example.com', displayName: 'Admin Seven', isAppAdmin: true }).returning()
      const result = await gen.generateDemoData({ contributorCount: 3, weeksBack: 3, includeAdmin: false, adminUserId: admin!.id })
      const rows = await testDb.select().from(schema.activities).where(eq(schema.activities.teamId, result.teamId))
      const stages = new Set(rows.map((r) => r.salesStage).filter(Boolean))
      expect(stages.has('Technical Validation')).toBe(false)
      expect([...stages].some((s) => ['Presentation Scheduled', 'Contract Sent', 'Closed Won', 'Closed Lost', 'Decision Maker Bought-In', 'Qualified To Buy', 'Appointment Scheduled'].includes(s!))).toBe(true)
      expect(rows.filter((r) => r.crmRelatedId).every((r) => r.crmRelatedType === HUBSPOT_PROJECTS_OBJECT_TYPE_ID)).toBe(true)
      const extras = await testDb.select().from(schema.teamActivityTypeCrmExtras)
      expect(extras.some((e) => (e.config as { sobject?: string }).sobject === HUBSPOT_PROJECTS_OBJECT_TYPE_ID)).toBe(true)
    } finally {
      await setCrmProviderId('salesforce')
    }
  })

  it('keeps the demo pipeline out of real teams\' Attach Rate', async () => {
    const { demoCoverageCondFor } = await import('./ids.js')
    const { and } = await import('drizzle-orm')
    const [admin] = await testDb.insert(schema.users).values({ oktaId: 'okta-admin-4', email: 'admin4@example.com', displayName: 'Admin Four', isAppAdmin: true }).returning()
    const [real] = await testDb.insert(schema.teams).values({ name: 'Real 2', slug: 'real-2' }).returning()
    await testDb.insert(schema.crmOpportunityCoverage).values({ oppId: '006000000000001AAA', oppName: 'Real Opp' })
    const result = await gen.generateDemoData({ contributorCount: 2, weeksBack: 2, includeAdmin: false, adminUserId: admin!.id })
    const col = schema.crmOpportunityCoverage.oppId
    const ids = async (scope: string[]) => (await testDb.select({ id: col }).from(schema.crmOpportunityCoverage).where(and(demoCoverageCondFor(col, scope, result.teamId)))).map((r) => r.id)
    expect(await ids([real!.id])).toEqual(['006000000000001AAA'])
    const demoOnly = await ids([result.teamId])
    expect(demoOnly.length).toBeGreaterThan(10)
    expect(demoOnly.every((id) => id.startsWith('demo-'))).toBe(true)
    await gen.removeDemoData()
    expect(await testDb.select({ id: col }).from(schema.crmOpportunityCoverage)).toEqual([{ id: '006000000000001AAA' }])
  })

  it('lays the data out in a timezone with the status mix, PTO, notes and the admin in Scheduling', async () => {
    const [admin] = await testDb.insert(schema.users).values({ oktaId: 'okta-admin-8', email: 'admin8@example.com', displayName: 'Admin Eight', isAppAdmin: true }).returning()
    const now = new Date('2026-10-21T20:00:00Z') // Wednesday, 16:00 in New York
    const tz = 'America/New_York'
    const result = await gen.generateDemoData({
      contributorCount: 3, weeksBack: 6, includeAdmin: true, adminUserId: admin!.id, now,
      timezone: tz, approvedPct: 70, declinedPct: 20, oooPct: 10, ptoDaysPerPerson: 2,
    })
    const people = await testDb.select().from(schema.users).where(like(schema.users.email, `%${gen.DEMO_EMAIL_SUFFIX}`))
    expect(people.every((p) => p.timezone === tz)).toBe(true)

    // Meetings start 9:30 local or later; local hour is read in the zone.
    const hourIn = (d: Date) => Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(d))
    const stored = await testDb.select().from(schema.outlookEvents)
    const timed = stored.filter((e) => !e.isAllDay)
    expect(timed.length).toBeGreaterThan(0)
    expect(timed.every((e) => hourIn(e.startDatetime) >= 9 && hourIn(e.startDatetime) < 18)).toBe(true)
    expect(stored.some((e) => e.responseStatus === 'declined' && e.showAs === 'free')).toBe(true)
    expect(stored.some((e) => e.subject === 'Out of office' && e.showAs === 'oof')).toBe(true)

    // PTO rows, an all-day PTO event, and nothing logged that day.
    const pto = await testDb.select().from(schema.userPtoDays)
    expect(pto.length).toBeGreaterThanOrEqual(3 * 2)
    expect(pto.some((p) => p.date > '2026-10-21')).toBe(true)
    const acts = await testDb.select().from(schema.activities).where(eq(schema.activities.teamId, result.teamId))
    const { localDateOf } = await import('./timezone.js')
    for (const p of pto) {
      expect(acts.some((a) => a.userId === p.userId && localDateOf(a.startDatetime, tz) === p.date)).toBe(false)
    }
    expect(stored.some((e) => e.subject === 'PTO' && pto.some((p) => p.userId === e.userId))).toBe(true)

    // Notes for the admin (My Notes "mine") and for the team.
    const notes = await testDb.select().from(schema.activityNotes)
    expect(notes.some((n) => n.createdBy === admin!.id)).toBe(true)
    expect(notes.some((n) => people.some((p) => p.id === n.createdBy))).toBe(true)
    expect((await gen.demoDataStatus()).notes).toBe(notes.length)

    // The admin is in a subteam, and their live fixture calendar follows
    // the stored settings (local working hours).
    const subteamRows = await testDb.select().from(schema.subteamUsers).where(eq(schema.subteamUsers.userId, admin!.id))
    expect(subteamRows).toHaveLength(1)
    const adminCal = await gen.demoCalendarFor(admin!.id, '2026-10-19T04:00:00Z', '2026-10-24T04:00:00Z')
    expect(adminCal!.filter((e) => !e.isAllDay).every((e) => hourIn(new Date(e.start)) >= 9)).toBe(true)
    // Demo people's live calendar matches what was stored for them.
    const person = people[0]!
    const linked = acts.filter((a) => a.userId === person.id && a.outlookEventId)
    const liveAll = await gen.demoCalendarFor(person.id, '2026-09-01T00:00:00Z', now.toISOString())
    const liveIds = new Set(liveAll!.map((e) => e.id))
    expect(linked.every((a) => liveIds.has(a.outlookEventId!))).toBe(true)
    expect(await gen.demoCalendarFor('00000000-0000-0000-0000-000000000000', '2026-10-19T00:00:00Z', '2026-10-24T00:00:00Z')).toBeNull()

    // Settings are kept for the form and for Reseed.
    expect((await gen.demoDataStatus()).settings).toMatchObject({ timezone: tz, declinedPct: 20, oooPct: 10, ptoDaysPerPerson: 2, contributorCount: 3, weeksBack: 6 })
  })

  it('gives most activities a Subtype and works the admin\'s activity names into titles', async () => {
    const [admin] = await testDb.insert(schema.users).values({ oktaId: `okta-admin-content-${Date.now()}`, email: `admin-content-${Date.now()}@example.com`, displayName: 'Admin Content', isAppAdmin: true }).returning()
    const names = ['Zero Trust workshop', '  zero trust WORKSHOP ', 'Quarterly architecture review', '']
    const result = await gen.generateDemoData({
      contributorCount: 3, weeksBack: 4, includeAdmin: true, adminUserId: admin!.id,
      now: new Date('2026-10-21T20:00:00Z'), activityNames: names,
    })
    const acts = await testDb.select().from(schema.activities).where(eq(schema.activities.teamId, result.teamId))
    expect(acts.length).toBeGreaterThan(20)
    const withSubtype = acts.filter((a) => a.subtypeId).length
    expect(withSubtype / acts.length).toBeGreaterThan(0.75)
    // Meeting has no default Subtypes; the demo team gets some.
    const [meeting] = await testDb.select().from(schema.teamActivityTypes)
      .where(eq(schema.teamActivityTypes.teamId, result.teamId)).then((rows) => rows.filter((r) => r.name === 'Meeting'))
    const meetingSubtypes = await testDb.select().from(schema.teamActivityTypeSubtypes).where(eq(schema.teamActivityTypeSubtypes.teamActivityTypeId, meeting!.id))
    expect(meetingSubtypes.length).toBeGreaterThan(0)

    expect(acts.some((a) => a.title.startsWith('Zero Trust workshop — '))).toBe(true)
    expect(acts.some((a) => a.title.startsWith('Quarterly architecture review — '))).toBe(true)
    const stored = await testDb.select().from(schema.outlookEvents)
    expect(stored.some((e) => / — (Acme Inc\.|BetaCo|CtrlCo|Delta Health|Echo Industries|Foxtrot Logistics|India Pharma|Golf Bank)$/.test(e.subject ?? ""))).toBe(true)
    // Cleaned and kept for Reseed; live calendars use them too.
    expect((await gen.demoDataStatus()).settings.activityNames).toEqual(['Zero Trust workshop', 'Quarterly architecture review'])
    // Not the planted deleted meeting: it is missing from the live calendar on purpose, and rows come back in no set order.
    const person = acts.find((a) => a.outlookEventId && !a.outlookDeletedAt && a.title.includes('workshop'))
    if (person) {
      const live = await gen.demoCalendarFor(person.userId, '2026-09-01T00:00:00Z', '2026-10-22T00:00:00Z')
      expect(live!.some((e) => e.id === person.outlookEventId && e.subject === person.title)).toBe(true)
    }
  })

  it('reseeds from the stored settings and keeps the leader password', async () => {
    const [admin] = await testDb.insert(schema.users).values({ oktaId: 'okta-admin-9', email: 'admin9@example.com', displayName: 'Admin Nine', isAppAdmin: true }).returning()
    const first = await gen.generateDemoData({ contributorCount: 2, weeksBack: 2, includeAdmin: true, adminUserId: admin!.id, createLeaderLogin: true, timezone: 'Europe/Berlin' })
    const again = await gen.reseedDemoData({ adminUserId: admin!.id, overrides: { contributorCount: 3 } })
    expect(again.teamId).not.toBe(first.teamId)
    expect(again.usersCreated).toBe(3)
    expect(again.leaderLogin?.password).toBe(first.leaderLogin!.password)
    const status = await gen.demoDataStatus()
    expect(status.settings).toMatchObject({ contributorCount: 3, weeksBack: 2, timezone: 'Europe/Berlin', createLeaderLogin: true })
    expect(status.leader?.passwordWorks).toBe(true)
    await gen.removeDemoData()
    // Remove keeps the settings, drops the password.
    const after = await gen.demoDataStatus()
    expect(after.settings.timezone).toBe('Europe/Berlin')
    expect(after.leader).toBeNull()
    const [flagRow] = await testDb.select().from(schema.systemSettings).where(eq(schema.systemSettings.key, gen.DEMO_OUTLOOK_FLAG_KEY))
    expect((flagRow?.value as { leaderPassword?: string | null }).leaderPassword ?? null).toBeNull()
  })

  it('fills four demo products with sample demo content and removes only what it seeded', async () => {
    const [admin] = await testDb.insert(schema.users).values({ oktaId: `okta-admin-content-${Date.now()}`, email: `admin-content-${Date.now()}@example.com`, displayName: 'Admin Content', isAppAdmin: true }).returning()
    // An install whose admin deleted the base library personas (v1.540.0), so Demo Data adds them back.
    await testDb.delete(schema.demoRoles)
    // Rows an admin made before generating: same label as a sample role, plus a pain of their own.
    const [ownRole] = await testDb.insert(schema.demoRoles).values({ label: 'security lead', groupLabel: 'Mine' }).returning()
    const [ownPain] = await testDb.insert(schema.demoPains).values({ label: 'Our own pain' }).returning()

    await gen.generateDemoData({ contributorCount: 2, weeksBack: 1, includeAdmin: false, adminUserId: admin!.id })
    const demoProducts = await testDb.select().from(schema.products).where(like(schema.products.name, '[Demo] %'))
    const published = demoProducts.filter((p) => p.demoStatus === 'published')
    expect(published.map((p) => p.name).sort()).toEqual(content.DEMO_PRODUCT_CONTENT.map((c) => `[Demo] ${c.product}`).sort())
    expect(published.every((p) => p.tagline !== '' && p.closingQuestion !== '' && p.resonatedOptions.length > 0 && p.demoReviewedBy === admin!.id)).toBe(true)
    expect(demoProducts.filter((p) => p.demoStatus === 'draft')).toHaveLength(demoProducts.length - published.length)

    const steps = await testDb.select().from(schema.demoSteps)
    for (const p of published) {
      const mine = steps.filter((s) => s.productId === p.id).sort((a, b) => a.position - b.position)
      expect(mine.map((s) => s.position)).toEqual(mine.map((_, i) => i))
      expect(mine[0]!.role).toBe('opening')
      expect(mine[mine.length - 1]!.role).toBe('closing')
      expect(mine.some((s) => s.optional)).toBe(true)
    }
    const publishedIds = new Set(published.map((p) => p.id))
    // v1.585.0: the sample use case kept for All products has its own steps, with no product.
    const sharedSteps = steps.filter((s) => s.productId === null)
    expect(sharedSteps.map((s) => s.title)).toEqual(useCaseFixtures.DEMO_SHARED_USE_CASE.steps.map((s) => s.title))
    expect(steps.every((s) => s.productId === null || publishedIds.has(s.productId))).toBe(true)
    // Use Cases (v1.547.0): every sample step sits in a use case, the steps still run opening to closing,
    // and every value statement, story and question a fixture names was found.
    const useCases = await testDb.select().from(schema.demoUseCases)
    expect(useCases.filter((u) => u.approvedAt !== null)).toHaveLength(useCaseFixtures.DEMO_USE_CASE_FIXTURES.length + 1)
    expect(useCases.filter((u) => u.productId === null).map((u) => [u.position, u.title])).toEqual([[0, useCaseFixtures.DEMO_SHARED_USE_CASE.title]])
    expect(useCases.filter((u) => u.approvedAt === null).map((u) => u.title)).toEqual([useCaseFixtures.DEMO_USER_CREATED_USE_CASE.title])
    expect(steps.every((s) => useCases.some((u) => u.id === s.useCaseId && u.productId === s.productId && u.approvedAt !== null))).toBe(true)
    for (const p of published) {
      const order = useCases.filter((u) => u.productId === p.id).sort((a, b) => a.position - b.position).map((u) => u.id)
      const mine = steps.filter((s) => s.productId === p.id).sort((a, b) => a.position - b.position)
      expect(mine.map((s) => order.indexOf(s.useCaseId!))).toEqual(mine.map((s) => order.indexOf(s.useCaseId!)).sort((a, b) => a - b))
    }
    const useCaseLinks = await testDb.select().from(schema.demoUseCaseLinks)
    expect(useCaseLinks).toHaveLength(useCaseFixtures.DEMO_USE_CASE_FIXTURES.reduce((n, f) => n + f.outcomes.length + f.values.length + f.stories.length + f.questions.length, 0) + useCaseFixtures.DEMO_SHARED_USE_CASE.questions.length)
    for (const f of useCaseFixtures.DEMO_USE_CASE_FIXTURES) {
      const c = content.DEMO_PRODUCT_CONTENT.find((x) => x.product === f.product)!
      expect(f.steps.every((title) => c.steps.some((s) => s.title === title))).toBe(true)
    }
    for (const c of content.DEMO_PRODUCT_CONTENT) {
      const named = useCaseFixtures.DEMO_USE_CASE_FIXTURES.filter((f) => f.product === c.product).flatMap((f) => f.steps)
      expect(named).toEqual(c.steps.map((s) => s.title))
    }
    // Approved content, plus what the sample contributors added, which waits unapproved with their name on it.
    const added = content.DEMO_USER_CREATED.length
    const questions = await testDb.select().from(schema.demoDiscoveryQuestions)
    expect(questions.filter((q) => q.approvedAt !== null && q.productId !== null).length).toBe(content.DEMO_PRODUCT_CONTENT.reduce((n, c) => n + c.questions.length, 0))
    // v1.541.0: open questions kept for All products, in order, under their headings.
    const general = questions.filter((q) => q.productId === null).sort((a, b) => a.position - b.position)
    expect(general.map((q) => [q.position, q.kind, q.groupLabel, q.question])).toEqual(content.DEMO_ALL_PRODUCTS_QUESTIONS.map((q, i) => [i, 'open', q.group, q.question]))
    expect(questions.filter((q) => q.approvedAt === null && q.createdBy !== null).length).toBe(added)
    const objections = await testDb.select().from(schema.demoObjections)
    expect(objections.filter((o) => o.approvedAt !== null && o.productId !== null).length).toBe(content.DEMO_PRODUCT_CONTENT.reduce((n, c) => n + c.objections.length, 0))
    expect(objections.filter((o) => o.productId === null).map((o) => o.question)).toEqual(content.DEMO_ALL_PRODUCTS_OBJECTIONS.map(([question]) => question))
    expect(objections.filter((o) => o.approvedAt === null && o.createdBy !== null).length).toBe(added)
    expect((await testDb.select().from(schema.demoCompetitorCards)).length).toBe(content.DEMO_PRODUCT_CONTENT.reduce((n, c) => n + c.competitors.length, 0))

    // The admin's role with the same label is kept as is, not duplicated.
    const roles = await testDb.select().from(schema.demoRoles)
    expect(roles).toHaveLength(content.DEMO_ROLE_FIXTURES.length + 1)
    expect(roles.filter((r) => r.approvedAt === null).map((r) => r.label)).toEqual([content.DEMO_USER_CREATED_ROLE.label])
    expect(roles.filter((r) => r.label.toLowerCase() === 'security lead')).toEqual([expect.objectContaining({ id: ownRole!.id, groupLabel: 'Mine' })])
    const pains = await testDb.select().from(schema.demoPains)
    expect(pains).toHaveLength(content.DEMO_PAIN_FIXTURES.length + 1 + added)
    expect(pains.filter((p) => p.approvedAt === null).length).toBe(added)
    // Outcomes (v1.537.0): the approved samples plus one a contributor added, waiting for approval.
    const outcomes = await testDb.select().from(schema.demoOutcomes)
    expect(outcomes).toHaveLength(content.DEMO_OUTCOME_FIXTURES.length + 1)
    expect(outcomes.filter((o) => o.approvedAt === null).map((o) => o.label)).toEqual([content.DEMO_USER_CREATED_OUTCOME.label])
    // Script libraries (v1.543.0): the samples plus one unapproved item a contributor added on each page.
    const openQuestions = await testDb.select().from(schema.demoOpenQuestions)
    // The base library (v1.548.0) is there already; a sample with the same text is not added twice.
    const baseQuestions = new Set(DEMO_BASE_OPEN_QUESTIONS.map((q) => q.question.toLowerCase()))
    const sampleOnly = library.DEMO_OPEN_QUESTION_FIXTURES.filter((q) => !baseQuestions.has(q.question.toLowerCase()))
    expect(sampleOnly.length).toBeLessThan(library.DEMO_OPEN_QUESTION_FIXTURES.length)
    expect(openQuestions).toHaveLength(DEMO_BASE_OPEN_QUESTIONS.length + sampleOnly.length + 1)
    expect(openQuestions.filter((q) => q.approvedAt === null).map((q) => q.question)).toEqual([library.DEMO_USER_CREATED_OPEN_QUESTION.question])
    const values = await testDb.select().from(schema.demoValueStatements)
    expect(values).toHaveLength(library.DEMO_VALUE_STATEMENT_FIXTURES.length + 1)
    expect(values.filter((v) => v.approvedAt === null).map((v) => v.statement)).toEqual([library.DEMO_USER_CREATED_VALUE_STATEMENT.statement])
    // Every tie the fixtures name was found: pains and added outcomes by their wording, built-in outcomes by key.
    const ties = await testDb.select().from(schema.demoValueStatementLinks)
    const wanted = library.DEMO_VALUE_STATEMENT_FIXTURES.reduce((n, v) => n + v.pains.length + v.outcomes.length + (v.addedOutcomes?.length ?? 0), 0)
    expect(ties).toHaveLength(wanted)
    const stories = await testDb.select().from(schema.demoStories)
    expect(stories).toHaveLength(library.DEMO_STORY_FIXTURES.length + 1)
    expect(stories.filter((x) => x.approvedAt === null).map((x) => x.title)).toEqual([library.DEMO_USER_CREATED_STORY.title])
    const painLinks = await testDb.select().from(schema.demoPainProducts)
    expect(painLinks.every((l) => publishedIds.has(l.productId))).toBe(true)
    // Every pain and answer is for every product or has at least one product.
    expect(pains.every((p) => p.allProducts || painLinks.some((l) => l.painId === p.id))).toBe(true)
    const answers = await testDb.select().from(schema.demoRescueAnswers)
    expect(answers).toHaveLength(content.DEMO_RESCUE_FIXTURES.length)
    const answerLinks = await testDb.select().from(schema.demoRescueAnswerProducts)
    expect(answers.every((a) => a.allProducts || answerLinks.some((l) => l.answerId === a.id))).toBe(true)

    // Sample planned demos: the demo team's Demo type is marked, each demo has
    // published products, and one is planned from a past Demo activity at most once.
    const demoTeam = (await testDb.select().from(schema.teams)).find((t) => t.slug === gen.DEMO_TEAM_SLUG)!
    const demoType = (await testDb.select().from(schema.teamActivityTypes).where(eq(schema.teamActivityTypes.teamId, demoTeam.id))).filter((t) => t.isDemoType)
    expect(demoType.map((t) => t.name)).toEqual(['Demo'])
    const planned = await testDb.select().from(schema.demos)
    expect(planned.length).toBeGreaterThanOrEqual(4)
    expect(planned.every((d) => d.teamId === demoTeam.id && d.roles.length > 0 && d.painLabel)).toBe(true)
    // A reviewed demo has a disposition, a past review time and follow-ups; every other demo is still planned.
    const reviewed = planned.filter((d) => d.status === 'completed')
    // v1.557.0: a demo that was run is in progress (ended or not) until reviewed; one never run is planned.
    expect(planned.every((d) => d.status === 'completed' || (d.status === (d.runStartedAt ? 'in_progress' : 'planned') && d.disposition === null && d.reviewedAt === null))).toBe(true)
    expect(reviewed.every((d) => d.activityId && d.disposition && (d.disposition !== 'completed' || (d.reviewAssessment && d.reviewSentiment)) && d.outcomeSummary && d.followUps.length > 0 && d.reviewedAt && d.reviewedAt.getTime() <= Date.now())).toBe(true)
    // Each owner's newest demo from a past activity is left waiting for its review, and so is the one auto-ended
    // run (v1.589.0: the newest demo old enough for the pause limit, which can be an older one).
    const fromActivity = planned.filter((d) => d.activityId)
    for (const userId of new Set(fromActivity.map((d) => d.userId))) {
      const own = fromActivity.filter((d) => d.userId === userId).sort((a, b) => b.scheduledStart!.getTime() - a.scheduledStart!.getTime())
      expect(own[0]!.status).toBe('in_progress')
      expect(own.slice(1).every((d) => d.status === (d.runAutoEnded ? 'in_progress' : 'completed'))).toBe(true)
    }
    const mine = planned.filter((d) => d.userId === admin!.id)
    expect(mine.filter((d) => d.scheduledStart && d.scheduledStart.getTime() > Date.now())).toHaveLength(3)
    expect(mine.filter((d) => !d.scheduledStart)).toHaveLength(1)
    const linked = planned.filter((d) => d.activityId)
    expect(new Set(linked.map((d) => d.activityId)).size).toBe(linked.length)
    const linkedActivities = await testDb.select().from(schema.activities)
    for (const d of linked) {
      const a = linkedActivities.find((x) => x.id === d.activityId)!
      expect([a.userId, a.activityTypeId, a.startDatetime.getTime()]).toEqual([d.userId, demoType[0]!.id, d.scheduledStart!.getTime()])
    }
    const plannedProducts = await testDb.select().from(schema.demoProducts)
    expect(planned.every((d) => plannedProducts.some((l) => l.demoId === d.id))).toBe(true)
    expect(plannedProducts.every((l) => publishedIds.has(l.productId))).toBe(true)

    // Attached notes are the demo owner's own shared notes.
    const attachedNotes = await testDb.select().from(schema.demoNotes)
    const allNotes = await testDb.select().from(schema.activityNotes)
    for (const link of attachedNotes) {
      const note = allNotes.find((n) => n.id === link.noteId)!
      expect([note.createdBy, note.isPrivate]).toEqual([planned.find((d) => d.id === link.demoId)!.userId, false])
    }

    // Sample coaching: one per reviewed demo, never scored by its own presenter,
    // with the Demo type's assessment snapshotted when one is assigned.
    const coaching = await testDb.select().from(schema.demoAssessments)
    // A No-Show or Cancelled demo has nothing to coach.
    expect(coaching.map((c) => c.demoId).sort()).toEqual(reviewed.filter((d) => d.disposition === 'completed').map((d) => d.id).sort())
    for (const c of coaching) {
      const d = planned.find((x) => x.id === c.demoId)!
      expect((c.analysis as { summary: string }).summary.length).toBeGreaterThan(40)
      expect([c.runBy, c.model, c.teamId]).toEqual([d.userId, 'demo-data', demoTeam.id])
      if (c.leaderScore !== null) expect(c.leaderScoredBy).not.toBe(d.userId)
      const rubrics = c.rubrics as { name: string; criteria: unknown[] }[]
      expect(rubrics.every((r) => r.criteria.length > 0)).toBe(true)
    }

    // v1.621.0: Across Your Demos has something to say for a presenter with enough coached demos.
    const { buildCoachingPatterns } = await import('../demos/coachingPatterns.js')
    const coachedOwners = [...new Set(coaching.map((c) => c.runBy!))].filter((id) => coaching.filter((c) => c.runBy === id).length >= 3)
    for (const userId of coachedOwners) {
      const patterns = await buildCoachingPatterns(userId, { userId, teamId: demoTeam.id })
      expect(patterns.themes.length + patterns.improving.length).toBeGreaterThan(0)
    }

    // v1.622.0: What Changed runs the skill check on the sample team, still within its limit.
    const { resolveWhatChanged } = await import('../config/whatChangedSettings.js')
    const { settings: whatChanged } = await resolveWhatChanged([demoTeam.id])
    expect(whatChanged.checks.skill_slipped).toBe(true)
    expect(whatChangedProblems(whatChanged)).toEqual([])

    await gen.removeDemoData()
    expect(await testDb.select().from(schema.demos)).toHaveLength(0)
    expect(await testDb.select().from(schema.demoAssessments)).toHaveLength(0)
    expect(await testDb.select().from(schema.demoNotes)).toHaveLength(0)
    expect(await testDb.select().from(schema.demoSteps)).toHaveLength(0)
    expect(await testDb.select().from(schema.demoDiscoveryQuestions)).toHaveLength(0)
    expect(await testDb.select().from(schema.demoObjections)).toHaveLength(0)
    expect(await testDb.select().from(schema.demoCompetitorCards)).toHaveLength(0)
    expect(await testDb.select().from(schema.demoRescueAnswers)).toHaveLength(0)
    expect((await testDb.select().from(schema.demoRoles)).map((r) => r.id)).toEqual([ownRole!.id])
    expect((await testDb.select().from(schema.demoPains)).map((p) => p.id)).toEqual([ownPain!.id])
    expect(await testDb.select().from(schema.demoOutcomes)).toHaveLength(0)
    // Removing Demo Data keeps the base library questions.
    expect((await testDb.select().from(schema.demoOpenQuestions)).map((q) => q.question).sort()).toEqual(DEMO_BASE_OPEN_QUESTIONS.map((q) => q.question).sort())
    expect(await testDb.select().from(schema.demoValueStatements)).toHaveLength(0)
    expect(await testDb.select().from(schema.demoStories)).toHaveLength(0)
    await testDb.delete(schema.demoRoles)
    await testDb.delete(schema.demoPains)
  })

  it('runs past demos, keeps two in progress, adds wrap-ups and can turn Demos on (v1.557.0)', async () => {
    const settings = await import('../demos/settings.js')
    const { demoLiveState } = await import('../../../shared/demoBoard.js')
    await settings.setDemosSettings({ enabled: false })
    const [admin] = await testDb.insert(schema.users).values({ oktaId: `okta-admin-runs-${Date.now()}`, email: `admin-runs-${Date.now()}@example.com`, displayName: 'Admin Runs', isAppAdmin: true }).returning()
    const result = await gen.generateDemoData({ contributorCount: 3, weeksBack: 3, includeAdmin: false, adminUserId: admin!.id, enableDemos: true })
    expect(result.demosTurnedOn).toBe(true)
    expect(await settings.isDemosEnabled()).toBe(true)

    const all = await testDb.select().from(schema.demos)
    const now = new Date()
    // Every held demo from a past activity was run to the end, one optional step skipped (or ended on its own);
    // a No-Show or Cancelled one was never presented.
    const finished = all.filter((d) => d.activityId && (d.disposition === null || d.disposition === 'completed'))
    expect(finished.length).toBeGreaterThan(0)
    expect(all.filter((d) => d.disposition === 'no_show' || d.disposition === 'cancelled').every((d) => !d.runStartedAt && !d.wrapupAt)).toBe(true)
    for (const d of finished) {
      expect(d.runStartedAt && d.runEndedAt && d.runEndedAt.getTime() > d.runStartedAt.getTime() && d.runEndedAt.getTime() <= now.getTime()).toBeTruthy()
      expect(d.runPausedAt).toBeNull()
      const state = d.runState as { stepSeconds: Record<string, number> }
      expect(Object.keys(state.stepSeconds).length).toBeGreaterThan(0)
    }
    // Two in progress: the admin's live, a teammate's paused.
    const inProgress = all.filter((d) => d.runStartedAt && !d.runEndedAt)
    expect(inProgress).toHaveLength(2)
    const live = inProgress.find((d) => !d.runPausedAt)!
    const paused = inProgress.find((d) => d.runPausedAt)!
    expect(inProgress.every((d) => d.status === 'in_progress')).toBe(true)
    expect(live.userId).toBe(admin!.id)
    expect(paused.userId).not.toBe(admin!.id)
    expect(demoLiveState({ runStartedAt: live.runStartedAt!.toISOString(), runEndedAt: null, runPausedAt: null, runPausedSeconds: live.runPausedSeconds }, now)?.state).toBe('live')
    expect(demoLiveState({ runStartedAt: paused.runStartedAt!.toISOString(), runEndedAt: null, runPausedAt: paused.runPausedAt!.toISOString(), runPausedSeconds: paused.runPausedSeconds }, now)?.state).toBe('paused')
    // Reviewed demos carry their wrap-up, and it is in the linked activity's notes.
    const wrapped = all.filter((d) => d.wrapupAt)
    expect(wrapped.length).toBeGreaterThan(0)
    expect(wrapped.every((d) => d.status === 'completed' && d.wrapupText?.startsWith('Demo wrap-up: '))).toBe(true)
    const acts = await testDb.select().from(schema.activities)
    for (const d of wrapped) {
      const notes = acts.find((a) => a.id === d.activityId)!.notes ?? ''
      expect(notes).toContain(d.wrapupText!)
      expect(d.wrapupText).toContain('Steps shown: ')
    }

    // Already on: nothing to turn on.
    await gen.removeDemoData()
    expect(await settings.isDemosEnabled()).toBe(true)
    const again = await gen.generateDemoData({ contributorCount: 1, weeksBack: 1, includeAdmin: false, adminUserId: admin!.id, enableDemos: true })
    expect(again.demosTurnedOn).toBe(false)
    await settings.setDemosSettings({ enabled: false })
  })

  it('covers every review outcome, an auto-ended run, orphans, Sales Stages and Plan a Demo details (v1.585.0)', async () => {
    const stages = await import('../crm/stageOutcomes.js')
    // An admin already set one stage: Generate leaves it, and Remove keeps it.
    await stages.saveStageOutcomeSettings({ salesforce: [{ stage: 'Closed Duplicate', outcome: 'lost' }], hubspot: [] })
    const [admin] = await testDb.insert(schema.users).values({ oktaId: `okta-admin-cover-${Date.now()}`, email: `admin-cover-${Date.now()}@example.com`, displayName: 'Admin Cover', isAppAdmin: true }).returning()
    await gen.generateDemoData({ contributorCount: 6, weeksBack: 8, includeAdmin: true, adminUserId: admin!.id })
    const all = await testDb.select().from(schema.demos)
    const reviewed = all.filter((d) => d.reviewedAt)

    // Every disposition, and between the held demos every Assessment and Sentiment category.
    expect(new Set(reviewed.map((d) => d.disposition))).toEqual(new Set(['completed', 'no_show', 'cancelled']))
    const held = reviewed.filter((d) => d.disposition === 'completed')
    const cat = (p: unknown) => (p as { category: string | null } | null)?.category ?? null
    expect(new Set(held.map((d) => cat(d.reviewAssessment)))).toEqual(new Set(['fit', 'partial', 'gap', 'not_fit']))
    expect(new Set(held.map((d) => cat(d.reviewSentiment)))).toEqual(new Set(['positive', 'neutral', 'negative', 'blocked']))
    expect(reviewed.filter((d) => d.disposition !== 'completed').every((d) => d.reviewAssessment === null && d.reviewSentiment === null && !d.runStartedAt)).toBe(true)
    // One assessment was written in on the review: a User Created item, still waiting for approval.
    const writtenIn = held.map((d) => d.reviewAssessment as { choiceId: string | null; label: string | null }).find((p) => p.label === 'Needs Integration')
    expect(writtenIn?.choiceId).toBeTruthy()
    const [choice] = await testDb.select().from(schema.demoReviewChoices).where(eq(schema.demoReviewChoices.id, writtenIn!.choiceId!))
    expect(choice!.approvedAt).toBeNull()

    // One teammate's demo was left paused and ended on its own, waiting for its review.
    const autoEnded = all.filter((d) => d.runAutoEnded)
    expect(autoEnded).toHaveLength(1)
    const ended = autoEnded[0]!
    expect([ended.runAutoEndReason, ended.status, ended.reviewedAt, ended.runPausedAt, ended.userId === admin!.id]).toEqual(['paused', 'in_progress', null, null, false])
    expect(ended.runEndedAt!.getTime()).toBeLessThanOrEqual(Date.now())
    expect(ended.runPresentedSeconds).toBeGreaterThan(0)

    // Two orphans: an activity deleted (the demo kept its record), and a record and its Account deleted in the CRM.
    const activityGone = all.filter((d) => d.activityDeletedAt)
    expect(activityGone).toHaveLength(1)
    expect([activityGone[0]!.activityId, !!activityGone[0]!.deletedActivityTitle, activityGone[0]!.crmWhatType]).toEqual([null, true, 'Opportunity'])
    const recordGone = all.filter((d) => d.crmWhatDeleted)
    expect(recordGone).toHaveLength(1)
    expect(recordGone[0]!.crmAccountDeleted).toBe(true)

    // Plan a Demo details on demos still to be presented.
    const upcoming = all.filter((d) => !d.runStartedAt && !d.reviewedAt)
    expect(upcoming.some((d) => Object.keys(d.discoveryAnswers).length > 0)).toBe(true)
    expect(upcoming.every((d) => Object.keys(d.discoveryAnswers).every((id) => !!d.discoveryQuestions[id]))).toBe(true)
    const added = upcoming.flatMap((d) => d.discoveryAdded)
    expect(added.length).toBeGreaterThan(0)
    const questions = await testDb.select().from(schema.demoDiscoveryQuestions)
    expect(added.every((id) => questions.find((q) => q.id === id)?.approvedAt === null)).toBe(true)
    expect(upcoming.some((d) => d.customOutcomes.length > 0)).toBe(true)
    const withPresenters = all.filter((d) => Array.isArray(d.presenters))
    expect(withPresenters.length).toBeGreaterThan(0)
    expect(withPresenters.every((d) => (d.presenters as { kind: string }[]).some((p) => p.kind === 'internal'))).toBe(true)
    // A template keeps a script, a Subtype and an Expected Next Step from Playbooks.
    const templates = await testDb.select().from(schema.demoTemplates)
    expect(templates.some((t) => t.script.length > 0 && !!t.subtypeName && t.customOutcomes.length > 0)).toBe(true)

    // Sales Stages: Cancelled set by Generate, the admin's own Duplicate setting left as it was.
    const team = (await testDb.select().from(schema.teams)).find((t) => t.slug === gen.DEMO_TEAM_SLUG)!
    const closedActivities = (await testDb.select().from(schema.activities).where(eq(schema.activities.teamId, team.id))).filter((a) => a.salesStage === 'Closed Cancelled')
    expect(closedActivities.length).toBeGreaterThan(0)
    stages.clearStageOutcomeCache()
    expect((await stages.getStageOutcomeSettings()).salesforce).toEqual([
      { stage: 'Closed Duplicate', outcome: 'lost' },
      { stage: 'Closed Cancelled', outcome: 'cancelled' },
    ])
    await gen.removeDemoData()
    stages.clearStageOutcomeCache()
    expect((await stages.getStageOutcomeSettings()).salesforce).toEqual([{ stage: 'Closed Duplicate', outcome: 'lost' }])
    await stages.saveStageOutcomeSettings({ salesforce: [], hubspot: [] })
  })

  it('keeps the sample demo content inside the limits the admin pages enforce', () => {
    const banned = /[\u2014\u2013]/
    for (const c of content.DEMO_PRODUCT_CONTENT) {
      expect(c.tagline.length).toBeLessThanOrEqual(PRODUCT_TAGLINE_MAX)
      expect(c.resonated.every((r) => r.length <= PRODUCT_RESONATED_ITEM_MAX)).toBe(true)
      expect(c.steps.filter((s) => s.role === 'opening')).toHaveLength(1)
      expect(c.steps.filter((s) => s.role === 'closing')).toHaveLength(1)
      for (const s of c.steps) {
        expect(s.title.length).toBeLessThanOrEqual(DEMO_STEP_TITLE_MAX)
        expect(s.minutes).toBeGreaterThan(0)
        expect(s.minutes).toBeLessThanOrEqual(DEMO_STEP_MAX_MINUTES)
        expect(s.keyPoints.every((k) => k.length <= DEMO_STEP_KEY_POINT_MAX)).toBe(true)
        expect(s.doSteps.every(([action]) => action !== '' && action.length <= DEMO_STEP_DO_ACTION_MAX)).toBe(true)
      }
      for (const q of c.questions) {
        expect(q.question.length).toBeLessThanOrEqual(DEMO_QUESTION_MAX)
        expect(discoveryOptionsProblem(q.options.map(([label, impactType, impactText]) => ({ label, impactType, impactText })))).toBeNull()
      }
      expect(c.competitors.every((k) => k.points.length > 0 && k.points.length <= COMPETITOR_POINTS_MAX)).toBe(true)
      expect(banned.test(JSON.stringify(c))).toBe(false)
    }
    const lower = (list: string[]) => list.map((s) => s.toLowerCase())
    expect(new Set(lower(content.DEMO_ROLE_FIXTURES.map((p) => p.label))).size).toBe(content.DEMO_ROLE_FIXTURES.length)
    // Every sample persona has a profile (v1.540.0), within the field limit.
    for (const p of [...content.DEMO_ROLE_FIXTURES, content.DEMO_USER_CREATED_ROLE]) {
      for (const text of [p.goals, p.context, p.frustrations]) expect(text.trim().length).toBeGreaterThan(0)
      for (const text of [p.goals, p.context, p.frustrations]) expect(text.length).toBeLessThanOrEqual(2000)
      expect(banned.test(JSON.stringify(p))).toBe(false)
    }
    expect(new Set(lower(content.DEMO_PAIN_FIXTURES.map((p) => p.label))).size).toBe(content.DEMO_PAIN_FIXTURES.length)
    const names = new Set(content.DEMO_PRODUCT_CONTENT.map((c) => c.product))
    for (const row of [...content.DEMO_PAIN_FIXTURES, ...content.DEMO_RESCUE_FIXTURES]) {
      if (row.products !== 'all') expect(row.products.every((n) => names.has(n))).toBe(true)
    }
    for (const a of content.DEMO_RESCUE_FIXTURES) {
      expect(a.keywords.length).toBeLessThanOrEqual(RESCUE_KEYWORDS_MAX)
      expect(cleanRescueKeywords(a.keywords)).toEqual(a.keywords)
    }
  })
})
