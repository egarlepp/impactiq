import { useTranslation } from 'react-i18next'
import { Building2, CalendarClock, CalendarDays, CheckCircle2, Clock, Lock, NotebookText, Package, Send, TrendingUp, User, UserCheck, Users } from 'lucide-react'
import type { DemoActivityDetails } from '../../../../shared/demoPlanPage.js'
import { cn } from '../../../lib/utils.js'
import { useCrmLabelContext } from '../../../store/crmProvider.js'
import { CARD, MUTED_PILL, OK_PILL } from '../demoUi.js'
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

export function PlanActivityPanel({ title, details, kind = 'activity' }: {
  title: string
  details: DemoActivityDetails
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
  return (
    <section className={cn(CARD, 'flex flex-col gap-3 p-0')}>
      <div className="flex gap-3 border-b border-gray-200 p-3 dark:border-gray-700">
        <div className="flex w-20 shrink-0 flex-col items-center rounded-md bg-gray-50 py-1.5 text-center dark:bg-gray-900">
          <span className="text-sm font-bold text-gray-900 dark:text-gray-100">{time(start)}</span>
          <span className="text-[10px] text-gray-500 dark:text-gray-400">{t('demos.plan_page.activity_to', { time: time(end) })}</span>
          <span className="mt-1 text-[10px] font-medium text-gray-600 dark:text-gray-300">{t('demos.plan_page.activity_hours', { hours: details.effortHours })}</span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold tracking-wide text-gray-500 dark:text-gray-400">{t(meeting ? 'demos.plan_page.meeting_heading' : 'demos.plan_page.activity_heading')}</p>
          <p className="break-words text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</p>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
            <CalendarDays className="h-3 w-3" />{start.toLocaleDateString(i18n.language, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {details.typeName && (
              <span className={MUTED_PILL}>
                <span className="h-2 w-2 rounded-full bg-gray-400" style={details.typeColor ? { backgroundColor: details.typeColor } : undefined} aria-hidden="true" />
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
      </div>

      <div className="flex flex-col gap-1.5 px-3">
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

      <div className="mx-3 rounded-md border border-gray-200 p-2 dark:border-gray-700">
        <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-gray-700 dark:text-gray-300">
          <Users className="h-3.5 w-3.5" />{t('demos.plan_page.activity_attendees', { count: details.invitees.length })}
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
        <div className="mx-3 mb-3 flex gap-2 rounded-md bg-gray-50 p-2 text-xs text-gray-700 dark:bg-gray-900 dark:text-gray-300">
          <NotebookText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" />
          <p className="line-clamp-6 whitespace-pre-wrap break-words">{details.notes}</p>
        </div>
      )}
      {!details.notes.trim() && <div className="mb-1" />}
      <p className={cn(HINT, 'mx-3 mb-3 -mt-2 flex items-center gap-1')}><CheckCircle2 className="h-3 w-3" />{t(meeting ? 'demos.plan_page.meeting_hint' : 'demos.plan_page.activity_hint')}</p>
    </section>
  )
}
