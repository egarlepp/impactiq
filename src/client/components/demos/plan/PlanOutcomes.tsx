import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, Save, Trash2, X } from 'lucide-react'
import { api } from '../../../lib/api.js'
import { DEMO_CUSTOM_OUTCOMES_PER_DEMO_MAX, DEMO_LABEL_MAX, type DemoCustomOutcome, type DemoOutcome } from '../../../../shared/demoContent.js'
import { Button } from '../../ui/button.js'
import { Input } from '../../ui/input.js'
import { AddedByPill, UnapprovedPill } from './PlanAddQuestion.js'
import { HINT } from './planUi.js'

// Plan a Demo → Pain and outcome: the outcomes added in Playbooks → Outcomes
// (v1.537.0), listed under the built-in ones, and a way to add a new one for
// the picked products. One waiting for approval is offered too, marked
// Unapproved. A picked outcome deleted since stays ticked with the wording the
// demo kept, until it is unticked.

const CHECK = 'h-4 w-4 rounded border-gray-300 dark:border-gray-600'

export function PlanOutcomes({ offered, picked, onToggle, teamId, productIds, onCreated, onDeleted }: {
  /** The added outcomes that apply to the picked products. */
  offered: readonly DemoOutcome[]
  picked: readonly DemoCustomOutcome[]
  onToggle: (outcome: DemoCustomOutcome) => void
  teamId: string
  productIds: readonly string[]
  onCreated: (outcome: DemoOutcome) => void
  onDeleted: (id: string) => void
}) {
  const { t } = useTranslation()
  const [adding, setAdding] = useState(false)
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const isPicked = (id: string) => picked.some((p) => p.id === id)
  const kept = picked.filter((p) => !offered.some((o) => o.id === p.id))
  const full = picked.length >= DEMO_CUSTOM_OUTCOMES_PER_DEMO_MAX

  async function add() {
    if (!label.trim() || busy) return
    setBusy(true)
    setError(null)
    const res = await api.post<DemoOutcome>('/api/demos/content/outcomes', { teamId, label: label.trim(), productIds })
    setBusy(false)
    if (!res.data) { setError(res.error ?? 'errors.network'); return }
    onCreated(res.data)
    setLabel('')
    setAdding(false)
  }

  async function remove(outcome: DemoOutcome) {
    setBusy(true)
    setError(null)
    const res = await api.delete<{ id: string }>(`/api/demos/content/outcomes/${outcome.id}`)
    setBusy(false)
    if (!res.data) { setError(res.error ?? 'errors.network'); return }
    onDeleted(outcome.id)
  }

  return (
    <div className="mt-2">
      {(offered.length > 0 || kept.length > 0) && (
        <>
          <p className="mb-1 text-xs font-medium text-gray-600 dark:text-gray-300">{t('demos.plan_page.outcomes_added')}</p>
          <ul className="flex flex-col gap-1">
            {offered.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <label className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
                  <input type="checkbox" className={CHECK} checked={isPicked(o.id)} disabled={full && !isPicked(o.id)} onChange={() => onToggle({ id: o.id, label: o.label })} />
                  {o.label}
                </label>
                {o.approval?.approved === false && (
                  <span className="flex flex-wrap items-center gap-1">
                    <UnapprovedPill />
                    <AddedByPill name={o.approval.createdByName} mine={o.approval.mine} />
                    {o.approval.canDelete && (
                      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void remove(o)} title={t('demos.plan_page.add_outcome_delete')} aria-label={t('demos.plan_page.add_outcome_delete')}>
                        <Trash2 className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                      </Button>
                    )}
                  </span>
                )}
              </li>
            ))}
            {kept.map((o) => (
              <li key={o.id}>
                <label className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
                  <input type="checkbox" className={CHECK} checked onChange={() => onToggle(o)} />
                  {o.label}
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
      {adding ? (
        <div className="mt-2 flex flex-col gap-1.5 rounded-md border border-dashed border-gray-300 p-2 dark:border-gray-600">
          <Input value={label} maxLength={DEMO_LABEL_MAX} autoFocus aria-label={t('demos.plan_page.add_outcome_label')} placeholder={t('demos.plan_page.add_outcome_label')} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void add() } }} />
          <p className={HINT}>{t('demos.plan_page.add_outcome_hint')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" disabled={!label.trim() || busy} onClick={() => void add()}><Save className="mr-1 h-3.5 w-3.5" />{t('demos.plan_page.add_outcome_save')}</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => { setAdding(false); setError(null) }}><X className="mr-1 h-3.5 w-3.5" />{t('demos.plan_page.add_question_close')}</Button>
          </div>
        </div>
      ) : productIds.length > 0 && !full && (
        <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => setAdding(true)}>
          <Plus className="mr-1 h-3.5 w-3.5" />{t('demos.plan_page.add_outcome')}
        </Button>
      )}
      {error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{t(error)}</p>}
    </div>
  )
}
