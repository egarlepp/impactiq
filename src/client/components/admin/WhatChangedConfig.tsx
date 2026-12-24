import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle, Archive, BatteryLow, Building2, CheckCircle2, ChevronsDownUp, ChevronsUpDown, CircleSlash, Clock, CloudOff, EyeOff, FilePen, Gauge, Globe2, GraduationCap,
  Handshake, Hourglass, Info, ListChecks, MonitorPlay, Power, PowerOff, Radar, RotateCcw, Save, SlidersHorizontal, Tag, Unlink, UserX, Users, type LucideIcon,
} from 'lucide-react'
import { api } from '../../lib/api.js'
import { cn } from '../../lib/utils.js'
import { Button } from '../ui/button.js'
import { Input } from '../ui/input.js'
import { Spinner } from '../ui/spinner.js'
import { MultiSelect } from '../ui/multi-select.js'
import { useCurrentUser } from '../../hooks/useCurrentUser.js'
import { useCrmLabelContext } from '../../store/crmProvider.js'
import { FieldLabel, FormSection, useFormSections, type FormSectionColor } from './FormSection.js'
import {
  CHECK_FIELDS, DEFAULT_WHAT_CHANGED, MAX_CHECKS_ON, TYPE_FILTER_CHECKS, WEEK_COUNT_FIELDS, WHAT_CHANGED_BOUNDS, WHAT_CHANGED_CATEGORIES, WHAT_CHANGED_CHECKS,
  checksOn, checksOnFirst, whatChangedProblems,
  type WhatChangedCategory, type WhatChangedCheck, type WhatChangedNumberField, type WhatChangedSettings,
} from '../../../shared/whatChanged.js'

// Admin → Activities & Rules → What Changed (src/shared/whatChanged.ts). Two
// scopes: the app-wide settings (App Admins save; everyone else reads them as
// the defaults) and, with a team picked, that team's own settings or "use the
// app-wide ones". All Teams on the dashboard always uses the app-wide ones.

interface TeamPayload {
  custom: boolean
  settings: WhatChangedSettings
  appDefaults: WhatChangedSettings
}

type Scope = 'team' | 'app'

const GENERAL_FIELDS: readonly WhatChangedNumberField[] = ['baselineWeeks', 'minHistoryWeeks', 'maxFindings']

const CHECK_UI: Record<WhatChangedCheck, { icon: LucideIcon; color: FormSectionColor }> = {
  account_burn_spike: { icon: Building2, color: 'rose' },
  contributor_over_capacity: { icon: Gauge, color: 'amber' },
  contributor_logging_stopped: { icon: UserX, color: 'violet' },
  activity_type_shift: { icon: Tag, color: 'sky' },
  unlinked_spike: { icon: Unlink, color: 'teal' },
  sync_failures: { icon: CloudOff, color: 'pink' },
  deal_gone_quiet: { icon: Hourglass, color: 'emerald' },
  drafts_piling_up: { icon: FilePen, color: 'indigo' },
  contributor_under_capacity: { icon: BatteryLow, color: 'amber' },
  demo_trouble: { icon: MonitorPlay, color: 'violet' },
  logging_lag: { icon: Clock, color: 'sky' },
  skill_slipped: { icon: GraduationCap, color: 'teal' },
}

const CATEGORY_UI: Record<WhatChangedCategory, { icon: LucideIcon }> = {
  workload: { icon: Users },
  deals: { icon: Handshake },
  data: { icon: ListChecks },
}

const SECTION_DEFAULTS: Record<string, boolean> = {
  general: true,
  ...Object.fromEntries(WHAT_CHANGED_CHECKS.map((c) => [c, false])),
}

function clone(s: WhatChangedSettings): WhatChangedSettings {
  return { ...s, checks: { ...s.checks }, ignoredTypes: { ...s.ignoredTypes } }
}

function readArchiveDays(meta: Record<string, unknown>): number | null {
  const v = meta['archiveDays']
  return typeof v === 'number' && v > 0 ? v : null
}

function same(a: WhatChangedSettings, b: WhatChangedSettings): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

