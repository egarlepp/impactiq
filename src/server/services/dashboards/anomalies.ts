import { and, eq, exists, gte, inArray, lte, notExists, sql, type SQL } from 'drizzle-orm'
import { startOfWeek, endOfWeek, subWeeks, format } from 'date-fns'
import { db } from '../../db/index.js'
import { activities, demoProducts, demos, teamActivityTypes, teamMembers, users } from '../../../../drizzle/schema.js'
import { isDemosEnabled } from '../demos/settings.js'
import { demoNeedsReview } from '../../../shared/demoBoard.js'
import { resolveCapacityBatch } from '../capacity/resolver.js'
import { resolveWhatChanged } from '../config/whatChangedSettings.js'
import type { WhatChangedCheck, WhatChangedSettings, WhatChangedSummary } from '../../../shared/whatChanged.js'

// v1.220.0: anomaly detection for the leader dashboards.
//
// The dashboards answer questions a leader already knows to ask. This answers
// the one they don't: "is anything off this week?" — surfaced as a small set
// of callouts above the dashboard, rather than something they have to go
// hunting for across thirteen tabs.
//
// Two design rules drive everything below, because the failure mode of a
// panel like this is not being wrong — it's being noisy. A callout box that
// lights up every week is wallpaper within a month, and then it's worse than
// nothing, because a real signal arrives in a place nobody reads.
//
//   1. Every detector has a VOLUME FLOOR as well as a ratio threshold. "3×
//      last week" on two hours of work is arithmetic, not a finding.
//   2. The output is HARD CAPPED. Past the cap we report how many were
//      suppressed rather than printing them, so a genuinely chaotic week
//      still yields a readable panel.
//
// The comparison window is deliberately NOT the dashboard's date filter. The
// last completed week is measured against a fixed trailing baseline, because
// "normal" is a property of the team, not of whatever range the leader
// happens to have selected. Switching the dashboard to "All time" should not
// change what counts as unusual. The panel says which window it used.

export type Severity = 'high' | 'medium' | 'low'
/** 'skill' comes only from skillSlip.ts, for readers who may see assessment scores. */
export type SubjectType = 'account' | 'opportunity' | 'user' | 'activity_type' | 'team' | 'skill'

export interface Anomaly {
  /** i18n key suffix under `leader.anomalies.codes.*`. */
  code: string
  severity: Severity
  subjectType: SubjectType
  subjectId: string | null
  subjectName: string | null
  /** Interpolation values for the message. */
  params: Record<string, string | number>
  /** Sort key within a severity band — bigger is more unusual. */
  magnitude: number
}

export interface AnomalyResult {
  weekStart: string
  weekEnd: string
  baselineWeeks: number
  /** Baseline weeks that actually had any team activity. */
  baselineWeeksWithData: number
  anomalies: Anomaly[]
  suppressed: number
  /** True when there wasn't enough history to run baseline-relative checks. */
  insufficientHistory: boolean
  /** v1.603.0: the settings this scan ran with, for the panel's help. */
  settings: WhatChangedSummary
}

// v1.603.0: the window, the cap and every per-detector floor and ratio are
// settings (src/shared/whatChanged.ts: Admin → What Changed, app-wide or per
// team). The defaults are the values this file used to hard-code. Each check
// keeps a VOLUME FLOOR as well as a ratio, and the bounds stop either being
// set to something that would make the panel noisy by construction.

export const SEVERITY_RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 }

function round1(n: number): number { return Math.round(n * 10) / 10 }

/**
 * "Last completed week", the week that ended before the current one, and the
 * weeks before it that form its normal. Evaluating the in-progress week would
 * flag every team as under capacity every Monday morning.
 */
