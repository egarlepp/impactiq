import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { CalendarCheck, CalendarDays, CalendarPlus, Clock, Lock, MonitorPlay, X } from 'lucide-react'
import { MAX_MEETING_MINUTES, MEETING_LENGTH_PRESETS, MIN_MEETING_MINUTES } from '../../../../shared/demoPlan.js'
import { DEMO_TITLE_MAX, groupDemoSubtypes, type DemoSubtypeOption } from '../../../../shared/demoRecord.js'
import { groupMeetingsByDay, type DemoMeetingChoice, type DemoMeetingMeta } from '../../../../shared/demoMeeting.js'
import { cn } from '../../../lib/utils.js'
import { useCrmLabelContext } from '../../../store/crmProvider.js'
import { FieldLabel } from '../../admin/FormSection.js'
import { SfSearch, type SfSelection } from '../../salesforce/SfSearch.js'
import { Button } from '../../ui/button.js'
import { Input } from '../../ui/input.js'
import { Select } from '../../ui/select.js'
import { localDay } from '../demoUi.js'
import { PLAN_CHECK } from './PlanFields.js'
import { HINT, THEME_TEXT } from './planUi.js'

// The Meeting card of Plan a Demo: who the demo is for, its Subtype, the
// Outlook meeting and its time and length. Planned from an activity, the
// meeting is shown by name (it is the activity's own) and the company comes
// from the activity's CRM record. Otherwise the company can be found with the
// same CRM search as Log Activity, and the demo can go on one of the
// presenter's own meetings or ask for a calendar block.

const LINK = 'font-medium text-[var(--color-primary-light,#2563eb)] hover:underline dark:text-[var(--color-primary-dark,#3b82f6)]'

export interface PlanMeetingProps {
  teamId: string
  title: string
  onTitle: (v: string) => void
  /** Planned from an activity: its meeting's subject (null for a private one or none). */
  activityMeeting: { subject: string | null; isPrivate: boolean } | null
  /** The activity has a CRM record, so the company comes from it. */
  activityHasCrm: boolean
  crmPick: SfSelection | null
  onCrmPick: (v: SfSelection | null) => void
  subtypes: DemoSubtypeOption[]
  subtypeValue: string
  subtypeRequired: boolean
  subtypeLocked: boolean
  keptSubtypeName: string | null
  showSubtype: boolean
  onSubtype: (value: string) => void
  meetings: DemoMeetingChoice[] | null
  calendar: DemoMeetingMeta
  meetingId: string | null
  meetingKnown: boolean
  ownDemoId: string | null
  ownMeetingId: string | null
  onMeeting: (id: string) => void
  when: string
  onWhen: (v: string) => void
  minutes: number | null
  onMinutes: (v: number | null) => void
  block: boolean
  onBlock: (v: boolean) => void
}

