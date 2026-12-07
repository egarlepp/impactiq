import { eq, inArray } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { activities, demos } from '../../../../drizzle/schema.js'

// v1.542.0: a demo planned from an activity reads its Account and Opportunity (or Deal) from that activity.
// When the activity is deleted (the activity's own Delete, or Delete on the Outlook deleted queue), the demo
// keeps that record as its own, remembers the activity's title and start, and is unlinked, so Plan a Demo can
// ask for a new activity. Call this BEFORE the activity is archived or removed. Returns how many demos changed.
export async function detachDemosFromActivities(activityIds: readonly string[]): Promise<number> {
  if (activityIds.length === 0) return 0
  const linked = await db.select({ demoId: demos.id, activityId: demos.activityId }).from(demos)
    .where(inArray(demos.activityId, [...activityIds]))
  if (linked.length === 0) return 0
  const rows = await db.select({
    id: activities.id, title: activities.title, isPrivateMeeting: activities.isPrivateMeeting, start: activities.startDatetime,
    whatType: activities.crmWhatType, whatId: activities.crmWhatId, whatName: activities.crmWhatName, accountName: activities.crmAccountName, accountId: activities.crmAccountId,
    salesStage: activities.salesStage, forecastCategory: activities.forecastCategory, oppAmount: activities.oppAmount,
    closeDate: activities.crmOppCloseDate, formCloseDate: activities.oppCloseDate, ownerName: activities.crmOppOwnerName,
  }).from(activities).where(inArray(activities.id, linked.flatMap((l) => (l.activityId ? [l.activityId] : []))))
  const byId = new Map(rows.map((r) => [r.id, r]))
  const now = new Date()
  let changed = 0
  for (const l of linked) {
    const a = l.activityId ? byId.get(l.activityId) : undefined
    if (!a) continue
    const onOpp = a.whatType === 'Opportunity'
    await db.update(demos).set({
      activityId: null,
      crmWhatType: a.whatType ?? null,
      crmWhatId: a.whatId,
      crmWhatName: a.whatName,
      crmAccountName: a.accountName,
      // v1.549.0: the Account behind the Opportunity, so the nightly check keeps checking it.
      crmAccountId: onOpp ? a.accountId : null,
      crmSalesStage: onOpp ? a.salesStage : null,
      crmForecastCategory: onOpp ? a.forecastCategory : null,
      crmAmount: onOpp ? a.oppAmount : null,
      crmCloseDate: onOpp ? (a.closeDate ?? a.formCloseDate) : null,
      crmOwnerName: onOpp ? a.ownerName : null,
      // A private meeting's subject is never kept (CLAUDE.md §7).
      deletedActivityTitle: a.isPrivateMeeting ? null : a.title,
      deletedActivityStart: a.start,
      activityDeletedAt: now,
    }).where(eq(demos.id, l.demoId))
    changed += 1
  }
  return changed
}
