import { and, isNotNull, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demos } from '../../../../drizzle/schema.js'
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
