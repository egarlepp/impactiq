// The AI summary on What Changed (v1.617.0) against pglite, with the AI
// provider mocked: one saved call per team and week, nothing about a person in
// the prompt, and no sentence or figure the findings don't hold.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import { addDays, startOfWeek, subWeeks } from 'date-fns'
import type { TestDb } from '../../db/testDb.js'
import type { ProviderCall, ProviderOutcome } from '../../services/ai/adapters.js'
import { parseSummaryAnswer, type WhatChangedSummaryView } from '../../../shared/whatChangedSummary.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})
const callProvider = vi.fn<(p: unknown, call: ProviderCall) => Promise<ProviderOutcome>>()
vi.mock('../../services/ai/adapters.js', () => ({ callProvider: (p: unknown, call: ProviderCall) => callProvider(p, call) }))

let schema: typeof import('../../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let currentUserId = ''

async function call<T>(as: string, method: string, path: string, body?: unknown) {
  currentUserId = as
  const res = await fetch(`${base}/d${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? null : JSON.stringify(body) })
  return { status: res.status, json: await res.json() as { data: T; error: string | null } }
}
const panel = async (as: string, teamId: string, more = '') =>
  (await call<{ anomalies: { code: string }[]; summary: WhatChangedSummaryView | null }>(as, 'GET', `/anomalies?teamId=${teamId}${more}`)).json.data
const write = (as: string, teamId: string) => call<WhatChangedSummaryView>(as, 'POST', '/anomalies/summary', { teamId, language: 'en' })
const answer = (sentences: { text: string; findings: number[] }[]): ProviderOutcome => ({ status: 'ok', text: JSON.stringify({ sentences }), inputTokens: 10, outputTokens: 10 })

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  const providers = await import('../../services/ai/providers.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  await testDb.insert(schema.aiProviders).values({ kind: 'anthropic', name: 'Claude', model: 'test-model', isActive: true, isDefault: true, inputPricePerMTok: '1', outputPricePerMTok: '1' })
  await providers.saveAiSettings({ enabled: true, monthlyBudgetUsd: null, budgetAlertSentFor: null, disabledFeatures: [] })
  providers.clearAiCache()
  const { opportunityDataDashRoutes } = await import('./opportunityData.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/d', opportunityDataDashRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
beforeEach(() => { callProvider.mockReset(); callProvider.mockResolvedValue(answer([{ text: 'Hooli took far more hours than usual.', findings: [1] }])) })

const week = startOfWeek(subWeeks(new Date(), 1), { weekStartsOn: 1 })

// Two accounts that spiked, and a person far over capacity.
async function seed(aiOn = true) {
  const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}`, aiNotesEnabled: aiOn }).returning()
  const [type] = await testDb.insert(schema.teamActivityTypes).values({ teamId: team!.id, name: 'Demo', sortOrder: 0 }).returning()
  const user = async (name: string, role: 'contributor' | 'leader') => {
    const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: name }).returning()
    await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: u!.id, role })
    return u!
  }
  const ann = await user('Ann Person', 'contributor')
  const lee = await user('Lee', 'leader')
  const kim = await user('Kim', 'leader')
  const log = async (weeksBack: number, what: string, hours: number) => {
    const at = addDays(subWeeks(week, weeksBack), 2)
    await testDb.insert(schema.activities).values({ userId: ann.id, teamId: team!.id, activityTypeId: type!.id, title: 'A', status: 'submitted', startDatetime: at, endDatetime: at, effortHours: String(hours), crmWhatId: `001-${what}`, crmWhatType: 'Account', crmWhatName: what })
  }
  for (let w = 1; w <= 8; w += 1) for (const what of ['Hooli', 'Initech']) await log(w, what, 2)
  await log(0, 'Hooli', 40); await log(0, 'Initech', 38)
  return { team: team!, ann, lee, kim, log }
}

describe('What Changed AI summary', () => {
  it('writes once for the team, leaves people out, and every leader reads the same one', async () => {
    const { team, ann, lee, kim } = await seed()
    const before = await panel(lee.id, team.id)
    expect(before.anomalies.some((a) => a.code === 'contributor_over_capacity')).toBe(true)
    expect(before.summary).toMatchObject({ canWrite: true, summary: null })
    expect(callProvider).not.toHaveBeenCalled()

    callProvider.mockResolvedValue(answer([{ text: 'Hooli and Initech both took far more hours than usual.', findings: [1, 2] }]))
    const res = await write(lee.id, team.id)
    expect(res.status).toBe(200)
    expect(res.json.data.summary?.sentences[0]?.findings.sort()).toEqual(['account_burn_spike:001-Hooli', 'account_burn_spike:001-Initech'])
    expect(res.json.data).toMatchObject({ canWrite: false, peopleLeftOut: 1 })
    expect(callProvider.mock.calls[0]![1].user).not.toContain('Ann Person')

    expect((await write(kim.id, team.id)).status).toBe(200)
    expect((await panel(kim.id, team.id)).summary?.summary?.sentences).toHaveLength(1)
    expect(callProvider).toHaveBeenCalledTimes(1)
    expect((await write(ann.id, team.id)).status).toBe(403)
  })

  it('offers an update only when the findings moved on', async () => {
    const { team, lee, log } = await seed()
    await write(lee.id, team.id)
    await log(0, 'Hooli', 5)
    expect((await panel(lee.id, team.id)).summary).toMatchObject({ canWrite: true, summary: { outdated: true } })
    await write(lee.id, team.id)
    expect((await panel(lee.id, team.id)).summary).toMatchObject({ canWrite: false, summary: { outdated: false } })
    expect(callProvider).toHaveBeenCalledTimes(2)
  })

  it('is left out with a Products filter and where the team has AI off', async () => {
    const { team, lee } = await seed()
    expect((await panel(lee.id, team.id, `&productIds=${crypto.randomUUID()}`)).summary).toBeNull()
    const off = await seed(false)
    expect((await panel(off.lee.id, off.team.id)).summary).toBeNull()
    expect((await write(off.lee.id, off.team.id)).status).toBe(503)
    expect(callProvider).not.toHaveBeenCalled()
  })

  it('refuses an answer it cannot check, and saves nothing', async () => {
    const { team, lee } = await seed()
    callProvider.mockResolvedValue(answer([{ text: 'Hooli took 999h.', findings: [1] }]))
    expect((await write(lee.id, team.id)).json.error).toBe('errors.dashboards.summary_failed')
    expect((await panel(lee.id, team.id)).summary?.summary).toBeNull()
  })
})

describe('parseSummaryAnswer', () => {
  const findings = [{ key: 'a', message: 'Hooli took 20h this week, 3.5× its usual 5.7h.' }, { key: 'b', message: '12 of 40 activities (30%) have no link.' }]
  const parse = (sentences: unknown) => parseSummaryAnswer(JSON.stringify({ sentences }), findings)
  it('keeps only sentences that name a finding and use its figures', () => {
    expect(parse([
      { text: 'Hooli took 20h, 3,5 times its usual.', findings: [1, 1] },
      { text: 'Nothing named.', findings: [] },
      { text: 'Unknown one.', findings: [7] },
      { text: 'Hooli had 30%.', findings: [1] },
      { text: '30% have no link.', findings: [2] },
    ])).toEqual([{ text: 'Hooli took 20h, 3,5 times its usual.', findings: ['a'] }, { text: '30% have no link.', findings: ['b'] }])
  })
  it('answers null for junk', () => {
    expect(parseSummaryAnswer('no', findings)).toBeNull()
    expect(parse('x')).toBeNull()
    expect(parse([{ text: 'x', findings: ['1'] }])).toBeNull()
  })
})