export function comparisonWindow(weekShift: number, baselineWeeks: number): { weekStart: Date; weekEnd: Date; baseStart: Date; baseEnd: Date } {
  const anchor = subWeeks(new Date(), 1 - weekShift)
  const weekStart = startOfWeek(anchor, { weekStartsOn: 1 })
  return {
    weekStart,
    weekEnd: endOfWeek(anchor, { weekStartsOn: 1 }),
    baseStart: startOfWeek(subWeeks(weekStart, baselineWeeks), { weekStartsOn: 1 }),
    baseEnd: endOfWeek(subWeeks(weekStart, 1), { weekStartsOn: 1 }),
  }
}

/**
 * Runs every detector for a team scope. Never throws on an individual
 * detector — a failure in one returns no findings for that check rather than
 * blanking the whole panel.
 */
export async function detectAnomalies(opts: {
  teamIds: string[]
  productCond: SQL | null
  /**
   * Signed week offset, matching the rest of the dashboard routes: NEGATIVE
   * moves into the past. 0 = the last completed week.
   */
  weekShift?: number
  /** Settings to run with; resolved for the teams when absent. */
  settings?: WhatChangedSettings
  /** v1.604.0: the Products filter as ids, for the demo check (productCond reads activities only). */
  productIds?: string[]
}): Promise<AnomalyResult> {
  const { teamIds, productCond } = opts
  const shift = opts.weekShift ?? 0
  const resolved = opts.settings
    ? { settings: opts.settings, teamCustom: false }
    : await resolveWhatChanged(teamIds)
  const cfg = resolved.settings
  const on = cfg.checks
  const BASELINE_WEEKS = cfg.baselineWeeks

  const { weekStart, weekEnd, baseStart, baseEnd } = comparisonWindow(shift, BASELINE_WEEKS)

  // v1.604.0: each check can leave out chosen activity types (by name, any case,
  // so one app-wide list fits every team's own types).
  const typeCond = (check: WhatChangedCheck): SQL | undefined => {
    const names = (cfg.ignoredTypes[check] ?? []).map((n) => n.toLowerCase())
    if (names.length === 0) return undefined
    return notExists(db.select({ one: sql`1` }).from(teamActivityTypes).where(and(
      eq(teamActivityTypes.id, activities.activityTypeId),
      inArray(sql`lower(${teamActivityTypes.name})`, names),
    )))
  }
  const scoped = (check?: WhatChangedCheck) => and(
    inArray(activities.teamId, teamIds),
    eq(activities.isArchived, false),
    ...(productCond ? [productCond] : []),
    ...(check && typeCond(check) ? [typeCond(check)!] : []),
  )
  const base = (check?: WhatChangedCheck) => and(scoped(check), eq(activities.status, 'submitted'))

  // One pass over the baseline range, bucketed by ISO week, feeds every
  // baseline-relative detector. Doing this per-detector would be four scans
  // of the same rows.
  const weekExpr = sql<string>`to_char(date_trunc('week', ${activities.startDatetime}), 'YYYY-MM-DD')`

  const anomalies: Anomaly[] = []
  const push = (a: Anomaly) => { anomalies.push(a) }

  // ── How much history do we actually have? ─────────────────────────────
  let baselineWeeksWithData = 0
  try {
    const rows = await db
      .select({ wk: weekExpr.as('wk') })
      .from(activities)
      .where(and(base(), gte(activities.startDatetime, baseStart), lte(activities.startDatetime, baseEnd)))
      .groupBy(weekExpr)
    baselineWeeksWithData = rows.length
  } catch { /* leave at 0 — treated as insufficient history below */ }

  const insufficientHistory = baselineWeeksWithData < cfg.minHistoryWeeks

  // ── Account / Opportunity burn spike ──────────────────────────────────
  // Baseline is the mean over weeks the account was ACTUALLY touched, not
  // over all 8. SE engagement is lumpy by nature; dividing by 8 would make
  // every normal burst look like a spike.
  if (!insufficientHistory && on.account_burn_spike) {
    try {
      const cur = await db
        .select({
          whatId: activities.crmWhatId,
          whatName: activities.crmWhatName,
          whatType: activities.crmWhatType,
          hours: sql<string>`sum(${activities.effortHours})`.as('hours'),
        })
        .from(activities)
        .where(and(
          base('account_burn_spike'),
          gte(activities.startDatetime, weekStart),
          lte(activities.startDatetime, weekEnd),
          sql`${activities.crmWhatId} is not null`,
        ))
        .groupBy(activities.crmWhatId, activities.crmWhatName, activities.crmWhatType)

      const candidates = cur.filter((r) => Number(r.hours ?? 0) >= cfg.accountMinWeekHours)
      if (candidates.length > 0) {
        const ids = candidates.map((r) => r.whatId!).filter(Boolean)
        const hist = await db
          .select({
            whatId: activities.crmWhatId,
            wk: weekExpr.as('wk'),
            hours: sql<string>`sum(${activities.effortHours})`.as('hours'),
          })
          .from(activities)
          .where(and(
            base('account_burn_spike'),
            gte(activities.startDatetime, baseStart),
            lte(activities.startDatetime, baseEnd),
            inArray(activities.crmWhatId, ids),
          ))
          .groupBy(activities.crmWhatId, weekExpr)

        const byId = new Map<string, number[]>()
        for (const r of hist) {
          const h = Number(r.hours ?? 0)
          if (h <= 0) continue
          const list = byId.get(r.whatId!) ?? []
          list.push(h)
          byId.set(r.whatId!, list)
        }
        for (const c of candidates) {
          const weeks = byId.get(c.whatId!) ?? []
          if (weeks.length < cfg.accountMinActiveWeeks) continue
          const mean = weeks.reduce((a, b) => a + b, 0) / weeks.length
          if (mean <= 0) continue
          const hours = Number(c.hours ?? 0)
          const ratio = hours / mean
          if (ratio < cfg.accountSpikeRatio) continue
          push({
            code: 'account_burn_spike',
            severity: ratio >= 4 ? 'high' : 'medium',
            subjectType: c.whatType === 'Opportunity' ? 'opportunity' : 'account',
            subjectId: c.whatId,
            subjectName: c.whatName,
            params: { name: c.whatName ?? '', hours: round1(hours), average: round1(mean), ratio: round1(ratio) },
            magnitude: ratio,
          })
        }
      }
    } catch { /* skip this detector */ }
  }

  // ── Contributors: over capacity, under capacity, stopped logging, drafts ──
  // Capacity is measured against the configured target, so it runs even on a
  // brand-new team with no history. Each check reads hours without its own
  // ignored activity types, so one check's list never changes another's.
  try {
    const members = await db
      .select({ userId: teamMembers.userId, teamId: teamMembers.teamId, displayName: users.displayName })
      .from(teamMembers)
      .innerJoin(users, eq(users.id, teamMembers.userId))
      .where(inArray(teamMembers.teamId, teamIds))
    const primaryTeam = new Map<string, string>()
    const nameById = new Map<string, string>()
    for (const m of members) {
      if (!primaryTeam.has(m.userId)) primaryTeam.set(m.userId, m.teamId)
      nameById.set(m.userId, m.displayName)
    }
    const userIds = Array.from(primaryTeam.keys())
    const weekHours = async (check: WhatChangedCheck): Promise<Map<string, number>> => {
      const rows = await db
        .select({ userId: activities.userId, hours: sql<string>`sum(${activities.effortHours})`.as('hours') })
        .from(activities)
        .where(and(base(check), gte(activities.startDatetime, weekStart), lte(activities.startDatetime, weekEnd)))
        .groupBy(activities.userId)
      return new Map(rows.map((r) => [r.userId, Number(r.hours ?? 0)]))
    }
    const capacityOn = on.contributor_over_capacity || on.contributor_under_capacity
    const capacity = userIds.length > 0 && capacityOn
      ? await resolveCapacityBatch(userIds.map((uid) => ({ userId: uid, teamId: primaryTeam.get(uid)!, asOf: weekStart })))
      : null
    const targetOf = (uid: string): number => capacity?.get(`${uid}::${primaryTeam.get(uid)!}`)?.hours ?? 0

    if (capacity && on.contributor_over_capacity) {
      const hoursBy = await weekHours('contributor_over_capacity')
      for (const uid of userIds) {
        const target = targetOf(uid)
        if (target <= 0) continue
        const hours = hoursBy.get(uid) ?? 0
        const ratio = hours / target
        if (ratio < cfg.capacityOverPct / 100) continue
        push({
          code: 'contributor_over_capacity',
          severity: ratio >= 1.5 ? 'high' : 'medium',
          subjectType: 'user',
          subjectId: uid,
          subjectName: nameById.get(uid) ?? null,
          params: { name: nameById.get(uid) ?? '', hours: round1(hours), target: round1(target), pct: Math.round(ratio * 100) },
          magnitude: ratio,
        })
      }
    }

    // v1.604.0: well under target. Someone who logged nothing is the stopped
    // logging check's to report, so this needs some hours; PTO and holidays
    // already lower the target through capacity overrides.
    if (capacity && on.contributor_under_capacity) {
      const hoursBy = await weekHours('contributor_under_capacity')
      for (const uid of userIds) {
        const target = targetOf(uid)
        const hours = hoursBy.get(uid) ?? 0
        if (target <= 0 || hours <= 0) continue
        const ratio = hours / target
        if (ratio > cfg.capacityUnderPct / 100) continue
        push({
          code: 'contributor_under_capacity',
          severity: 'low',
          subjectType: 'user',
          subjectId: uid,
          subjectName: nameById.get(uid) ?? null,
          params: { name: nameById.get(uid) ?? '', hours: round1(hours), target: round1(target), pct: Math.round(ratio * 100) },
          magnitude: 1 - ratio,
        })
      }
    }

    // ── Contributor stopped logging ─────────────────────────────────────
    // Only for people who had an established pattern — a contributor who
    // logs sporadically isn't "stopped", they're sporadic, and saying
    // otherwise is how a panel loses credibility.
    if (userIds.length > 0 && !insufficientHistory && on.contributor_logging_stopped) {
      const hoursBy = await weekHours('contributor_logging_stopped')
      const histRows = await db
        .select({ userId: activities.userId, wk: weekExpr.as('wk') })
        .from(activities)
        .where(and(base('contributor_logging_stopped'), gte(activities.startDatetime, baseStart), lte(activities.startDatetime, baseEnd)))
        .groupBy(activities.userId, weekExpr)
      const activeWeeks = new Map<string, number>()
      for (const r of histRows) activeWeeks.set(r.userId, (activeWeeks.get(r.userId) ?? 0) + 1)
      for (const uid of userIds) {
        if ((hoursBy.get(uid) ?? 0) > 0) continue
        const weeks = activeWeeks.get(uid) ?? 0
        if (weeks < cfg.stoppedMinActiveWeeks) continue
        push({
          code: 'contributor_logging_stopped',
          severity: weeks >= BASELINE_WEEKS ? 'medium' : 'low',
          subjectType: 'user',
          subjectId: uid,
          subjectName: nameById.get(uid) ?? null,
          params: { name: nameById.get(uid) ?? '', weeks },
          magnitude: weeks,
        })
      }
    }

    // ── Drafts piling up (v1.604.0) ─────────────────────────────────────
    // A count only: no title, hours or record of any draft is read or sent,
    // since leader views otherwise show submitted work alone. Drafts dated
    // last week that are still drafts, against the person's usual week
    // (drafts still open from the window, over the window's length).
    if (userIds.length > 0 && on.drafts_piling_up) {
      const drafts = await db
        .select({
          userId: activities.userId,
          cur: sql<string>`count(*) filter (where ${activities.startDatetime} >= ${weekStart.toISOString()}::timestamptz)`.as('cur'),
          prior: sql<string>`count(*) filter (where ${activities.startDatetime} < ${weekStart.toISOString()}::timestamptz)`.as('prior'),
        })
        .from(activities)
        .where(and(
          scoped('drafts_piling_up'),
          eq(activities.status, 'draft'),
          inArray(activities.userId, userIds),
          gte(activities.startDatetime, baseStart),
          lte(activities.startDatetime, weekEnd),
        ))
        .groupBy(activities.userId)
      for (const r of drafts) {
        const count = Number(r.cur ?? 0)
        const usual = Number(r.prior ?? 0) / BASELINE_WEEKS
        if (count < cfg.draftsMinCount) continue
        if (usual > 0 && count < usual * cfg.draftsRatio) continue
        push({
          code: 'drafts_piling_up',
          severity: count >= cfg.draftsMinCount * 2 ? 'medium' : 'low',
          subjectType: 'user',
          subjectId: r.userId,
          subjectName: nameById.get(r.userId) ?? null,
          params: { name: nameById.get(r.userId) ?? '', count, usual: round1(usual) },
          magnitude: usual > 0 ? count / usual : count,
        })
      }
    }
  } catch { /* skip these detectors */ }

  // ── Activity-type surge / collapse ────────────────────────────────────
  if (!insufficientHistory && on.activity_type_shift) {
    try {
      const curRows = await db
        .select({ name: teamActivityTypes.name, hours: sql<string>`sum(${activities.effortHours})`.as('hours') })
        .from(activities)
        .innerJoin(teamActivityTypes, eq(activities.activityTypeId, teamActivityTypes.id))
        .where(and(base('activity_type_shift'), gte(activities.startDatetime, weekStart), lte(activities.startDatetime, weekEnd)))
        .groupBy(teamActivityTypes.name)
      const histRows = await db
        .select({
          name: teamActivityTypes.name,
          wk: weekExpr.as('wk'),
          hours: sql<string>`sum(${activities.effortHours})`.as('hours'),
        })
        .from(activities)
        .innerJoin(teamActivityTypes, eq(activities.activityTypeId, teamActivityTypes.id))
        .where(and(base('activity_type_shift'), gte(activities.startDatetime, baseStart), lte(activities.startDatetime, baseEnd)))
        .groupBy(teamActivityTypes.name, weekExpr)

      const curBy = new Map(curRows.map((r) => [r.name, Number(r.hours ?? 0)]))
      const histBy = new Map<string, number[]>()
      for (const r of histRows) {
        const list = histBy.get(r.name) ?? []
        list.push(Number(r.hours ?? 0))
        histBy.set(r.name, list)
      }
      for (const [name, weeks] of histBy) {
        // Divide by the full baseline length, not by active weeks: for an
        // activity type, a zero week IS part of the normal rhythm, and
        // treating it as absent would understate the baseline.
        const mean = weeks.reduce((a, b) => a + b, 0) / BASELINE_WEEKS
        if (mean < cfg.typeMinBaselineHours) continue
        const hours = curBy.get(name) ?? 0
        const ratio = hours / mean
        if (ratio >= cfg.typeSurgeRatio) {
          push({
            code: 'activity_type_surge',
            severity: 'low',
            subjectType: 'activity_type',
            subjectId: null,
            subjectName: name,
            params: { name, hours: round1(hours), average: round1(mean), ratio: round1(ratio) },
            magnitude: ratio,
          })
        } else if (ratio <= 1 - cfg.typeCollapsePct / 100) {
          push({
            code: 'activity_type_collapse',
            severity: ratio === 0 ? 'medium' : 'low',
            subjectType: 'activity_type',
            subjectId: null,
            subjectName: name,
            params: { name, hours: round1(hours), average: round1(mean), pct: Math.round((1 - ratio) * 100) },
            magnitude: 1 - ratio,
          })
        }
      }
    } catch { /* skip this detector */ }
  }

  // ── Unlinked activity spike ───────────────────────────────────────────
  // Submitted work with no Salesforce What or Who never reaches the CRM, so
  // it's invisible to everyone outside ImpactIQ. A jump here usually means a
  // broken habit or a broken SF connection, and both are worth a nudge.
  if (on.unlinked_spike) try {
    const shareFor = async (start: Date, end: Date) => {
      const [row] = await db
        .select({
          total: sql<string>`count(*)`.as('total'),
          unlinked: sql<string>`count(*) filter (where ${activities.crmWhatId} is null and ${activities.crmWhoId} is null)`.as('unlinked'),
        })
        .from(activities)
        .where(and(base('unlinked_spike'), gte(activities.startDatetime, start), lte(activities.startDatetime, end)))
      const total = Number(row?.total ?? 0)
      const unlinked = Number(row?.unlinked ?? 0)
      return { total, unlinked, share: total > 0 ? unlinked / total : 0 }
    }
    const cur = await shareFor(weekStart, weekEnd)
    if (cur.unlinked >= cfg.unlinkedMinCount && cur.share >= cfg.unlinkedMinSharePct / 100) {
      const prior = insufficientHistory ? { share: 0 } : await shareFor(baseStart, baseEnd)
      if (cur.share - prior.share >= cfg.unlinkedMinJumpPct / 100) {
        push({
          code: 'unlinked_spike',
          severity: cur.share >= 0.5 ? 'medium' : 'low',
          subjectType: 'team',
          subjectId: null,
          subjectName: null,
          params: {
            count: cur.unlinked,
            total: cur.total,
            pct: Math.round(cur.share * 100),
            baselinePct: Math.round(prior.share * 100),
          },
          magnitude: cur.share,
        })
      }
    }
  } catch { /* skip this detector */ }

  // ── Salesforce write-back failures ────────────────────────────────────
  // Visible in Admin → CRM Sync, but a leader never goes there. If their
  // team's work isn't reaching Salesforce, they should hear it here.
  if (on.sync_failures) try {
    const [row] = await db
      .select({ n: sql<string>`count(*)`.as('n') })
      .from(activities)
      .where(and(
        scoped('sync_failures'),
        eq(activities.crmSyncStatus, 'failed'),
        gte(activities.startDatetime, weekStart),
        lte(activities.startDatetime, weekEnd),
      ))
    const n = Number(row?.n ?? 0)
    if (n >= cfg.syncFailureMin) {
      push({
        code: 'sync_failures',
        severity: n >= 10 ? 'high' : 'medium',
        subjectType: 'team',
        subjectId: null,
        subjectName: null,
        params: { count: n },
        magnitude: n,
      })
    }
  } catch { /* skip this detector */ }

  // ── Deal gone quiet (v1.604.0) ────────────────────────────────────────
  // An open Opportunity worked steadily through the window, including the
  // week before, with nothing logged last week. Needing the week before means
  // a deal is reported once, the week it goes quiet, not every week after.
  if (!insufficientHistory && on.deal_gone_quiet) try {
    const prevStart = startOfWeek(subWeeks(weekStart, 1), { weekStartsOn: 1 })
    const hist = await db
      .select({
        whatId: activities.crmWhatId,
        whatName: sql<string>`max(${activities.crmWhatName})`.as('what_name'),
        weeks: sql<string>`count(distinct ${weekExpr})`.as('weeks'),
        hours: sql<string>`sum(${activities.effortHours})`.as('hours'),
        lastWeek: sql<string>`count(*) filter (where ${activities.startDatetime} >= ${prevStart.toISOString()}::timestamptz)`.as('last_week'),
        closed: sql<boolean>`bool_or(coalesce(${activities.crmIsClosed}, false))`.as('closed'),
      })
      .from(activities)
      .where(and(
        base('deal_gone_quiet'),
        eq(activities.crmWhatType, 'Opportunity'),
        sql`${activities.crmWhatId} is not null`,
        gte(activities.startDatetime, baseStart),
        lte(activities.startDatetime, baseEnd),
      ))
      .groupBy(activities.crmWhatId)
    const steady = hist.filter((r) => {
      const weeks = Number(r.weeks ?? 0)
      return !r.closed && Number(r.lastWeek ?? 0) > 0 && weeks >= cfg.quietMinActiveWeeks
        && Number(r.hours ?? 0) / Math.max(1, weeks) >= cfg.quietMinHours
    })
    if (steady.length > 0) {
      const touched = await db
        .selectDistinct({ whatId: activities.crmWhatId })
        .from(activities)
        .where(and(
          scoped('deal_gone_quiet'),
          inArray(activities.crmWhatId, steady.map((r) => r.whatId!)),
          gte(activities.startDatetime, weekStart),
          lte(activities.startDatetime, weekEnd),
        ))
      const busy = new Set(touched.map((r) => r.whatId))
      for (const r of steady) {
        if (busy.has(r.whatId)) continue
        const weeks = Number(r.weeks ?? 0)
        const average = Number(r.hours ?? 0) / Math.max(1, weeks)
        push({
          code: 'deal_gone_quiet',
          severity: weeks >= BASELINE_WEEKS ? 'medium' : 'low',
          subjectType: 'opportunity',
          subjectId: r.whatId,
          subjectName: r.whatName,
          params: { name: r.whatName ?? '', weeks, average: round1(average) },
          magnitude: weeks * average,
        })
      }
    }
  } catch { /* skip this detector */ }

  // ── Logging lag (v1.604.0) ────────────────────────────────────────────
  // Days from an activity's end to when it was logged, for activities logged
  // last week, against the window. The same measure as the Logging Lag
  // dashboard; logging ahead of time counts as no lag.
  if (!insufficientHistory && on.logging_lag) try {
    const lagFor = async (start: Date, end: Date) => {
      const [row] = await db
        .select({
          n: sql<string>`count(*)`.as('n'),
          avg: sql<string>`avg(greatest(0, extract(epoch from (${activities.createdAt} - ${activities.endDatetime})) / 86400))`.as('avg'),
        })
        .from(activities)
        .where(and(base('logging_lag'), gte(activities.createdAt, start), lte(activities.createdAt, end)))
      return { n: Number(row?.n ?? 0), avg: Number(row?.avg ?? 0) }
    }
    const cur = await lagFor(weekStart, weekEnd)
    if (cur.n >= cfg.lagMinCount && cur.avg >= cfg.lagMinDays) {
      const prior = await lagFor(baseStart, baseEnd)
      if (prior.avg <= 0 || cur.avg >= prior.avg * cfg.lagRatio) {
        push({
          code: 'logging_lag',
          severity: cur.avg >= cfg.lagMinDays * 2 ? 'medium' : 'low',
          subjectType: 'team',
          subjectId: null,
          subjectName: null,
          params: { days: round1(cur.avg), usual: round1(prior.avg), count: cur.n },
          magnitude: prior.avg > 0 ? cur.avg / prior.avg : cur.avg,
        })
      }
    }
  } catch { /* skip this detector */ }

  // ── Demo no-shows and overdue reviews (v1.604.0) ──────────────────────
  // Only while Demos is on. Team counts only: no presenter, demo or company
  // is named, since the panel and its webhook go to every leader in scope.
  const demosOn = await isDemosEnabled().catch(() => false)
  if (demosOn && on.demo_trouble) try {
    const productIds = opts.productIds ?? []
    const demoScope = and(
      inArray(demos.teamId, teamIds),
      sql`${demos.status} <> 'abandoned'`,
      ...(productIds.length > 0
        ? [exists(db.select({ one: sql`1` }).from(demoProducts).where(and(eq(demoProducts.demoId, demos.id), inArray(demoProducts.productId, productIds))))]
        : []),
    )
    const [week] = await db
      .select({
        total: sql<string>`count(*)`.as('total'),
        missed: sql<string>`count(*) filter (where ${demos.disposition} in ('no_show', 'cancelled'))`.as('missed'),
      })
      .from(demos)
      .where(and(demoScope, gte(demos.scheduledStart, weekStart), lte(demos.scheduledStart, weekEnd)))
    const missed = Number(week?.missed ?? 0)
    if (missed >= cfg.demoNoShowMin) {
      push({
        code: 'demo_no_shows',
        severity: missed >= cfg.demoNoShowMin * 2 ? 'medium' : 'low',
        subjectType: 'team',
        subjectId: null,
        subjectName: null,
        params: { count: missed, total: Number(week?.total ?? 0) },
        magnitude: missed,
      })
    }
    // Reviews overdue: over (by demoNeedsReview) and ended more than N days ago, within the window.
    const now = new Date()
    const due = now.getTime() - cfg.demoReviewDays * 86_400_000
    const rows = await db
      .select({
        status: demos.status, scheduledStart: demos.scheduledStart, meetingMinutes: demos.meetingMinutes,
        runStartedAt: demos.runStartedAt, runEndedAt: demos.runEndedAt,
      })
      .from(demos)
      .where(and(demoScope, sql`coalesce(${demos.runStartedAt}, ${demos.scheduledStart}) >= ${baseStart.toISOString()}::timestamptz`))
    const iso = (d: Date | null): string | null => (d ? d.toISOString() : null)
    const overdue = rows.filter((r) => {
      const timed = { status: r.status, scheduledStart: iso(r.scheduledStart), meetingMinutes: r.meetingMinutes, runStartedAt: iso(r.runStartedAt), runEndedAt: iso(r.runEndedAt) }
      if (!demoNeedsReview(timed, now)) return false
      const ended = r.runEndedAt
        ? r.runEndedAt.getTime()
        : r.scheduledStart ? r.scheduledStart.getTime() + (r.meetingMinutes ?? 60) * 60_000 : null
      return ended !== null && ended <= due
    }).length
    if (overdue >= cfg.demoReviewMin) {
      push({
        code: 'demo_reviews_overdue',
        severity: overdue >= cfg.demoReviewMin * 2 ? 'medium' : 'low',
        subjectType: 'team',
        subjectId: null,
        subjectName: null,
        params: { count: overdue, days: cfg.demoReviewDays },
        magnitude: overdue,
      })
    }
  } catch { /* skip this detector */ }

  anomalies.sort((a, b) =>
    SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.magnitude - a.magnitude,
  )
  const shown = anomalies.slice(0, cfg.maxFindings)

  return {
    // v1.226.0: plain calendar-date strings, not toISOString() instants —
    // matching the convention every other week-bucketed dashboards.ts
    // endpoint already uses (e.g. the heatmap/trend `weeks` arrays). An
    // instant string rendered client-side via `new Date(...)` resolves
    // calendar fields in the BROWSER's local timezone, so a UTC-midnight
    // Monday shifts back to "Sunday" for anyone west of UTC. A date-only
    // string parsed with date-fns `parseISO` has no such shift.
    weekStart: format(weekStart, 'yyyy-MM-dd'),
    weekEnd: format(weekEnd, 'yyyy-MM-dd'),
    baselineWeeks: BASELINE_WEEKS,
    baselineWeeksWithData,
    anomalies: shown,
    suppressed: Math.max(0, anomalies.length - shown.length),
    insufficientHistory,
    settings: {
      baselineWeeks: cfg.baselineWeeks,
      minHistoryWeeks: cfg.minHistoryWeeks,
      maxFindings: cfg.maxFindings,
      checks: { ...cfg.checks },
      ignoredTypes: { ...cfg.ignoredTypes },
      demosOn,
      teamCustom: resolved.teamCustom,
    },
  }
}