export function WhatChangedConfig({ teamId, teamName }: { teamId: string | null; teamName: string | null }) {
  const { t } = useTranslation()
  const crmCtx = useCrmLabelContext()
  const { user } = useCurrentUser()
  const isAppAdmin = !!user?.isAppAdmin
  const sections = useFormSections('what_changed', SECTION_DEFAULTS)
  const allOpen = Object.keys(SECTION_DEFAULTS).every((k) => sections.isOpen(k))

  const [scope, setScope] = useState<Scope>(teamId ? 'team' : 'app')
  const [app, setApp] = useState<WhatChangedSettings | null>(null)
  const [teamData, setTeamData] = useState<TeamPayload | null>(null)
  const [custom, setCustom] = useState(false)
  const [draft, setDraft] = useState<WhatChangedSettings | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [archiveDays, setArchiveDays] = useState<number | null>(null)
  const [typeNames, setTypeNames] = useState<string[]>([])

  useEffect(() => { setScope(teamId ? 'team' : 'app') }, [teamId])

  useEffect(() => {
    let cancelled = false
    setError(null)
    setNotice(null)
    setDraft(null)
    if (scope === 'app') {
      api.get<WhatChangedSettings>('/api/admin/what-changed/settings').then((res) => {
        if (cancelled) return
        if (res.data) { setApp(res.data); setDraft(clone(res.data)); setArchiveDays(readArchiveDays(res.meta)) } else setError(res.error)
      })
      api.get<string[]>('/api/admin/what-changed/activity-types').then((res) => { if (!cancelled) setTypeNames(res.data ?? []) })
    } else if (teamId) {
      api.get<TeamPayload>(`/api/admin/teams/${encodeURIComponent(teamId)}/what-changed`).then((res) => {
        if (cancelled) return
        if (res.data) {
          setTeamData(res.data)
          setApp(res.data.appDefaults)
          setCustom(res.data.custom)
          setDraft(clone(res.data.settings))
          setArchiveDays(readArchiveDays(res.meta))
        } else setError(res.error)
      })
      api.get<string[]>(`/api/admin/teams/${encodeURIComponent(teamId)}/what-changed/activity-types`)
        .then((res) => { if (!cancelled) setTypeNames(res.data ?? []) })
    }
    return () => { cancelled = true }
  }, [scope, teamId])

  const editable = scope === 'app' ? isAppAdmin : custom
  const saved: WhatChangedSettings | null = scope === 'app' ? app : teamData ? (teamData.custom ? teamData.settings : teamData.appDefaults) : null
  const problems = useMemo(() => (draft ? whatChangedProblems(draft) : []), [draft])
  const modeChanged = scope === 'team' && !!teamData && custom !== teamData.custom
  const dirty = !!draft && !!saved && (modeChanged || (editable && !same(draft, saved)))

  function setField(f: WhatChangedNumberField, raw: string) {
    if (!draft) return
    const n = raw.trim() === '' ? Number.NaN : Number(raw)
    setDraft({ ...draft, [f]: n })
    setNotice(null)
  }

  const onCount = draft ? checksOn(draft) : 0
  const atCap = onCount >= MAX_CHECKS_ON

  function renderCheck(c: WhatChangedCheck) {
    if (!draft) return null
    const ui = CHECK_UI[c]
    const isOn = draft.checks[c]
    const blocked = !isOn && atCap
    const ignored = draft.ignoredTypes[c] ?? []
    const typeOptions = [...new Set([...typeNames, ...ignored])].map((n) => ({ value: n, label: n }))
    return (
      <FormSection
        key={c}
        id={`wc-${c}`}
        icon={ui.icon}
        color={ui.color}
        title={t(`leader.anomalies.help.checks.${c}.name`, { context: crmCtx })}
        summary={isOn
          ? [summaryFor(CHECK_FIELDS[c]), ignored.length > 0 ? t('admin.what_changed.short_ignored', { n: ignored.length }) : ''].filter(Boolean).join(' · ')
          : t('admin.what_changed.check_off')}
        status={isOn
          ? { kind: 'done', label: t('admin.what_changed.check_on') }
          : null}
        open={sections.isOpen(c)}
        onToggle={() => sections.toggle(c)}
      >
        <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
          {t(`leader.anomalies.help.checks.${c}.body`, { context: crmCtx, weeks: draft.baselineWeeks })}
        </p>
        <button
          type="button"
          role="switch"
          aria-checked={isOn}
          disabled={!editable || blocked}
          title={blocked ? t('admin.what_changed.cap_blocked', { max: MAX_CHECKS_ON }) : undefined}
          onClick={() => setCheck(c, !isOn)}
          className={cn(
            'mb-3 inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60',
            isOn
              ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200'
              : 'border-gray-300 bg-gray-50 text-gray-600 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300',
          )}
        >
          {isOn ? <Power className="h-3.5 w-3.5" /> : <PowerOff className="h-3.5 w-3.5" />}
          {isOn ? t('admin.what_changed.check_running') : t('admin.what_changed.check_stopped')}
        </button>
        {blocked && editable && (
          <p className="-mt-1 mb-3 text-[11px] text-amber-700 dark:text-amber-300">{t('admin.what_changed.cap_blocked', { max: MAX_CHECKS_ON })}</p>
        )}
        {c === 'demo_trouble' && (
          <p className="-mt-1 mb-3 text-[11px] text-gray-500 dark:text-gray-400">{t('admin.what_changed.demos_only')}</p>
        )}
        {c === 'skill_slipped' && (
          <p className="-mt-1 mb-3 text-[11px] text-gray-500 dark:text-gray-400">{t('admin.what_changed.scores_only')}</p>
        )}
        <div className={cn('flex flex-wrap gap-6', !isOn && 'opacity-60')}>
          {CHECK_FIELDS[c].map((f) => numberField(f))}
        </div>
        {TYPE_FILTER_CHECKS.includes(c) && (
          <div className={cn('mt-4 flex flex-col gap-1', !isOn && 'opacity-60')}>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-gray-700 dark:text-gray-300">
              <EyeOff className="h-3.5 w-3.5" />{t('admin.what_changed.ignore_label')}
            </span>
            {editable ? (
              <MultiSelect
                label={t('admin.what_changed.ignore_chip')}
                options={typeOptions}
                selected={ignored}
                onChange={(next) => setIgnored(c, next)}
                placeholder={t('admin.what_changed.ignore_none')}
                className="w-fit"
              />
            ) : (
              <span className="text-xs text-gray-600 dark:text-gray-400">{ignored.length > 0 ? ignored.join(', ') : t('admin.what_changed.ignore_none')}</span>
            )}
            <span className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.what_changed.ignore_hint')}</span>
          </div>
        )}
      </FormSection>
    )
  }

  function setCheck(c: WhatChangedCheck, value: boolean) {
    if (!draft) return
    if (value && !draft.checks[c] && checksOn(draft) >= MAX_CHECKS_ON) return
    setDraft({ ...draft, checks: { ...draft.checks, [c]: value } })
    setNotice(null)
  }

  function setIgnored(c: WhatChangedCheck, names: string[]) {
    if (!draft) return
    const next = { ...draft.ignoredTypes }
    if (names.length > 0) next[c] = names
    else delete next[c]
    setDraft({ ...draft, ignoredTypes: next })
    setNotice(null)
  }

  function chooseMode(next: boolean) {
    if (!teamData) return
    setCustom(next)
    setNotice(null)
    // Starting a team's own copy begins from what it uses now; going back shows the app-wide values.
    setDraft(clone(next ? (teamData.custom ? teamData.settings : teamData.appDefaults) : teamData.appDefaults))
  }

  async function save() {
    if (!draft || problems.length > 0) return
    setBusy(true)
    setError(null)
    setNotice(null)
    if (scope === 'app') {
      const res = await api.put<WhatChangedSettings>('/api/admin/what-changed/settings', draft)
      setBusy(false)
      if (!res.data) { setError(res.error); return }
      setApp(res.data)
      setDraft(clone(res.data))
    } else if (teamId) {
      const url = `/api/admin/teams/${encodeURIComponent(teamId)}/what-changed`
      const res = custom ? await api.put<TeamPayload>(url, draft) : await api.delete<TeamPayload>(url)
      setBusy(false)
      if (!res.data) { setError(res.error); return }
      setTeamData(res.data)
      setApp(res.data.appDefaults)
      setCustom(res.data.custom)
      setDraft(clone(res.data.settings))
    }
    setNotice(t('admin.what_changed.saved'))
  }

  // The window reads back further than archived activities go: those weeks read as empty.
  const windowDays = draft && Number.isFinite(draft.baselineWeeks) ? (draft.baselineWeeks + 1) * 7 : 0
  const archiveShort = archiveDays !== null && windowDays > archiveDays

  function fieldError(f: WhatChangedNumberField): string | null {
    if (!draft || !problems.includes(f)) return null
    const b = WHAT_CHANGED_BOUNDS[f]
    const inRange = Number.isFinite(draft[f]) && draft[f] >= b.min && draft[f] <= b.max
    if (inRange && WEEK_COUNT_FIELDS.includes(f) && draft[f] > draft.baselineWeeks) {
      return t('admin.what_changed.week_cap', { weeks: draft.baselineWeeks })
    }
    return t('admin.what_changed.range', { min: b.min, max: b.max, step: b.step })
  }

  function numberField(f: WhatChangedNumberField) {
    if (!draft) return null
    const b = WHAT_CHANGED_BOUNDS[f]
    const id = `wc-${f}`
    const err = fieldError(f)
    return (
      <div key={f} className="flex flex-col gap-1">
        <FieldLabel htmlFor={id}>{t(`admin.what_changed.fields.${f}`)}</FieldLabel>
        <Input
          id={id}
          type="number"
          inputMode="decimal"
          min={b.min}
          max={b.max}
          step={b.step}
          value={Number.isFinite(draft[f]) ? String(draft[f]) : ''}
          disabled={!editable}
          aria-invalid={!!err}
          onChange={(e) => setField(f, e.target.value)}
          className={cn('w-32', err && 'border-red-400 dark:border-red-600')}
        />
        <span className={cn('text-[11px]', err ? 'text-red-600 dark:text-red-400' : 'text-gray-500 dark:text-gray-400')}>
          {err ?? t('admin.what_changed.limits_hint', { min: b.min, max: b.max, value: DEFAULT_WHAT_CHANGED[f] })}
        </span>
      </div>
    )
  }

  function summaryFor(fields: readonly WhatChangedNumberField[]): string {
    if (!draft) return ''
    return fields.map((f) => t(`admin.what_changed.short.${f}`, { v: Number.isFinite(draft[f]) ? draft[f] : '—' })).join(' · ')
  }

  if (error && !draft) {
    return (
      <p className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
        <AlertTriangle className="h-4 w-4 shrink-0" />{t(error, { defaultValue: t('admin.what_changed.load_failed') })}
      </p>
    )
  }

  return (
    <section className="flex flex-col gap-4">
      <div>
        <div className="mb-2 flex items-center gap-2">
          <Radar className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('admin.what_changed.title')}</h2>
        </div>
        <p className="text-sm text-gray-500 dark:text-gray-400">{t('admin.what_changed.description')}</p>
      </div>

      {teamId && (
        <div role="tablist" aria-label={t('admin.what_changed.scope_label')} className="inline-flex w-fit rounded-lg border border-gray-200 bg-gray-50 p-0.5 dark:border-gray-700 dark:bg-gray-800">
          {(['team', 'app'] as const).map((s) => {
            const Icon = s === 'team' ? Users : Globe2
            return (
              <button
                key={s}
                type="button"
                role="tab"
                aria-selected={scope === s}
                onClick={() => setScope(s)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                  scope === s
                    ? 'bg-white text-gray-900 shadow-sm dark:bg-gray-900 dark:text-gray-100'
                    : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100',
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {s === 'team' ? t('admin.what_changed.scope_team', { team: teamName ?? '' }) : t('admin.what_changed.scope_app')}
              </button>
            )
          })}
        </div>
      )}

      {!draft ? (
        <div className="flex justify-center p-6"><Spinner /></div>
      ) : (
        <>
          {scope === 'app' && (
            <p className="flex items-start gap-2 rounded-md border border-sky-200 bg-sky-50 p-3 text-xs text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{isAppAdmin ? t('admin.what_changed.app_note') : t('admin.what_changed.app_note_readonly')}</span>
            </p>
          )}

          {scope === 'team' && (
            <div className="flex flex-col gap-2 rounded-lg border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900">
              <div role="radiogroup" aria-label={t('admin.what_changed.team_mode_label')} className="flex flex-wrap gap-4">
                {([false, true] as const).map((v) => (
                  <label key={String(v)} className="inline-flex cursor-pointer items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
                    <input
                      type="radio"
                      name="wc-team-mode"
                      checked={custom === v}
                      onChange={() => chooseMode(v)}
                      className="h-4 w-4 accent-indigo-600"
                    />
                    {v ? <SlidersHorizontal className="h-4 w-4 text-gray-500 dark:text-gray-400" /> : <Globe2 className="h-4 w-4 text-gray-500 dark:text-gray-400" />}
                    {v ? t('admin.what_changed.team_mode_custom') : t('admin.what_changed.team_mode_inherit')}
                  </label>
                ))}
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {custom ? t('admin.what_changed.team_custom_note') : t('admin.what_changed.team_inherit_note')}
              </p>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-gray-800 dark:text-gray-200">{t('admin.what_changed.form_title')}</p>
                <span className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
                  atCap
                    ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200'
                    : 'border-gray-200 bg-gray-50 text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300',
                )}>
                  <Power className="h-3 w-3" />{t('admin.what_changed.on_count', { n: onCount, max: MAX_CHECKS_ON })}
                </span>
              </div>
              <button
                type="button"
                onClick={() => sections.setAll(!allOpen)}
                aria-expanded={allOpen}
                className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2 py-1 text-[11px] text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"
              >
                {allOpen ? <ChevronsDownUp className="h-3 w-3" /> : <ChevronsUpDown className="h-3 w-3" />}
                {allOpen ? t('admin.form_sections.collapse_all') : t('admin.form_sections.expand_all')}
              </button>
            </div>
            {atCap && (
              <p role="status" className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {t('admin.what_changed.cap_warning', { max: MAX_CHECKS_ON })}
              </p>
            )}
            <FormSection
              id="wc-general"
              icon={SlidersHorizontal}
              color="indigo"
              title={t('admin.what_changed.general')}
              summary={summaryFor(GENERAL_FIELDS)}
              open={sections.isOpen('general')}
              onToggle={() => sections.toggle('general')}
            >
              <p className="mb-1 text-xs text-gray-500 dark:text-gray-400">{t('admin.what_changed.general_body')}</p>
              <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">{t('admin.what_changed.storage_note')}</p>
              <div className="flex flex-wrap gap-6">{GENERAL_FIELDS.map((f) => numberField(f))}</div>
              {archiveShort && (
                <p role="alert" className="mt-3 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  <Archive className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  {t('admin.what_changed.archive_warning', { days: archiveDays, weeks: draft.baselineWeeks })}
                </p>
              )}
            </FormSection>

            {WHAT_CHANGED_CATEGORIES.map((cat) => {
              const meta = CATEGORY_UI[cat.key]
              const catOn = cat.checks.filter((c) => draft.checks[c]).length
              return (
                <div key={cat.key} role="group" aria-labelledby={`wc-cat-${cat.key}`} className="mt-2 flex flex-col gap-2">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-gray-200 pb-1.5 dark:border-gray-700">
                    <div className="flex items-start gap-2">
                      <meta.icon className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                      <div>
                        <p id={`wc-cat-${cat.key}`} className="text-sm font-semibold text-gray-800 dark:text-gray-200">{t(`admin.what_changed.category.${cat.key}.title`)}</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">{t(`admin.what_changed.category.${cat.key}.body`)}</p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-[11px] font-medium text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300">
                      <Power className="h-3 w-3" />{t('admin.what_changed.category_on', { n: catOn, total: cat.checks.length })}
                    </span>
                  </div>
                  {checksOnFirst(cat.checks, (saved ?? draft).checks).map((c) => renderCheck(c))}
                </div>
              )
            })}
          </div>

          <p className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
            <Info className="h-3.5 w-3.5 shrink-0" />{t('admin.what_changed.severity_fixed')}
          </p>

          {(editable || modeChanged) && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 pt-3 dark:border-gray-700">
              <div className="min-h-[1.25rem] text-xs">
                {problems.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                    <AlertTriangle className="h-3.5 w-3.5" />{t('admin.what_changed.fix_values', { count: problems.length })}
                  </span>
                )}
                {error && (
                  <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                    <CircleSlash className="h-3.5 w-3.5" />{t(error, { defaultValue: t('admin.what_changed.save_failed') })}
                  </span>
                )}
                {notice && !dirty && (
                  <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />{notice}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {editable && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy || same(draft, DEFAULT_WHAT_CHANGED)}
                    onClick={() => { setDraft(clone(DEFAULT_WHAT_CHANGED)); setNotice(null) }}
                  >
                    <RotateCcw className="mr-1 h-4 w-4" />{t('admin.what_changed.reset_defaults')}
                  </Button>
                )}
                <Button type="button" size="sm" disabled={busy || !dirty || problems.length > 0} onClick={save}>
                  {busy ? <Spinner className="mr-1 h-4 w-4" /> : <Save className="mr-1 h-4 w-4" />}{t('admin.what_changed.save')}
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}
