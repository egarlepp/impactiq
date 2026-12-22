import { Router, type Request } from 'express'
import { z } from 'zod'
import { cleanCustomOutcomes, DEMO_CUSTOM_OUTCOMES_PER_DEMO_MAX } from '../../shared/demoContent.js'
import { cleanDiscoveryAdded, DEMO_DISCOVERY_ADDED_MAX } from '../../shared/demoPlanPage.js'
import { cleanDemoScript, DEMO_SCRIPT_MAX, DEMO_SCRIPT_SKIPS_MAX } from '../../shared/demoScript.js'
import { customOutcomesFor } from '../services/demos/customOutcomes.js'
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { db } from '../db/index.js'
import { demoPains, demos, demoTemplateProducts, demoTemplates, products, teams } from '../../../drizzle/schema.js'
import { getAccessibleTeamIds } from '../middleware/rbac.js'
import type { DemosAccess } from '../services/demos/access.js'
import { hasPlaybooksAccess } from '../services/playbooks/access.js'
import { definedEntries } from '../lib/records.js'
import { MAX_DEMO_PRODUCTS, MAX_MEETING_MINUTES, MIN_MEETING_MINUTES } from '../../shared/demoPlan.js'
import { DEMO_LABEL_MAX } from '../../shared/demoContent.js'
import {
  cleanDemoRoles, cleanExpectedOutcomes, DEMO_NOTES_MAX, DEMO_SUBTYPE_NAME_MAX, DEMO_OUTCOME_OTHER_MAX, DEMO_ROLES_PER_DEMO_MAX, EXPECTED_OUTCOME_KEYS,
  type DemoProductRef,
} from '../../shared/demoRecord.js'
import {
  DEMO_TEMPLATE_DESCRIPTION_MAX, DEMO_TEMPLATE_NAME_MAX, DEMO_TEMPLATE_SCOPES, DEMO_TEMPLATES_PER_SCOPE_MAX, sortDemoTemplates,
  type DemoTemplate, type DemoTemplateScope,
} from '../../shared/demoTemplate.js'

// Demo Templates (docs/demos.md), mounted at /api/demos/templates behind the
// Demos switch and the "demos" page key (routes/demos.ts).
// - personal: only its owner sees and changes it.
// - team: everyone who can see the team reads it; the team's leaders, team
//   admins and App Admins change it.
// - system: everyone reads it; App Admins and people with the Playbooks page key change it.
export const demoTemplatesRouter = Router()

type DemosRequest = Request & { demosAccess?: DemosAccess }
// System templates are managed by App Admins and, since v1.504.0, by anyone
// with the Playbooks page key (the people who keep the shared demo content).
type TemplateAccess = DemosAccess & { managesSystem: boolean }
demoTemplatesRouter.use(async (req, _res, next) => {
  const access = (req as DemosRequest).demosAccess!
  const managesSystem = !req.accessLinkId && (access.isAppAdmin || await hasPlaybooksAccess(req.user!.id))
  ;(req as unknown as { templateAccess: TemplateAccess }).templateAccess = { ...access, managesSystem }
  next()
})
const accessOf = (req: Request): TemplateAccess => (req as unknown as { templateAccess: TemplateAccess }).templateAccess

const uuid = z.string().uuid()
const content = {
  name: z.string().trim().min(1).max(DEMO_TEMPLATE_NAME_MAX),
  description: z.string().trim().max(DEMO_TEMPLATE_DESCRIPTION_MAX),
  productIds: z.array(uuid).max(MAX_DEMO_PRODUCTS),
  meetingMinutes: z.number().int().min(MIN_MEETING_MINUTES).max(MAX_MEETING_MINUTES).nullable(),
  painId: uuid.nullable(),
  roles: z.array(z.string().max(DEMO_LABEL_MAX)).max(DEMO_ROLES_PER_DEMO_MAX),
  expectedOutcomes: z.array(z.enum(EXPECTED_OUTCOME_KEYS)).max(EXPECTED_OUTCOME_KEYS.length),
  expectedOutcomeOther: z.string().trim().max(DEMO_OUTCOME_OTHER_MAX),
  customOutcomeIds: z.array(uuid).max(DEMO_CUSTOM_OUTCOMES_PER_DEMO_MAX),
  discoveryAdded: z.array(uuid).max(DEMO_DISCOVERY_ADDED_MAX),
  script: z.array(z.object({ useCaseId: uuid, skipStepIds: z.array(uuid).max(DEMO_SCRIPT_SKIPS_MAX).default([]) })).max(DEMO_SCRIPT_MAX),
  notes: z.string().max(DEMO_NOTES_MAX),
  subtypeName: z.string().trim().max(DEMO_SUBTYPE_NAME_MAX).nullable(),
}
const createSchema = z.object({
  scope: z.enum(DEMO_TEMPLATE_SCOPES),
  teamId: uuid.nullable().default(null),
  name: content.name,
  description: content.description.default(''),
  productIds: content.productIds.default([]),
  meetingMinutes: content.meetingMinutes.default(null),
  painId: content.painId.default(null),
  roles: content.roles.default([]),
  expectedOutcomes: content.expectedOutcomes.default([]),
  expectedOutcomeOther: content.expectedOutcomeOther.default(''),
  customOutcomeIds: content.customOutcomeIds.default([]),
  discoveryAdded: content.discoveryAdded.default([]),
  script: content.script.default([]),
  notes: content.notes.default(''),
  subtypeName: content.subtypeName.default(null),
})
const patchSchema = z.object(content).partial()

