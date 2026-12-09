import { useTranslation } from 'react-i18next'
import { Building2, CalendarClock, CalendarDays, CheckCircle2, Clock, Lock, NotebookText, Package, Pencil, Send, TrendingUp, User, UserCheck, Users } from 'lucide-react'
import type { DemoActivityDetails } from '../../../../shared/demoPlanPage.js'
import { cn } from '../../../lib/utils.js'
import { useCrmLabelContext } from '../../../store/crmProvider.js'
import { MUTED_PILL, OK_PILL } from '../demoUi.js'
import { TimeRail } from '../../activities/TimeRail.js'
import { HINT, THEME_TEXT } from './planUi.js'

// The left column of Plan a Demo when it was opened from an activity, or from
// a meeting suggested on the Activities page: what was clicked, with
// everything it holds. Read only; it is changed on the activity or meeting.

function Row({ icon: Icon, label, children }: { icon: typeof User; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 text-xs">
      <Icon className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', THEME_TEXT)} />
      <span className="shrink-0 text-gray-500 dark:text-gray-400">{label}</span>
      <span className="min-w-0 break-words font-medium text-gray-800 dark:text-gray-200">{children}</span>
    </div>
  )
}

export function PlanActivityPanel({ title, details, kind = 'activity', onEdit, action }: {
  title: string
  /** v1.574.0: a small button at the right of the heading (New activity, on a meeting nobody has logged). */
  action?: React.ReactNode
  details: DemoActivityDetails
  /** Opens the activity's edit drawer on this page (v1.539.0); not offered for a meeting nobody has logged. */
  onEdit?: () => void
  /** A suggested meeting nobody has logged yet: no status of its own, and it is changed in Outlook. */
  kind?: 'activity' | 'meeting'
}) {
  const meeting = kind === 'meeting'
  const { t, i18n } = useTranslation()
  const crmCtx = useCrmLabelContext()
  const start = new Date(details.start)
  const end = new Date(details.end)
  const time = (d: Date) => d.toLocaleTimeString(i18n.language, { timeStyle: 'short' })
  const customers = details.invitees.filter((p) => !p.internal)
  const ours = details.invitees.filter((p) => p.internal)
  const crm = details.crm
  // Like the cards on the Activities page: the type color tints the card and
  // draws a left bar, dashed until the activity is approved (submitted) and
  // solid after; the time rail on the left is the same TimeRail.
  const approved = !meeting && details.status === 'submitted'
  const color = details.isPrivateMeeting ? null : details.typeColor
  const cardStyle = color ? { backgroundColor: `${color}${approved ? '14' : '0F'}`, borderLeft: `3px ${approved ? 'solid' : 'dashed'} ${color}` } : undefined
  return (
    <section
      className={cn(
        'flex gap-3 overflow-hidden rounded-lg border bg-white p-3 shadow-sm dark:bg-gray-800',
        approved ? 'border-gray-200 dark:border-gray-700' : 'border-dashed border-gray-300 dark:border-gray-600',
      )}
      style={cardStyle}
    >
      <TimeRail startTime={time(start)} endTime={time(end)} hours={String(details.effortHours)} color={color} />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
      <div>
          <div className="flex items-start justify-between gap-2">
            <p className={cn('text-[10px] font-semibold uppercase tracking-wide', THEME_TEXT)}>{t(meeting ? 'demos.plan_page.meeting_heading' : 'demos.plan_page.activity_heading')}</p>
            {onEdit && !meeting && (
              <button
                type="button"
                onClick={onEdit}
                title={t('demos.plan_page.activity_edit')}
                aria-label={t('demos.plan_page.activity_edit')}
                className={cn('-mr-1 -mt-1 shrink-0 rounded p-1 hover:bg-black/5 dark:hover:bg-white/10', THEME_TEXT)}
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            )}
            {action}
          </div>
          <p className="mt-0.5 break-words text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</p>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
            <CalendarDays className="h-3 w-3" />{start.toLocaleDateString(i18n.language, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {details.typeName && (
              <span
                className={cn(MUTED_PILL, color && 'border-transparent font-semibold text-white dark:text-white')}
                style={color ? { backgroundColor: color, borderColor: color } : undefined}
              >
                {details.typeName}
              </span>
            )}
            {details.subtypeName && <span className={MUTED_PILL}>{details.subtypeName}</span>}
            {meeting
              ? <span className={MUTED_PILL}><CalendarClock className="h-3 w-3" />{t('demos.plan_page.meeting_not_logged')}</span>
              : details.status === 'submitted'
              ? <span className={OK_PILL}><Send className="h-3 w-3" />{t('demos.plan_page.activity_submitted')}</span>
              : <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t('demos.plan_page.activity_draft')}</span>}
          </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <Row icon={CalendarDays} label={t('demos.plan_page.activity_meeting')}>
          {details.isPrivateMeeting
            ? <span className="inline-flex items-center gap-1"><Lock className="h-3 w-3" />{t('demos.meeting.private')}</span>
            : details.meetingSubject ?? t('demos.plan_page.activity_no_meeting')}
        </Row>
        {details.companyName && <Row icon={Building2} label={t('demos.plan_page.activity_company')}>{details.companyName}</Row>}
        {crm?.type === 'Opportunity' && <Row icon={TrendingUp} label={t('sf.opportunity', { context: crmCtx })}>{crm.name}</Row>}
        {crm?.ownerName && <Row icon={UserCheck} label={t('demos.people.rep')}>{crm.ownerName}</Row>}
        {details.meetingOwner && <Row icon={User} label={t('demos.plan_page.activity_owner')}>{details.meetingOwner}</Row>}
        {details.products.length > 0 && <Row icon={Package} label={t('demos.plan_page.activity_products')}>{details.products.map((p) => p.name).join(', ')}</Row>}
      </div>

      <div className="border-t border-gray-200 pt-2 dark:border-gray-700">
        <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-gray-700 dark:text-gray-300">
          <Users className={cn('h-3.5 w-3.5', THEME_TEXT)} />{t('demos.plan_page.activity_attendees', { count: details.invitees.length })}
        </p>
        {details.invitees.length === 0
          ? <p className={HINT}>{t('demos.plan_page.activity_no_attendees')}</p>
          : (
            <p className="text-xs text-gray-700 dark:text-gray-300">
              {customers.map((p) => p.name).join(', ')}
              {customers.length > 0 && ours.length > 0 && <span className="text-gray-400"> · </span>}
              {ours.length > 0 && <span className="text-gray-500 dark:text-gray-400">{ours.map((p) => p.name).join(', ')}</span>}
            </p>
          )}
      </div>

      {details.notes.trim() && (
        <div className="flex gap-2 border-t border-gray-200 pt-2 text-xs text-gray-700 dark:border-gray-700 dark:text-gray-300">
          <NotebookText className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', THEME_TEXT)} />
          <p className="line-clamp-6 whitespace-pre-wrap break-words">{details.notes}</p>
        </div>
      )}
      <p className={cn(HINT, 'flex items-center gap-1')}><CheckCircle2 className="h-3 w-3" />{t(meeting ? 'demos.plan_page.meeting_hint' : 'demos.plan_page.activity_hint')}</p>
      </div>
    </section>
  )
}
