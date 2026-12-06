import { Router } from 'express'
import { z } from 'zod'
import { and, eq, ne, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoRoles } from '../../../../drizzle/schema.js'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { contentWriteGuard } from '../../middleware/playbookContent.js'
import { newContentFor, stampShaped } from '../../services/playbooks/approval.js'
import { logAudit } from '../../services/audit/log.js'
import { definedEntries } from '../../lib/records.js'
import { DEMO_LABEL_MAX, DEMO_PERSONA_TEXT_MAX, DEMO_ROLES_MAX, DEMO_ROLE_GROUP_MAX } from '../../../shared/demoContent.js'
import { shapeDemoRole } from '../../services/demos/personas.js'

// Playbooks → Demo Content → Demo Personas (docs/demos.md, phase 2; Demo Roles before
// v1.540.0, so the API and table still say "roles"). The people who can be on a demo
// call, each under an optional heading, with a profile: goals, context, frustrations.
// Picked when planning a demo. Not tied to a product. Needs the Playbooks page key and is refused while Demos is off.
// Not ordered by hand: `groupDemoRoles()` sorts headings and roles A to Z.
export const demoRolesRoutes = Router()

const gate = [requireDemosEnabled, requirePlaybooks]

const uuid = z.string().uuid()
const label = z.string().trim().min(1).max(DEMO_LABEL_MAX)
const groupLabel = z.string().trim().max(DEMO_ROLE_GROUP_MAX)
const profileText = z.string().trim().max(DEMO_PERSONA_TEXT_MAX)
const createSchema = z.object({
  label, groupLabel: groupLabel.default(''),
  goals: profileText.default(''), context: profileText.default(''), frustrations: profileText.default(''),
})
const patchSchema = z.object({ label, groupLabel, goals: profileText, context: profileText, frustrations: profileText }).partial()

const invalid = { data: null, error: 'errors.demos.role_invalid', meta: {} }
const duplicate = { data: null, error: 'errors.demos.role_duplicate', meta: {} }
const notFound = { data: null, error: 'errors.not_found', meta: {} }

const shape = shapeDemoRole

async function labelTaken(value: string, exceptId?: string): Promise<boolean> {
  const same = sql`lower(${demoRoles.label}) = ${value.toLowerCase()}`
  const rows = await db.select({ id: demoRoles.id }).from(demoRoles)
    .where(exceptId ? and(same, ne(demoRoles.id, exceptId)) : same).limit(1)
  return rows.length > 0
}

demoRolesRoutes.get('/demo-roles', ...gate, async (req, res) => {
  const rows = await db.select().from(demoRoles)
  res.json({ data: await stampShaped(req, rows, rows.map(shape)), error: null, meta: {} })
})

demoRolesRoutes.post('/demo-roles', ...gate, async (req, res) => {
  const parsed = createSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  if (await labelTaken(parsed.data.label)) { res.status(409).json(duplicate); return }
  const [stats] = await db.select({ count: sql<string>`count(*)` }).from(demoRoles)
  if (Number(stats?.count ?? 0) >= DEMO_ROLES_MAX) { res.status(400).json({ data: null, error: 'errors.demos.content_limit', meta: {} }); return }
  const [row] = await db.insert(demoRoles).values({ ...parsed.data, updatedBy: req.user!.id, ...await newContentFor(req) }).returning()
  await logAudit(req, { action: 'demo_role.create', targetType: 'demo_role', targetId: row!.id, meta: { label: row!.label, groupLabel: row!.groupLabel } })
  res.status(201).json({ data: (await stampShaped(req, [row!], [shape(row!)]))[0], error: null, meta: {} })
})

demoRolesRoutes.patch('/demo-roles/:id', ...gate, contentWriteGuard(demoRoles, 'edit'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const parsed = patchSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(invalid); return }
  if (parsed.data.label !== undefined && await labelTaken(parsed.data.label, id.data)) { res.status(409).json(duplicate); return }
  const { label: newLabel, groupLabel: newGroup, goals, context, frustrations } = parsed.data
  const changes = definedEntries({ label: newLabel, groupLabel: newGroup, goals, context, frustrations })
  const [row] = await db.update(demoRoles)
    .set({ ...changes, updatedBy: req.user!.id, updatedAt: new Date() })
    .where(eq(demoRoles.id, id.data))
    .returning()
  if (!row) { res.status(404).json(notFound); return }
  await logAudit(req, { action: 'demo_role.update', targetType: 'demo_role', targetId: row.id, meta: { label: row.label, fields: Object.keys(changes) } })
  res.json({ data: (await stampShaped(req, [row], [shape(row)]))[0], error: null, meta: {} })
})

demoRolesRoutes.delete('/demo-roles/:id', ...gate, contentWriteGuard(demoRoles, 'delete'), async (req, res) => {
  const id = uuid.safeParse(req.params['id'])
  if (!id.success) { res.status(404).json(notFound); return }
  const [deleted] = await db.delete(demoRoles).where(eq(demoRoles.id, id.data)).returning()
  if (!deleted) { res.status(404).json(notFound); return }
  await logAudit(req, { action: 'demo_role.delete', targetType: 'demo_role', targetId: deleted.id, meta: { label: deleted.label, groupLabel: deleted.groupLabel } })
  res.json({ data: { id: deleted.id }, error: null, meta: {} })
})
