import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { AlertCircle, Presentation } from 'lucide-react'
import { PageHeader } from '../components/ui/page-header.js'
import { Spinner } from '../components/ui/spinner.js'
import { api } from '../lib/api.js'
import { cn } from '../lib/utils.js'
import { useTeam } from '../hooks/useTeam.js'
import { useCurrentUser } from '../hooks/useCurrentUser.js'
import { isRunPopOut } from '../../shared/demoRunWindow.js'
import { useDemosEnabled, useDemosSettled } from '../store/demos.js'
import { DemoPlanForm } from '../components/demos/DemoPlanForm.js'
import { DemoWorkspace } from '../components/demos/DemoWorkspace.js'
import { DemoRunner } from '../components/demos/DemoRunner.js'
import { ERROR_BOX } from '../components/demos/demoUi.js'
import type { DemoActivityLink, DemoDetail } from '../../shared/demoRecord.js'
import { isDemoMeetingPrefill, readMeetingContext, type DemoMeetingPrefill } from '../../shared/demoMeeting.js'

// Demos (docs/demos.md, phase 3): the three-pane workspace (the demos, the
// chosen demo in tabs, what it is for) and Plan a Demo. One page for /demos,
// /demos/new, /demos/:id, /demos/:id/edit and /demos/:id/run (the presenter view, phase 4). Hidden, and bounced to Activities, while Demos is off.

export type DemosView = 'list' | 'new' | 'sheet' | 'edit' | 'run'

function useDemo(id: string | undefined): { demo: DemoDetail | null; error: string | null } {
  const [demo, setDemo] = useState<DemoDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!id) return
    let cancelled = false
    setDemo(null)
    setError(null)
    void api.get<DemoDetail>(`/api/demos/${encodeURIComponent(id)}`).then((res) => {
      if (cancelled) return
      if (res.data) setDemo(res.data)
      else setError(res.error ?? 'errors.network')
    })
    return () => { cancelled = true }
  }, [id])
  return { demo, error }
}

/** The activity Plan a Demo was opened from (?activityId=), once loaded. */
function useActivityLink(activityId: string | null): { link: DemoActivityLink | null; error: string | null } {
  const [link, setLink] = useState<DemoActivityLink | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!activityId) return
    let cancelled = false
    setLink(null)
    setError(null)
    void api.get<DemoActivityLink>(`/api/demos/activity/${encodeURIComponent(activityId)}`).then((res) => {
      if (cancelled) return
      if (res.data) setLink(res.data)
      else setError(res.error ?? 'errors.network')
    })
    return () => { cancelled = true }
  }, [activityId])
  return { link, error }
}

export default function Demos({ view }: { view: DemosView }) {
  const { t } = useTranslation()
  const enabled = useDemosEnabled()
  const settled = useDemosSettled()
  const { id } = useParams()
  const { active } = useTeam()
  const { user } = useCurrentUser()
  const { demo, error } = useDemo(view === 'edit' ? id : undefined)
  const [search] = useSearchParams()
  const activityId = view === 'new' && enabled ? search.get('activityId') : null
  const { link, error: linkError } = useActivityLink(activityId)
  // Opened from a suggested meeting on the Activities page: the meeting and its team come in the router's state.
  const location = useLocation()
  const handed = view === 'new' && !activityId ? (location.state as { meeting?: unknown; teamId?: unknown } | null) : null
  const fromMeeting = useMemo((): DemoMeetingPrefill | undefined => {
    if (!handed || !isDemoMeetingPrefill(handed.meeting)) return undefined
    // What the card showed is re-checked field by field; anything off is dropped.
    const { context, ...meeting } = handed.meeting
    const checked = readMeetingContext(context)
    return checked ? { ...meeting, context: checked } : meeting
  }, [handed])
  const meetingTeamId = fromMeeting && typeof handed?.teamId === 'string' ? handed.teamId : null
  // Opened from a template in the Demo Library: the form starts with it applied.
  const templateId = view === 'new' && !activityId ? search.get('template') : null

  // The presenter view in its own window shows the demo alone, with no page header.
  const ownWindow = view === 'run' && isRunPopOut(search)

  if (settled && !enabled) return <Navigate to="/" replace />
  // The list and a demo share one three-pane workspace, which scrolls each pane by itself.
  const workspace = view === 'list' || view === 'sheet'

  // A new demo is planned for the team picked in the sidebar; under All Teams, for the person's default team.
  const teamId = meetingTeamId ?? (active && !active.isAll ? active.id : user?.defaultTeamId ?? user?.memberships[0]?.teamId ?? null)
  const subtitle = view === 'new' ? t('demos.subtitle_new') : view === 'edit' ? t('demos.subtitle_edit') : view === 'run' ? t('demos.run.subtitle') : t('demos.subtitle')

  let body: React.ReactNode
  if (!settled) body = <div className="flex justify-center p-10"><Spinner /></div>
  else if (workspace) body = <DemoWorkspace selectedId={view === 'sheet' ? id ?? null : null} />
  else if (view === 'run') body = id ? <DemoRunner key={id} demoId={id} /> : <Navigate to="/demos" replace />
  else if (view === 'new' && activityId) {
    // Planned from an activity: its team, name, time and length. An activity that already has a demo opens that demo.
    if (linkError) body = <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(linkError === 'errors.not_found' ? 'demos.activity.not_found' : linkError, { defaultValue: linkError })}</span></div>
    else if (!link) body = <div className="flex justify-center p-10"><Spinner /></div>
    else if (link.demoId) body = <Navigate to={`/demos/${link.demoId}`} replace />
    else body = <DemoPlanForm key={link.activityId} teamId={link.teamId} activity={link} />
  } else if (view === 'new') {
    body = teamId
      ? <DemoPlanForm key={`${teamId}:${fromMeeting?.id ?? ''}:${templateId ?? ''}`} teamId={teamId} templateId={templateId} {...(fromMeeting ? { fromMeeting } : {})} />
      : <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t('demos.no_team')}</span></div>
  } else if (error) body = <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error === 'errors.not_found' ? 'demos.not_found' : error, { defaultValue: error })}</span></div>
  else if (!demo) body = <div className="flex justify-center p-10"><Spinner /></div>
  else body = demo.isOwner && demo.status === 'planned' ? <DemoPlanForm teamId={demo.teamId} demo={demo} /> : <Navigate to={`/demos/${demo.id}`} replace />

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {!ownWindow && <PageHeader icon={Presentation} title={t('nav.demos')} subtitle={subtitle} />}
      <div className={cn('relative flex-1 overflow-y-auto bg-gray-100 dark:bg-gray-900 print:bg-white print:p-0', workspace ? 'p-3 md:overflow-hidden md:p-4 print:overflow-visible!' : 'p-4 md:p-6')}>{body}</div>
    </div>
  )
}
