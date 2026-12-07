// Orphaned Demos dashboard (v1.545.0, Dashboard → Demos, grant dashboard.demosOrphaned):
// demos whose activity was deleted and never replaced, or whose CRM record
// (Opportunity / Account, or a HubSpot Deal / Company) the nightly
// deleted-record check reports as gone. Since v1.549.0 also a demo on an
// Opportunity (Deal) whose Account (Company) was deleted. Reads the demos table
// and its activity only: no AI, CRM or calendar call.

export type DemoOrphanReason = 'activity_deleted' | 'record_deleted' | 'account_deleted'

export interface DemoOrphanRow {
  id: string
  title: string
  ownerId: string
  ownerName: string
  teamName: string
  status: 'planned' | 'in_progress' | 'completed' | 'abandoned'
  // When the demo is (or was) on: its own time, else the deleted activity's start.
  at: string | null
  reasons: DemoOrphanReason[]
  // The deleted activity: its title goes to the demo's owner only (it may have been a draft).
  deletedActivity: { title: string | null; deletedAt: string } | null
  // The record the demo is for, as last known, and the Account behind an Opportunity. Never an id.
  record: { type: string | null; name: string | null; accountName: string | null } | null
  isOwner: boolean
}

export interface DemoOrphansTotals {
  demos: number
  activityDeleted: number
  // Demos whose record or the Account behind it was deleted.
  recordDeleted: number
  upcoming: number
}

export interface DemoOrphans {
  rows: DemoOrphanRow[]
  totals: DemoOrphansTotals
}

export interface DemoOrphanSource {
  activityId: string | null
  activityDeletedAt: Date | string | null
  // The record the demo reads: the activity's when it has one, else the demo's snapshot.
  activityWhatId: string | null
  activityWhatDeleted: boolean | null
  snapshotWhatId: string | null
  snapshotWhatDeleted: boolean
  // v1.549.0: the record the demo reads is an Opportunity (Deal), and the nightly check found its Account gone.
  readsOpportunity: boolean
  accountDeleted: boolean
}

// Why a demo is orphaned; empty when it is not.
export function demoOrphanReasons(s: DemoOrphanSource): DemoOrphanReason[] {
  const reasons: DemoOrphanReason[] = []
  if (!s.activityId && s.activityDeletedAt) reasons.push('activity_deleted')
  const fromActivity = !!s.activityId && !!s.activityWhatId
  const deleted = fromActivity ? s.activityWhatDeleted === true : (!!s.snapshotWhatId && s.snapshotWhatDeleted)
  if (deleted) reasons.push('record_deleted')
  if (s.readsOpportunity && s.accountDeleted) reasons.push('account_deleted')
  return reasons
}

export function summarizeDemoOrphans(rows: DemoOrphanRow[], now: Date = new Date()): DemoOrphans {
  const totals: DemoOrphansTotals = { demos: rows.length, activityDeleted: 0, recordDeleted: 0, upcoming: 0 }
  for (const r of rows) {
    if (r.reasons.includes('activity_deleted')) totals.activityDeleted++
    if (r.reasons.includes('record_deleted') || r.reasons.includes('account_deleted')) totals.recordDeleted++
    if (r.status === 'planned' && r.at && new Date(r.at).getTime() >= now.getTime()) totals.upcoming++
  }
  return { rows, totals }
}
