import { and, eq, isNull } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoProducts, demos, products, teams, users } from '../../../../drizzle/schema.js'
import { getCriteriaIqConfig } from '../criteriaiq/config.js'
import { createCriteriaIqRequest, criteriaIqRequestOptions, criteriaIqRequestUrl } from '../criteriaiq/evaluationRequests.js'
import { DEMO_TEAM_SLUG } from '../demo/ids.js'
import { demoCanWrapUp } from '../../../shared/demoWrapup.js'
import {
  HIDDEN_PROJECT_REQUEST, projectRequestExternalRef, solutionIdOfRef,
  type ProjectRequestBlockedReason, type ProjectRequestInput, type ProjectRequestOptions, type ProjectRequestRef, type ProjectRequestView,
} from '../../../shared/demoProjectRequest.js'

// A CriteriaIQ project request from a demo (docs/demos.md, phase 5, v1.514.0).
// Owner only, once per demo, and only once the demo is far enough along to
// know what came of it (its run ended or it has an outcome). CriteriaIQ files
// the request under the owner's email and tells its own account team. No AI
// call; the only calls are to CriteriaIQ, on the owner's action.

type DemoRow = typeof demos.$inferSelect

export type ProjectRequestFailure = { ok: false; status: number; error: string }

/** Sample demos never reach a real CriteriaIQ. */
async function isSampleTeam(teamId: string): Promise<boolean> {
  const [team] = await db.select({ slug: teams.slug }).from(teams).where(eq(teams.id, teamId)).limit(1)
  return team?.slug === DEMO_TEAM_SLUG
}

function refOf(row: DemoRow, baseUrl: string | null): ProjectRequestRef | null {
  if (row.criteriaiqRequestId === null || !row.criteriaiqRequestedAt) return null
  return {
    id: row.criteriaiqRequestId,
    url: baseUrl ? criteriaIqRequestUrl(baseUrl, row.criteriaiqRequestId) : null,
    requestedAt: row.criteriaiqRequestedAt.toISOString(),
  }
}

async function blockedReason(callerId: string, row: DemoRow, configured: boolean): Promise<ProjectRequestBlockedReason | 'demo_data' | 'exists' | null> {
  if (row.userId !== callerId) return 'not_owner'
  if (!configured) return 'not_configured'
  if (row.criteriaiqRequestId !== null) return 'exists'
  if (await isSampleTeam(row.teamId)) return 'demo_data'
  if (!demoCanWrapUp({ runEndedAt: row.runEndedAt, outcome: row.outcome })) return 'too_early'
  return null
}

/** What anyone who can open the demo gets: the request made, and for the owner whether one can be made. */
export async function buildProjectRequestView(callerId: string, row: DemoRow): Promise<ProjectRequestView> {
  const cfg = await getCriteriaIqConfig()
  const request = refOf(row, cfg?.baseUrl ?? null)
  if (request) return { visible: true, canRequest: false, blockedReason: null, request }
  const reason = await blockedReason(callerId, row, !!cfg?.requestKey)
  // Nothing to show to a reader, on an install without CriteriaIQ, or on a sample demo.
  if (reason === 'not_owner' || reason === 'not_configured' || reason === 'demo_data' || reason === 'exists') return HIDDEN_PROJECT_REQUEST
  return { visible: true, canRequest: reason === null, blockedReason: reason, request: null }
}

function refused(reason: Awaited<ReturnType<typeof blockedReason>>): ProjectRequestFailure | null {
  switch (reason) {
    case null: return null
    case 'not_owner': return { ok: false, status: 403, error: 'errors.forbidden' }
    case 'not_configured': return { ok: false, status: 409, error: 'errors.criteriaiq.request_key_missing' }
    case 'exists': return { ok: false, status: 409, error: 'errors.demos.project_request_exists' }
    case 'demo_data': return { ok: false, status: 409, error: 'errors.demos.project_request_demo_data' }
    case 'too_early': return { ok: false, status: 409, error: 'errors.demos.project_request_too_early' }
  }
}

/** The CriteriaIQ solutions the demo's products were imported from. */
async function demoSolutionIds(demoId: string): Promise<Set<number>> {
  const rows = await db.select({ ref: products.criteriaiqRef }).from(demoProducts)
    .innerJoin(products, eq(products.id, demoProducts.productId)).where(eq(demoProducts.demoId, demoId))
  const ids = new Set<number>()
  for (const r of rows) {
    const id = solutionIdOfRef(r.ref)
    if (id !== null) ids.add(id)
  }
  return ids
}

/** CriteriaIQ's solutions and the accounts matching what the owner typed. Throws CriteriaIqError. */
export async function projectRequestOptions(callerId: string, row: DemoRow, account: string | null): Promise<{ ok: true; data: ProjectRequestOptions } | ProjectRequestFailure> {
  const no = refused(await blockedReason(callerId, row, !!(await getCriteriaIqConfig())?.requestKey))
  if (no) return no
  const [options, onDemo] = await Promise.all([criteriaIqRequestOptions(account), demoSolutionIds(row.id)])
  return {
    ok: true,
    data: { accounts: options.accounts, solutions: options.solutions.map((s) => ({ ...s, onDemo: onDemo.has(s.id) })) },
  }
}

/** Files the request with CriteriaIQ and keeps its id on the demo. Throws CriteriaIqError. */
export async function sendProjectRequest(callerId: string, row: DemoRow, input: ProjectRequestInput): Promise<{ ok: true; data: ProjectRequestRef } | ProjectRequestFailure> {
  const cfg = await getCriteriaIqConfig()
  const no = refused(await blockedReason(callerId, row, !!cfg?.requestKey))
  if (no) return no
  const [owner] = await db.select({ email: users.email }).from(users).where(eq(users.id, row.userId)).limit(1)
  if (!owner?.email) return { ok: false, status: 409, error: 'errors.criteriaiq.request_requester_not_found' }

  const made = await createCriteriaIqRequest({
    requesterEmail: owner.email,
    customerId: input.accountId,
    solutionIds: [...new Set(input.solutionIds)],
    startDate: input.startDate,
    endDate: input.endDate,
    topReasons: input.topReasons.trim(),
    compellingEvent: input.compellingEvent.trim(),
    // The same reference on a second try, so CriteriaIQ answers with the first request instead of making another.
    externalRef: projectRequestExternalRef(row.id),
  })
  // updated_at is left alone: the demo's own content did not change.
  const [saved] = await db.update(demos).set({ criteriaiqRequestId: made.id, criteriaiqRequestedAt: new Date() })
    .where(and(eq(demos.id, row.id), isNull(demos.criteriaiqRequestId))).returning()
  const current = saved ?? (await db.select().from(demos).where(eq(demos.id, row.id)).limit(1))[0]
  const ref = current ? refOf(current, cfg?.baseUrl ?? null) : null
  if (!ref) return { ok: false, status: 404, error: 'errors.not_found' }
  return { ok: true, data: ref }
}