const invalid = { data: null, error: 'errors.demos.template_invalid', meta: {} }
const notFound = { data: null, error: 'errors.not_found', meta: {} }
const forbidden = { data: null, error: 'errors.forbidden', meta: {} }
const tooMany = { data: null, error: 'errors.demos.template_limit', meta: { max: DEMO_TEMPLATES_PER_SCOPE_MAX } }
const productMissing = { data: null, error: 'errors.demos.product_not_available', meta: {} }
const painMissing = { data: null, error: 'errors.demos.pain_not_found', meta: {} }

type TemplateRow = typeof demoTemplates.$inferSelect

const leadsTeam = (access: DemosAccess, teamId: string): boolean => access.leads === 'all' || access.leads.includes(teamId)

/** Whether the caller may change or delete a template (or create one in that scope). */
function canManage(access: TemplateAccess, callerId: string, t: { scope: DemoTemplateScope; ownerId: string | null; teamId: string | null }): boolean {
  if (t.scope === 'personal') return t.ownerId === callerId
  if (t.scope === 'system') return access.managesSystem
  return access.isAppAdmin || (t.teamId !== null && leadsTeam(access, t.teamId))
}

function queryString(req: Request, key: string): string | undefined {
  const v = req.query[key]
  return typeof v === 'string' ? v : undefined
}

async function toTemplates(rows: TemplateRow[], access: TemplateAccess, callerId: string): Promise<DemoTemplate[]> {
  if (rows.length === 0) return []
  const ids = rows.map((r) => r.id)
  const teamIds = [...new Set(rows.flatMap((r) => (r.teamId ? [r.teamId] : [])))]
  const [refs, teamRows] = await Promise.all([
    db.select({
      templateId: demoTemplateProducts.templateId, id: products.id, name: products.name, icon: products.icon, iconColor: products.iconColor,
    }).from(demoTemplateProducts)
      .innerJoin(products, eq(products.id, demoTemplateProducts.productId))
      .where(inArray(demoTemplateProducts.templateId, ids))
      .orderBy(asc(demoTemplateProducts.position)),
    teamIds.length === 0 ? [] : db.select({ id: teams.id, name: teams.name }).from(teams).where(inArray(teams.id, teamIds)),
  ])
  const byTemplate = new Map<string, DemoProductRef[]>()
  for (const { templateId, ...ref } of refs) byTemplate.set(templateId, [...(byTemplate.get(templateId) ?? []), ref])
  const teamName = new Map(teamRows.map((t) => [t.id, t.name]))
  return sortDemoTemplates(rows.map((r): DemoTemplate => ({
    id: r.id,
    scope: r.scope,
    teamId: r.teamId,
    teamName: r.teamId ? teamName.get(r.teamId) ?? null : null,
    name: r.name,
    description: r.description,
    products: byTemplate.get(r.id) ?? [],
    meetingMinutes: r.meetingMinutes,
    painId: r.painId,
    roles: r.roles,
    expectedOutcomes: cleanExpectedOutcomes(r.expectedOutcomes),
    expectedOutcomeOther: r.expectedOutcomeOther,
    customOutcomes: cleanCustomOutcomes(r.customOutcomes),
    discoveryAdded: cleanDiscoveryAdded(r.discoveryAdded),
    script: cleanDemoScript(r.script),
    notes: r.notes,
    subtypeName: r.subtypeName,
    canManage: canManage(access, callerId, r),
    updatedAt: r.updatedAt.toISOString(),
  })))
}

