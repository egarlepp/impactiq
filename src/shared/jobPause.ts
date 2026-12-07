// Admin → Scheduling's master pause (v1.520.0). Two switches:
//   - manual: an App Admin pauses every scheduled job until they resume.
//   - autoInDemoMode: every scheduled job pauses on its own while Demo Data is
//     present (the [Demo] team exists), and resumes once it is removed.
// Paused jobs skip their scheduled ticks; their queues (CRM write-back, note
// pushes, webhooks) keep the work and send it after the pause ends. Run Now
// still runs a paused job, since that is an admin's explicit click.
//
// A few jobs keep running through any pause: they touch nothing outside the
// app's own database, or they are a step an admin scheduled on purpose.
// Migrations (run when the server starts) and backups (a manual download) are
// not scheduled jobs, so a pause never affects them.
export const PAUSE_EXEMPT_JOBS = [
  // Retention cleanup of the app's own log tables; keeps the database bounded.
  'sync_audit_cull',
  // A maintenance restart an admin scheduled.
  'restart_scheduler',
  // Account security: the 90-day password expiry.
  'password_expiry_enforcement',
  // CriteriaIQ is a live read-only connection that Demo Mode uses too.
  'refresh_criteriaiq_projects',
  // Ends demo runs left paused over 6 hours; the app's own database only (v1.552.0).
  'demo_run_auto_end',
] as const

export function isPauseExempt(jobKey: string): boolean {
  return (PAUSE_EXEMPT_JOBS as readonly string[]).includes(jobKey)
}

export interface JobPauseSettings {
  manual: boolean
  autoInDemoMode: boolean
}

// Auto pause is on by default: an install showing Demo Data shouldn't reach
// out to a CRM, calendar or webhook until someone decides it should.
export const DEFAULT_JOB_PAUSE_SETTINGS: JobPauseSettings = { manual: false, autoInDemoMode: true }

export type JobPauseReason = 'manual' | 'demo_mode'

export interface JobPauseState extends JobPauseSettings {
  demoDataPresent: boolean
  /** Why jobs are paused right now; null when they run. Manual wins over Demo Mode. */
  pausedBy: JobPauseReason | null
  /** When the manual pause was turned on, and by whom (user id). */
  manualSince: string | null
  manualByUserId: string | null
}

export function pauseReason(settings: JobPauseSettings, demoDataPresent: boolean): JobPauseReason | null {
  if (settings.manual) return 'manual'
  if (settings.autoInDemoMode && demoDataPresent) return 'demo_mode'
  return null
}

export function normalizeJobPauseSettings(raw: unknown): JobPauseSettings & { manualSince: string | null; manualByUserId: string | null } {
  const v = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    manual: typeof v['manual'] === 'boolean' ? v['manual'] : DEFAULT_JOB_PAUSE_SETTINGS.manual,
    autoInDemoMode: typeof v['autoInDemoMode'] === 'boolean' ? v['autoInDemoMode'] : DEFAULT_JOB_PAUSE_SETTINGS.autoInDemoMode,
    manualSince: typeof v['manualSince'] === 'string' ? v['manualSince'] : null,
    manualByUserId: typeof v['manualByUserId'] === 'string' ? v['manualByUserId'] : null,
  }
}
