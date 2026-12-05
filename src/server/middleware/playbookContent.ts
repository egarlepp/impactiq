import type { RequestHandler } from 'express'
import { eq } from 'drizzle-orm'
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core'
import { z } from 'zod'
import { db } from '../db/index.js'
import { allowContentWrite } from '../services/playbooks/approval.js'

// Playbooks content (src/shared/demoApproval.ts): an unapproved item is edited
// only by its creator or an approver, and deleted only by its creator, an App
// Admin or a Team Admin. Put on every PATCH and DELETE /:id of a content
// table, after the page gate. A bad or unknown id is left to the route's own 404.

export type ApprovalTable = PgTable & {
  id: AnyPgColumn
  createdBy: AnyPgColumn
  approvedAt: AnyPgColumn
  approvedBy: AnyPgColumn
}

const uuid = z.string().uuid()

export function contentWriteGuard(table: ApprovalTable, action: 'edit' | 'delete'): RequestHandler {
  return async (req, res, next) => {
    const id = uuid.safeParse(req.params['id'])
    if (!id.success) { next(); return }
    const [row] = await db.select({ createdBy: table.createdBy, approvedAt: table.approvedAt, approvedBy: table.approvedBy })
      .from(table).where(eq(table.id, id.data)).limit(1)
    if (!row) { next(); return }
    const facts = {
      createdBy: typeof row.createdBy === 'string' ? row.createdBy : null,
      approvedAt: row.approvedAt instanceof Date ? row.approvedAt : null,
      approvedBy: typeof row.approvedBy === 'string' ? row.approvedBy : null,
    }
    if (await allowContentWrite(req, res, facts, action)) next()
  }
}