/** True when every id is an existing product. A template may name products of any team; applying it keeps the ones the team can plan with. */
async function productsExist(ids: readonly string[]): Promise<boolean> {
  if (ids.length === 0) return true
  const rows = await db.select({ id: products.id }).from(products).where(inArray(products.id, [...ids]))
  return rows.length === ids.length
}

async function painExists(painId: string | null): Promise<boolean> {
  if (!painId) return true
  const [row] = await db.select({ id: demoPains.id }).from(demoPains).where(eq(demoPains.id, painId)).limit(1)
  return !!row
}

/** The template with that id when that person may read it (their own, their teams', or a system one); otherwise null. */
export async function readableDemoTemplate(id: string, userId: string): Promise<TemplateRow | null> {
  const [row] = await db.select().from(demoTemplates).where(eq(demoTemplates.id, id)).limit(1)
  if (!row) return null
  if (row.scope === 'personal') return row.ownerId === userId ? row : null
  if (row.scope === 'team') return row.teamId && (await getAccessibleTeamIds(userId)).includes(row.teamId) ? row : null
  return row
}

/** The template when the caller may read it; otherwise null (answered as not found). */
async function readable(req: Request): Promise<TemplateRow | null> {
  const id = uuid.safeParse(req.params['id'])
  return id.success ? readableDemoTemplate(id.data, req.user!.id) : null
}

// GET /api/demos/templates?teamId= — the caller's own templates, the system
// ones, and the team templates of that team (or, with no teamId, of every team
// the caller can see). meta.scopes: the scopes the caller may save into for
// that team.
demoTemplatesRouter.get('/', async (req, res) => {
  const access = accessOf(req)
  const accessible = await getAccessibleTeamIds(req.user!.id)
  const raw = queryString(req, 'teamId')
  let teamIds = accessible
  if (raw !== undefined) {
    const teamId = uuid.safeParse(raw)
    if (!teamId.success) { res.status(400).json(invalid); return }
    if (!accessible.includes(teamId.data)) { res.status(403).json(forbidden); return }
    teamIds = [teamId.data]
  }
  const rows = await db.select().from(demoTemplates).where(or(
    and(eq(demoTemplates.scope, 'personal'), eq(demoTemplates.ownerId, req.user!.id)),
    eq(demoTemplates.scope, 'system'),
    teamIds.length === 0 ? sql`false` : and(eq(demoTemplates.scope, 'team'), inArray(demoTemplates.teamId, teamIds)),
  ))
  const scopes: DemoTemplateScope[] = ['personal']
  if (access.isAppAdmin || teamIds.some((id) => leadsTeam(access, id))) scopes.push('team')
  if (access.managesSystem) scopes.push('system')
  res.json({ data: await toTemplates(rows, access, req.user!.id), error: null, meta: { scopes } })
})

// POST /api/demos/templates — keep the form's choices as a template.
demoTemplatesRouter.post('/', async (req, res) => {
  const parsed = createSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const body = parsed.data
  const access = accessOf(req)
  const teamId = body.scope === 'team' ? body.teamId : null
  if (body.scope === 'team') {
    if (!teamId) { res.status(400).json(invalid); return }
    if (!(await getAccessibleTeamIds(req.user!.id)).includes(teamId)) { res.status(403).json(forbidden); return }
  }
  const ownerId = body.scope === 'personal' ? req.user!.id : null
  if (!canManage(access, req.user!.id, { scope: body.scope, ownerId, teamId })) { res.status(403).json(forbidden); return }
  const ids = [...new Set(body.productIds)]
  if (!(await productsExist(ids))) { res.status(400).json(productMissing); return }
  if (!(await painExists(body.painId))) { res.status(400).json(painMissing); return }
  const [count] = await db.select({ n: sql<number>`count(*)` }).from(demoTemplates).where(and(
    eq(demoTemplates.scope, body.scope),
    ownerId ? eq(demoTemplates.ownerId, ownerId) : isNull(demoTemplates.ownerId),
    teamId ? eq(demoTemplates.teamId, teamId) : isNull(demoTemplates.teamId),
  ))
  if (Number(count?.n ?? 0) >= DEMO_TEMPLATES_PER_SCOPE_MAX) { res.status(409).json(tooMany); return }
  const outcomes = cleanExpectedOutcomes(body.expectedOutcomes)
  const customOutcomes = await customOutcomesFor(body.customOutcomeIds, [])
  const row = await db.transaction(async (tx) => {
    const [created] = await tx.insert(demoTemplates).values({
      scope: body.scope,
      ownerId,
      teamId,
      name: body.name,
      description: body.description,
      meetingMinutes: body.meetingMinutes,
      painId: body.painId,
      roles: cleanDemoRoles(body.roles),
      expectedOutcomes: outcomes,
      expectedOutcomeOther: outcomes.includes('other') ? body.expectedOutcomeOther : '',
      customOutcomes,
      discoveryAdded: cleanDiscoveryAdded(body.discoveryAdded),
      script: cleanDemoScript(body.script),
      notes: body.notes,
      subtypeName: body.subtypeName || null,
      createdBy: req.user!.id,
    }).returning()
    if (ids.length > 0) await tx.insert(demoTemplateProducts).values(ids.map((productId, position) => ({ templateId: created!.id, productId, position })))
    return created!
  })
  const [template] = await toTemplates([row], access, req.user!.id)
  res.status(201).json({ data: template, error: null, meta: {} })
})

