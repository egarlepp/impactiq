import { and, eq, isNotNull, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { activities, demos } from '../../../../drizzle/schema.js'
import { notDemoCrmId } from '../demo/ids.js'

// v1.545.0: the CRM record a demo keeps as its own snapshot (demos.crm_what_*:
// a demo with no activity, or one whose activity was deleted) goes through the
// same nightly deleted-record check as activity links, so the Orphaned Demos
// dashboard can list demos whose Opportunity, Account, Deal or Company is gone.
// The jobs add these ids to their own batches and write the flag here as well:
// a flag is only ever written from a check that succeeded.

export interface DemoWhatLink { type: string; id: string }

// Distinct snapshot links, skipping Demo Data's invented ids.
export async function demoSnapshotWhatLinks(): Promise<DemoWhatLink[]> {
  const rows = await db
    .selectDistinct({ type: demos.crmWhatType, id: demos.crmWhatId })
    .from(demos)
    .where(and(isNotNull(demos.crmWhatId), isNotNull(demos.crmWhatType), notDemoCrmId(demos.crmWhatId)))
  const out: DemoWhatLink[] = []
  for (const r of rows) if (r.type && r.id) out.push({ type: r.type, id: r.id })
  return out
}

// Writes the deleted flag for snapshot links whose state the check knows.
// `type` limits the write to one link type (HubSpot ids are only unique per object).
export async function writeDemoWhatFlags(rows: ReadonlyArray<{ id: string; deleted: boolean }>, type?: string): Promise<void> {
  if (rows.length === 0) return
  const values = sql.join(rows.map((r) => sql`(${r.id}::text, ${r.deleted}::boolean)`), sql`, `)
  await db.execute(sql`
    UPDATE demos AS d SET
      crm_what_deleted = v.deleted,
      crm_disconnect_checked_at = now()
    FROM (VALUES ${values}) AS v(link_id, deleted)
    WHERE d.crm_what_id = v.link_id
      ${type ? sql`AND d.crm_what_type = ${type}` : sql``}
  `)
}

// A HubSpot merge: the snapshot follows the record that survived.
export async function repointDemoWhat(type: string, fromId: string, toId: string): Promise<void> {
  await db.execute(sql`
    UPDATE demos SET crm_what_id = ${toId}, crm_what_deleted = false, crm_disconnect_checked_at = now()
    WHERE crm_what_type = ${type} AND crm_what_id = ${fromId}
  `)
}

// v1.549.0: the Account (HubSpot Company) behind a demo's Opportunity (Deal). The demo reads it from its linked
// activity (crm_account_id) or, with none, from its own snapshot. The jobs check these ids as Accounts and write
// demos.crm_account_deleted here; the activity's own flags are untouched (activities have no Account flag).

// Distinct Account ids behind the Opportunities demos are on, skipping Demo Data's invented ids.
export async function demoAccountIds(): Promise<string[]> {
  const [kept, linked] = await Promise.all([
    db.selectDistinct({ id: demos.crmAccountId }).from(demos)
      .where(and(eq(demos.crmWhatType, 'Opportunity'), isNotNull(demos.crmAccountId), notDemoCrmId(demos.crmAccountId))),
    db.selectDistinct({ id: activities.crmAccountId }).from(demos)
      .innerJoin(activities, eq(activities.id, demos.activityId))
      .where(and(
        eq(activities.isArchived, false), eq(activities.crmWhatType, 'Opportunity'),
        isNotNull(activities.crmAccountId), notDemoCrmId(activities.crmAccountId),
      )),
  ])
  const ids = new Set<string>()
  for (const r of [...kept, ...linked]) if (r.id) ids.add(r.id)
  return [...ids]
}

// Writes the Account flag on every demo that reads one of these Accounts.
export async function writeDemoAccountFlags(rows: ReadonlyArray<{ id: string; deleted: boolean }>): Promise<void> {
  if (rows.length === 0) return
  const values = sql.join(rows.map((r) => sql`(${r.id}::text, ${r.deleted}::boolean)`), sql`, `)
  await db.execute(sql`
    UPDATE demos AS d SET
      crm_account_deleted = v.deleted,
      crm_disconnect_checked_at = now()
    FROM (VALUES ${values}) AS v(link_id, deleted)
    WHERE d.crm_account_id = v.link_id
      OR d.activity_id IN (SELECT a.id FROM activities a WHERE a.crm_account_id = v.link_id)
  `)
}

// A HubSpot Company merge: the kept Account follows the surviving Company. Call after the activities'
// crm_account_id moved, so demos reading it through their activity are cleared too.
export async function repointDemoAccount(fromId: string, toId: string): Promise<void> {
  await db.execute(sql`
    UPDATE demos SET crm_account_id = ${toId}, crm_account_deleted = false, crm_disconnect_checked_at = now()
    WHERE crm_account_id = ${fromId}
  `)
  await db.execute(sql`
    UPDATE demos SET crm_account_deleted = false, crm_disconnect_checked_at = now()
    WHERE activity_id IN (SELECT a.id FROM activities a WHERE a.crm_account_id = ${toId})
  `)
}
