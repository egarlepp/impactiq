import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { CalendarCheck, CalendarDays, CalendarPlus, Clock, Lock, MonitorPlay, X } from 'lucide-react'
import { MAX_MEETING_MINUTES, MEETING_LENGTH_PRESETS, MIN_MEETING_MINUTES } from '../../../../shared/demoPlan.js'
import { groupDemoSubtypes, type DemoSubtypeOption } from '../../../../shared/demoRecord.js'
import type { DemoMeetingChoice, DemoMeetingMeta } from '../../../../shared/demoMeeting.js'
import { cn } from '../../../lib/utils.js'
import { FieldLabel } from '../../admin/FormSection.js'
import { Button } from '../../ui/button.js'
import { Input } from '../../ui/input.js'
import { Select } from '../../ui/select.js'
import { PlanMeetingPicker, type PlanMeetingType } from './PlanMeetingPicker.js'
import { PLAN_CHECK } from './PlanFields.js'
import { HINT, THEME_TEXT } from './planUi.js'

// The Meeting card of Plan a Demo: the demo's Subtype, the Outlook meeting
// and its time and length. Planned from an activity, the meeting is shown by
// name (it is the activity's own). Otherwise the demo can go on one of the
// presenter's own meetings of a demo type (PlanMeetingPicker) or ask for a
// calendar block. v1.576.0: who the demo is for is the company in the deal
// bar, so this card no longer asks for it.

const LINK = 'font-medium text-[var(--color-primary-light,#2563eb)] hover:underline dark:text-[var(--color-primary-dark,#3b82f6)]'

export interface PlanMeetingProps {
  /** Planned from an activity: its meeting's subject (null for a private one or none). */
  activityMeeting: { subject: string | null; isPrivate: boolean } | null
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
  /** Each meeting's activity type, by meeting id; only demo types can be picked. */
  meetingTypes: Map<string, PlanMeetingType>
  meetingTypesLoading: boolean
  /** Why the meeting can't be changed right now (a new activity waits to be saved with the demo), as a key. */
  meetingLockedReason: string | null
  /** The time and length come from the linked activity (or the new one), not from here. */
  timeLocked?: boolean
  when: string
  onWhen: (v: string) => void
  minutes: number | null
  onMinutes: (v: number | null) => void
  block: boolean
  onBlock: (v: boolean) => void
}

export function PlanMeetingFields(p: PlanMeetingProps) {
  const { t } = useTranslation()
  const fromActivity = p.activityMeeting !== null
  const listed = (p.meetings ?? []).filter((m) => m.demoId === null || (m.demoId === p.ownDemoId && m.id === p.ownMeetingId))
  const canBlock = !!p.when && p.minutes !== null
  const subtypeGroups = groupDemoSubtypes(p.subtypes)

  return (
    <div className="flex flex-col gap-3">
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
              <PlanMeetingPicker
                meetings={listed} types={p.meetingTypes} typesLoading={p.meetingTypesLoading}
                value={p.meetingId} currentMissing={!!p.meetingId && !p.meetingKnown} allowedId={p.ownMeetingId}
                onPick={p.onMeeting} disabled={!!p.meetingLockedReason}
              />
              <p className={cn(HINT, 'mt-1')}>{p.meetingLockedReason ? t(p.meetingLockedReason) : listed.length === 0 && !p.meetingId ? t('demos.meeting.empty') : t('demos.meeting.hint_demo_types')}</p>
            </>
          ) : (
            <p className={cn(HINT, 'mt-1')}>{t('demos.meeting.not_connected')} <Link to="/settings" className={LINK}>{t('demos.meeting.open_settings')}</Link></p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <FieldLabel optional htmlFor="demo-when"><span className="inline-flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5" />{t('demos.form.field_when')}</span></FieldLabel>
          <Input id="demo-when" type="datetime-local" className="mt-1" value={p.when} disabled={!!p.meetingId || !!p.timeLocked} onChange={(e) => p.onWhen(e.target.value)} />
          <p className={cn(HINT, 'mt-1')}>{p.timeLocked && !p.meetingId ? t('demos.plan_page.time_from_activity') : p.meetingId ? t('demos.meeting.locked') : t('demos.form.field_when_hint')}</p>
        </div>
        <div>
          <FieldLabel><span className="inline-flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" />{t('demos.form.field_length')}</span></FieldLabel>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {MEETING_LENGTH_PRESETS.map((m) => (
              <Button key={m} type="button" size="sm" variant={p.minutes === m ? 'default' : 'outline'} aria-pressed={p.minutes === m} disabled={!!p.meetingId || !!p.timeLocked} onClick={() => p.onMinutes(m)}>
                {t('demos.minutes', { count: m })}
              </Button>
            ))}
            <Button type="button" size="sm" variant={p.minutes === null ? 'default' : 'outline'} aria-pressed={p.minutes === null} disabled={!!p.meetingId || !!p.timeLocked} onClick={() => p.onMinutes(null)}>
              <X className="h-3.5 w-3.5" />{t('demos.form.length_none')}
            </Button>
            <Input
              type="number" className="w-20" aria-label={t('demos.form.length_custom')} placeholder={t('demos.form.length_custom')}
              min={MIN_MEETING_MINUTES} max={MAX_MEETING_MINUTES} value={p.minutes ?? ''} disabled={!!p.meetingId || !!p.timeLocked}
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
