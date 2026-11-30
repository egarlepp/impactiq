import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useParams } from 'react-router-dom'
import { AlertCircle, Presentation } from 'lucide-react'
import { PageHeader } from '../components/ui/page-header.js'
import { Spinner } from '../components/ui/spinner.js'
import { api } from '../lib/api.js'
import { useTeam } from '../hooks/useTeam.js'
import { useCurrentUser } from '../hooks/useCurrentUser.js'
import { useDemosEnabled, useDemosSettled } from '../store/demos.js'
import { DemoList } from '../components/demos/DemoList.js'
import { DemoPlanForm } from '../components/demos/DemoPlanForm.js'
import { DemoRunSheet } from '../components/demos/DemoRunSheet.js'
import { ERROR_BOX } from '../components/demos/demoUi.js'
import type { DemoDetail } from '../../shared/demoRecord.js'

// Demos (docs/demos.md, phase 3): the demos a person planned, Plan a Demo, and
// each demo's run sheet. One page for /demos, /demos/new, /demos/:id and
// /demos/:id/edit. Hidden, and bounced to Activities, while Demos is off.

export type DemosView = 'list' | 'new' | 'sheet' | 'edit'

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

export default function Demos({ view }: { view: DemosView }) {
  const { t } = useTranslation()
  const enabled = useDemosEnabled()
  const settled = useDemosSettled()
  const { id } = useParams()
  const { active } = useTeam()
  const { user } = useCurrentUser()
  const { demo, error } = useDemo(view === 'sheet' || view === 'edit' ? id : undefined)

  if (settled && !enabled) return <Navigate to="/" replace />

  // A new demo is planned for the team picked in the sidebar; under All Teams, for the person's default team.
  const teamId = active && !active.isAll ? active.id : user?.defaultTeamId ?? user?.memberships[0]?.teamId ?? null
  const subtitle = view === 'new' ? t('demos.subtitle_new') : view === 'edit' ? t('demos.subtitle_edit') : view === 'sheet' ? t('demos.subtitle_sheet') : t('demos.subtitle')

  let body: React.ReactNode
  if (!settled) body = <div className="flex justify-center p-10"><Spinner /></div>
  else if (view === 'list') body = <DemoList />
  else if (view === 'new') {
    body = teamId
      ? <DemoPlanForm key={teamId} teamId={teamId} />
      : <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t('demos.no_team')}</span></div>
  } else if (error) body = <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error === 'errors.not_found' ? 'demos.not_found' : error, { defaultValue: error })}</span></div>
  else if (!demo) body = <div className="flex justify-center p-10"><Spinner /></div>
  else if (view === 'edit') body = demo.isOwner && demo.status === 'planned' ? <DemoPlanForm teamId={demo.teamId} demo={demo} /> : <Navigate to={`/demos/${demo.id}`} replace />
  else body = <DemoRunSheet demo={demo} />

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <PageHeader icon={Presentation} title={t('nav.demos')} subtitle={subtitle} />
      <div className="relative flex-1 overflow-y-auto bg-gray-100 p-4 md:p-6 dark:bg-gray-900 print:bg-white print:p-0">{body}</div>
    </div>
  )
}
