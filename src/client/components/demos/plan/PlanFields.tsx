import { useTranslation } from 'react-i18next'
import { AlertTriangle } from 'lucide-react'
import { MAX_DEMO_PRODUCTS } from '../../../../shared/demoPlan.js'
import {
  DEMO_NOTES_MAX, DEMO_OUTCOME_OTHER_MAX, EXPECTED_OUTCOME_KEYS,
  type DemoNoteRef, type DemoPlanningOptions, type ExpectedOutcomeKey,
} from '../../../../shared/demoRecord.js'
import type { DemoPain } from '../../../../shared/demoContent.js'
import { cn } from '../../../lib/utils.js'
import { FieldLabel } from '../../admin/FormSection.js'
import { Input } from '../../ui/input.js'
import { Select } from '../../ui/select.js'
import { Textarea } from '../../ui/textarea.js'
import { DemoNotePicker } from '../DemoNotePicker.js'
import { MUTED_PILL, ProductIcon, WARN_PILL } from '../demoUi.js'
import { HINT, THEME_BORDER, THEME_SOFT } from './planUi.js'

// The bodies of Plan a Demo's Products, Pain and outcome, and Notes cards.

export const PLAN_CHECK = 'h-4 w-4 rounded border-gray-300 dark:border-gray-600'

type ProductOption = Pick<DemoPlanningOptions['products'][number], 'id' | 'name' | 'icon' | 'iconColor' | 'tagline' | 'steps'> & { gone?: boolean }

export function PlanProducts({ products, picked, onToggle }: {
  products: ProductOption[]
  picked: string[]
  onToggle: (id: string) => void
}) {
  const { t } = useTranslation()
  return (
    <div>
      <p className={cn(HINT, 'mb-2')}>{t('demos.form.field_products_hint', { max: MAX_DEMO_PRODUCTS })}</p>
      {products.length === 0 && <div className={WARN_PILL}><AlertTriangle className="h-3 w-3" />{t('demos.form.no_products')}</div>}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {products.map((p) => {
          const order = picked.indexOf(p.id)
          const on = order >= 0
          const full = !on && picked.length >= MAX_DEMO_PRODUCTS
          const total = p.steps.reduce((n, s) => n + s.durationMinutes, 0)
          return (
            <label key={p.id} className={cn('flex cursor-pointer items-start gap-2 rounded-md border p-2 text-sm', on ? cn(THEME_BORDER, THEME_SOFT) : 'border-gray-200 dark:border-gray-700', full && 'cursor-not-allowed opacity-50')}>
              <input type="checkbox" className={cn(PLAN_CHECK, 'mt-0.5')} checked={on} disabled={full} onChange={() => onToggle(p.id)} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 font-medium text-gray-900 dark:text-gray-100">
                  <ProductIcon product={p} className="h-4 w-4 shrink-0" />
                  <span className="break-words">{p.name}</span>
                  {on && picked.length > 1 && <span className={MUTED_PILL}>{order + 1}</span>}
                </span>
                {p.tagline && <span className="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">{p.tagline}</span>}
                <span className="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">
                  {p.gone ? t('demos.form.product_retired') : t('demos.form.product_steps', { count: p.steps.length, minutes: total })}
                </span>
              </span>
            </label>
          )
        })}
      </div>
    </div>
  )
}

export function PlanGoal({ pains, painId, keptPainLabel, onPain, outcomes, onToggleOutcome, outcomeOther, onOutcomeOther }: {
  pains: DemoPain[]
  painId: string | null
  /** The label of a pain picked earlier and since deleted, kept until another is picked. */
  keptPainLabel: string | null
  onPain: (id: string | null) => void
  outcomes: ExpectedOutcomeKey[]
  onToggleOutcome: (key: ExpectedOutcomeKey) => void
  outcomeOther: string
  onOutcomeOther: (v: string) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-3">
      <div>
        <FieldLabel optional htmlFor="demo-pain">{t('demos.form.field_pain')}</FieldLabel>
        <Select id="demo-pain" className="mt-1" value={painId ?? ''} onChange={(e) => onPain(e.target.value || null)}>
          <option value="">{t('demos.form.pain_none')}</option>
          {keptPainLabel && <option value={painId ?? ''}>{keptPainLabel}</option>}
          {pains.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </Select>
        <p className={cn(HINT, 'mt-1')}>{t('demos.form.field_pain_hint')}</p>
      </div>
      <fieldset>
        <legend className="mb-1"><FieldLabel optional>{t('demos.form.field_outcomes')}</FieldLabel></legend>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
          {EXPECTED_OUTCOME_KEYS.map((key) => (
            <label key={key} className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
              <input type="checkbox" className={PLAN_CHECK} checked={outcomes.includes(key)} onChange={() => onToggleOutcome(key)} />
              {t(`demos.outcome.${key}`)}
            </label>
          ))}
        </div>
        {outcomes.includes('other') && (
          <Input className="mt-2" value={outcomeOther} maxLength={DEMO_OUTCOME_OTHER_MAX} aria-label={t('demos.form.outcome_other')} placeholder={t('demos.form.outcome_other')} onChange={(e) => onOutcomeOther(e.target.value)} />
        )}
      </fieldset>
    </div>
  )
}

export function PlanNotes({ notes, onNotes, noteIds, onNoteIds, attached }: {
  notes: string
  onNotes: (v: string) => void
  noteIds: string[]
  onNoteIds: (ids: string[]) => void
  attached: DemoNoteRef[]
}) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-3">
      <div>
        <FieldLabel optional htmlFor="demo-notes">{t('demos.form.field_notes')}</FieldLabel>
        <Textarea id="demo-notes" className="mt-1" rows={3} value={notes} maxLength={DEMO_NOTES_MAX} placeholder={t('demos.form.field_notes_placeholder')} onChange={(e) => onNotes(e.target.value)} />
      </div>
      <div>
        <FieldLabel optional>{t('demos.notes.field')}</FieldLabel>
        <p className={cn(HINT, 'mb-1.5')}>{t('demos.notes.field_hint')}</p>
        <DemoNotePicker value={noteIds} onChange={onNoteIds} attached={attached} />
      </div>
    </div>
  )
}
