import type { Request, Response } from 'express'
import { eq, inArray } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { teamMembers, users } from '../../../../drizzle/schema.js'
import {
  canDeleteContent, canEditContent, isContentApprover, startsApproved,
  type ApprovalCaller, type ContentApproval,
} from '../../../shared/demoApproval.js'

// Playbooks content approval (src/shared/demoApproval.ts has the rules). The
// routes call these so every content page stores and answers the same way.

/** The columns every content table carries. */
export interface ApprovalColumns {
  createdBy: string | null
  approvedAt: Date | null
  approvedBy: string | null
}

export async function approvalCaller(userId: string): Promise<ApprovalCaller> {
  const [[user], memberships] = await Promise.all([
    db.select({ isAppAdmin: users.isAppAdmin }).from(users).where(eq(users.id, userId)).limit(1),
    db.select({ role: teamMembers.role }).from(teamMembers).where(eq(teamMembers.userId, userId)),
  ])
  const roles = new Set<string>(memberships.map((m) => m.role))
  return {
    id: userId,
    isAppAdmin: !!user?.isAppAdmin,
    isTeamAdmin: roles.has('team_admin') || roles.has('admin'),
    isLeader: roles.has('leader'),
  }
}

/** The approval columns for something this caller is adding. */
export function newContentColumns(caller: ApprovalCaller, now = new Date()): ApprovalColumns {
  const approved = startsApproved(caller)
  return { createdBy: caller.id, approvedAt: approved ? now : null, approvedBy: approved ? caller.id : null }
}

const facts = (row: ApprovalColumns) => ({ createdBy: row.createdBy, approved: row.approvedAt !== null })

/** The `approval` object for each row, in order: names looked up once for the whole list. */
export async function approvalsFor(rows: readonly ApprovalColumns[], caller: ApprovalCaller): Promise<ContentApproval[]> {
  const ids = [...new Set(rows.flatMap((r) => [r.createdBy, r.approvedBy]).filter((v): v is string => v !== null))]
  const people = ids.length === 0 ? [] : await db.select({ id: users.id, name: users.displayName }).from(users).where(inArray(users.id, ids))
  const nameOf = new Map(people.map((p) => [p.id, p.name]))
  return rows.map((r) => {
    const f = facts(r)
    return {
      approved: f.approved,
      createdByName: r.createdBy ? nameOf.get(r.createdBy) ?? null : null,
      mine: r.createdBy === caller.id,
      approvedByName: r.approvedBy ? nameOf.get(r.approvedBy) ?? null : null,
      approvedAt: r.approvedAt ? r.approvedAt.toISOString() : null,
      canEdit: canEditContent(caller, f),
      canDelete: canDeleteContent(caller, f),
      canApprove: isContentApprover(caller),
    }
  })
}

/** Rows with their `approval` object added. */
export async function withApproval<T extends ApprovalColumns>(rows: readonly T[], caller: ApprovalCaller): Promise<(T & { approval: ContentApproval })[]> {
  const approvals = await approvalsFor(rows, caller)
  return rows.map((r, i) => ({ ...r, approval: approvals[i]! }))
}

const forbidden = { data: null, error: 'errors.demos.content_not_yours', meta: {} }

/**
 * Whether the caller may edit or delete this row. Answers 403 itself and
 * returns null when not; otherwise returns the caller for the response.
 */
export async function allowContentWrite(req: Request, res: Response, row: ApprovalColumns, action: 'edit' | 'delete'): Promise<ApprovalCaller | null> {
  const caller = await approvalCaller(req.user!.id)
  const ok = action === 'edit' ? canEditContent(caller, facts(row)) : canDeleteContent(caller, facts(row))
  if (!ok) { res.status(403).json(forbidden); return null }
  return caller
}

/** Rows with `approval` for the caller of this request. */
export async function stamped<T extends ApprovalColumns>(req: Request, rows: readonly T[]): Promise<(T & { approval: ContentApproval })[]> {
  return withApproval(rows, await approvalCaller(req.user!.id))
}

export async function stampedOne<T extends ApprovalColumns>(req: Request, row: T): Promise<T & { approval: ContentApproval }> {
  return (await stamped(req, [row]))[0]!
}

/** The approval columns for something the caller of this request is adding. */
export async function newContentFor(req: Request): Promise<ApprovalColumns> {
  return newContentColumns(await approvalCaller(req.user!.id))
}

/** For routes that reshape their rows: the shaped objects with the `approval` of the row each came from. */
export async function stampShaped<S>(req: Request, rows: readonly ApprovalColumns[], shaped: readonly S[]): Promise<(S & { approval: ContentApproval })[]> {
  const approvals = await approvalsFor(rows, await approvalCaller(req.user!.id))
  return shaped.map((s, i) => ({ ...s, approval: approvals[i]! }))
}