export function PlanMeetingFields(p: PlanMeetingProps) {
  const { t, i18n } = useTranslation()
  const crmCtx = useCrmLabelContext()
  const fromActivity = p.activityMeeting !== null
  const meetingDays = groupMeetingsByDay((p.meetings ?? []).filter((m) => m.demoId === null || (m.demoId === p.ownDemoId && m.id === p.ownMeetingId)), localDay)
  const meetingLabel = (m: DemoMeetingChoice) => [
    new Date(m.start).toLocaleTimeString(i18n.language, { timeStyle: 'short' }),
    m.subject ?? t('demos.meeting.private'),
    t('demos.minutes', { count: m.minutes }),
  ].join(' · ')
  const canBlock = !!p.when && p.minutes !== null
  const subtypeGroups = groupDemoSubtypes(p.subtypes)

  return (
    <div className="flex flex-col gap-3">
      <div>
        <FieldLabel required htmlFor="demo-title">{t('demos.plan_page.who_label')}</FieldLabel>
        <Input id="demo-title" className="mt-1" value={p.title} maxLength={DEMO_TITLE_MAX} placeholder={t('demos.plan_page.who_placeholder')} onChange={(e) => p.onTitle(e.target.value)} />
        {p.activityHasCrm
          ? <p className={cn(HINT, 'mt-1')}>{t('demos.plan_page.who_from_activity')}</p>
          : (
            <div className="mt-2">
              <p className={cn(HINT, 'mb-1')}>{t('demos.plan_page.who_search', { record: t('sf.opportunity', { context: crmCtx }), account: t('sf.account', { context: crmCtx }) })}</p>
              <SfSearch value={p.crmPick} onChange={p.onCrmPick} teamId={p.teamId} />
            </div>
          )}
      </div>

      {p.showSubtype && (
        <div>
          <FieldLabel required={p.subtypeRequired} htmlFor="demo-subtype"><span className="inline-flex items-center gap-1.5"><MonitorPlay className={cn('h-3.5 w-3.5', THEME_TEXT)} />{t('demos.form.field_subtype')}</span></FieldLabel>
          <Select id="demo-subtype" className="mt-1" disabled={p.subtypeLocked} value={p.subtypeValue} onChange={(e) => p.onSubtype(e.target.value)}>
            <option value="">{t('demos.form.subtype_none')}</option>
            {p.keptSubtypeName && <option value="__kept">{p.subtypeLocked ? p.keptSubtypeName : t('demos.form.subtype_kept', { name: p.keptSubtypeName })}</option>}
            {subtypeGroups.length === 1
              ? subtypeGroups[0]!.subtypes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)
              : subtypeGroups.map((g) => (
                <optgroup key={g.typeId} label={g.typeName}>
                  {g.subtypes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </optgroup>
              ))}
          </Select>
          <p className={cn(HINT, 'mt-1')}>{t(p.subtypeLocked ? 'demos.form.subtype_from_activity' : 'demos.form.field_subtype_hint')}</p>
        </div>
      )}

      {fromActivity && (
        <div>
          <FieldLabel>{t('demos.meeting.field')}</FieldLabel>
          <p className="mt-1 flex items-center gap-2 rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm font-medium text-gray-900 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100">
            {p.activityMeeting?.isPrivate ? <Lock className="h-4 w-4 shrink-0 text-gray-500" /> : <CalendarCheck className={cn('h-4 w-4 shrink-0', THEME_TEXT)} />}
            <span className="min-w-0 break-words">{p.activityMeeting?.isPrivate ? t('demos.meeting.private') : p.activityMeeting?.subject ?? t('demos.plan_page.activity_no_meeting')}</span>
          </p>
          <p className={cn(HINT, 'mt-1')}>{t('demos.plan_page.meeting_from_activity')}</p>
        </div>
      )}

      {!fromActivity && p.meetings !== null && (
        <div>
          <FieldLabel optional htmlFor="demo-meeting">{t('demos.meeting.field')}</FieldLabel>
          {p.calendar.connected ? (
            <>
              <Select id="demo-meeting" className="mt-1" value={p.meetingId ?? ''} onChange={(e) => p.onMeeting(e.target.value)}>
                <option value="">{t('demos.meeting.none')}</option>
                {p.meetingId && !p.meetingKnown && <option value={p.meetingId}>{t('demos.meeting.current')}</option>}
                {meetingDays.map((g) => (
                  <optgroup key={g.day} label={new Date(`${g.day}T12:00:00`).toLocaleDateString(i18n.language, { weekday: 'long', month: 'short', day: 'numeric' })}>
                    {g.meetings.map((m) => <option key={m.id} value={m.id}>{meetingLabel(m)}</option>)}
                  </optgroup>
                ))}
              </Select>
              <p className={cn(HINT, 'mt-1')}>{meetingDays.length === 0 && !p.meetingId ? t('demos.meeting.empty') : t('demos.meeting.hint')}</p>
            </>
          ) : (
            <p className={cn(HINT, 'mt-1')}>{t('demos.meeting.not_connected')} <Link to="/settings" className={LINK}>{t('demos.meeting.open_settings')}</Link></p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <FieldLabel optional htmlFor="demo-when"><span className="inline-flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5" />{t('demos.form.field_when')}</span></FieldLabel>
          <Input id="demo-when" type="datetime-local" className="mt-1" value={p.when} disabled={!!p.meetingId} onChange={(e) => p.onWhen(e.target.value)} />
          <p className={cn(HINT, 'mt-1')}>{p.meetingId ? t('demos.meeting.locked') : t('demos.form.field_when_hint')}</p>
        </div>
        <div>
          <FieldLabel><span className="inline-flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" />{t('demos.form.field_length')}</span></FieldLabel>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {MEETING_LENGTH_PRESETS.map((m) => (
              <Button key={m} type="button" size="sm" variant={p.minutes === m ? 'default' : 'outline'} aria-pressed={p.minutes === m} disabled={!!p.meetingId} onClick={() => p.onMinutes(m)}>
                {t('demos.minutes', { count: m })}
              </Button>
            ))}
            <Button type="button" size="sm" variant={p.minutes === null ? 'default' : 'outline'} aria-pressed={p.minutes === null} disabled={!!p.meetingId} onClick={() => p.onMinutes(null)}>
              <X className="h-3.5 w-3.5" />{t('demos.form.length_none')}
            </Button>
            <Input
              type="number" className="w-20" aria-label={t('demos.form.length_custom')} placeholder={t('demos.form.length_custom')}
              min={MIN_MEETING_MINUTES} max={MAX_MEETING_MINUTES} value={p.minutes ?? ''} disabled={!!p.meetingId}
              onChange={(e) => p.onMinutes(e.target.value === '' ? null : Number(e.target.value))}
            />
          </div>
          <p className={cn(HINT, 'mt-1')}>{t('demos.form.field_length_hint', { min: MIN_MEETING_MINUTES, max: MAX_MEETING_MINUTES })}</p>
        </div>
      </div>

      {!fromActivity && p.meetings !== null && !p.meetingId && p.calendar.connected && (
        <div>
          <label className={cn('flex items-start gap-2 text-sm text-gray-800 dark:text-gray-200', (!canBlock || (!p.calendar.canWrite && !p.block)) && 'opacity-60')}>
            <input type="checkbox" className={cn(PLAN_CHECK, 'mt-0.5')} checked={p.block && canBlock} disabled={!canBlock || (!p.calendar.canWrite && !p.block)} onChange={(e) => p.onBlock(e.target.checked)} />
            <span className="flex items-center gap-1.5"><CalendarPlus className={cn('h-4 w-4 shrink-0', THEME_TEXT)} />{t('demos.meeting.block')}</span>
          </label>
          <p className={cn(HINT, 'mt-1')}>
            {!p.calendar.canWrite && !p.block
              ? <>{t('demos.meeting.block_off')} <Link to="/settings" className={LINK}>{t('demos.meeting.open_settings')}</Link></>
              : canBlock ? t('demos.meeting.block_hint') : t('demos.meeting.block_needs_time')}
          </p>
        </div>
      )}
    </div>
  )
}