// PATCH /api/demos/templates/:id — rename a template or replace its choices.
demoTemplatesRouter.patch('/:id', async (req, res) => {
  const row = await readable(req)
  if (!row) { res.status(404).json(notFound); return }
  const access = accessOf(req)
  if (!canManage(access, req.user!.id, row)) { res.status(403).json(forbidden); return }
  const parsed = patchSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  const body = parsed.data
  const ids = body.productIds === undefined ? null : [...new Set(body.productIds)]
  if (ids && !(await productsExist(ids))) { res.status(400).json(productMissing); return }
  if (body.painId !== undefined && !(await painExists(body.painId))) { res.status(400).json(painMissing); return }
  const outcomes = body.expectedOutcomes === undefined ? undefined : cleanExpectedOutcomes(body.expectedOutcomes)
  const keepsOther = (outcomes ?? cleanExpectedOutcomes(row.expectedOutcomes)).includes('other')
  const changes = definedEntries({
    name: body.name,
    description: body.description,
    meetingMinutes: body.meetingMinutes,
    painId: body.painId,
    roles: body.roles === undefined ? undefined : cleanDemoRoles(body.roles),
    expectedOutcomes: outcomes,
    expectedOutcomeOther: keepsOther ? body.expectedOutcomeOther : '',
    customOutcomes: body.customOutcomeIds === undefined ? undefined : await customOutcomesFor(body.customOutcomeIds, cleanCustomOutcomes(row.customOutcomes)),
    discoveryAdded: body.discoveryAdded === undefined ? undefined : cleanDiscoveryAdded(body.discoveryAdded),
    script: body.script === undefined ? undefined : cleanDemoScript(body.script),
    notes: body.notes,
    subtypeName: body.subtypeName === undefined ? undefined : body.subtypeName || null,
  })
  const updated = await db.transaction(async (tx) => {
    const [next] = await tx.update(demoTemplates).set({ ...changes, updatedAt: new Date() }).where(eq(demoTemplates.id, row.id)).returning()
    if (ids) {
      await tx.delete(demoTemplateProducts).where(eq(demoTemplateProducts.templateId, row.id))
      if (ids.length > 0) await tx.insert(demoTemplateProducts).values(ids.map((productId, position) => ({ templateId: row.id, productId, position })))
    }
    // Demos planned from it carry its name (their cards show it), so a rename reaches them.
    if (body.name !== undefined && body.name !== row.name) await tx.update(demos).set({ templateName: body.name }).where(eq(demos.templateId, row.id))
    return next!
  })
  const [template] = await toTemplates([updated], access, req.user!.id)
  res.json({ data: template, error: null, meta: {} })
})

// DELETE /api/demos/templates/:id — demos already planned from it are untouched.
demoTemplatesRouter.delete('/:id', async (req, res) => {
  const row = await readable(req)
  if (!row) { res.status(404).json(notFound); return }
  if (!canManage(accessOf(req), req.user!.id, row)) { res.status(403).json(forbidden); return }
  await db.delete(demoTemplates).where(eq(demoTemplates.id, row.id))
  res.json({ data: { id: row.id }, error: null, meta: {} })
})
