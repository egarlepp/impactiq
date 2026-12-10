import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, AlertTriangle, CheckCircle2, Heading, Info, ListChecks, ListPlus, MessageCircleQuestion, MessagesSquare, Plus, Save, X } from 'lucide-react'
import { Button } from '../ui/button.js'
import { Dialog } from '../ui/dialog.js'
import { Input } from '../ui/input.js'
import { Select } from '../ui/select.js'
import { Spinner } from '../ui/spinner.js'
import { Textarea } from '../ui/textarea.js'
import {
  DEMO_CONTENT_PER_PRODUCT_MAX, DEMO_HINT_MAX, DEMO_QUESTION_MAX, DISCOVERY_IMPACT_TYPES, DISCOVERY_OPTIONS_MAX, DISCOVERY_OPTIONS_MIN,
  DISCOVERY_GROUP_LABEL_MAX, DISCOVERY_KINDS, DISCOVERY_OPTION_IMPACT_MAX, DISCOVERY_OPTION_LABEL_MAX, cleanDiscoveryOptions, discoveryOptionsProblem, isDiscoveryImpactType,
  type DemoDiscoveryQuestion, type DiscoveryImpactType, type DiscoveryKind, type DiscoveryOption,
} from '../../../shared/demoContent.js'
import { FieldLabel, FormSaveBar } from './FormSection.js'
import { MUTED_PILL, PILL, ProductContentShell } from './demoContent/ProductContentShell.js'
import { useProductContent } from './demoContent/useProductContent.js'
import { AskDuringField, AskDuringPills, useAskTargets } from './demoContent/AskDuringField.js'
import { askTargetsInScope, asksInTargets, type QuestionAsk } from '../../../shared/demoQuestionLinks.js'
import { api } from '../../lib/api.js'
import { cn } from '../../lib/utils.js'
import { discoveryStarterItems } from '../../lib/discoveryStarter.js'

// Playbooks → Demo Content → Discovery Questions (docs/demos.md, phase 2). The
// questions a presenter asks before a product's demo. Each has the answers to
// pick from, and each answer says what it means for the demo. v1.541.0: a
// question can also be open-ended (asked aloud, no answers), sit under a
// heading, and be kept for All products; Add Starter Questions fills the All
// products list with a bank of open validation questions.

const IMPACT_ICON: Record<DiscoveryImpactType, typeof Info> = { ok: CheckCircle2, warn: AlertTriangle, info: Info }
const IMPACT_CLASS: Record<DiscoveryImpactType, string> = {
  ok: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
  warn: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
  info: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300',
}

const blankOption = (): DiscoveryOption => ({ label: '', impactType: 'info', impactText: '' })

interface QuestionForm {
  kind: DiscoveryKind
  groupLabel: string
  question: string
  hint: string
  options: DiscoveryOption[]
  askDuring: QuestionAsk[]
}

export function DemoDiscoveryConfig() {
  const { t } = useTranslation()
  const state = useProductContent<DemoDiscoveryQuestion>('/api/playbooks/demo-discovery-questions', 'discovery')
  // null = closed, 'new' = adding, otherwise the question being edited.
  const [editing, setEditing] = useState<'new' | DemoDiscoveryQuestion | null>(null)
  const [form, setForm] = useState<QuestionForm>({ kind: 'choice', groupLabel: '', question: '', hint: '', options: [], askDuring: [] })
  const [starterBusy, setStarterBusy] = useState(false)
  // What the last Add Starter Questions click did: how many were added (0 = all there already).
  const [starterAdded, setStarterAdded] = useState<number | null>(null)
  const [starterError, setStarterError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  function open(item: 'new' | DemoDiscoveryQuestion) {
    setForm(item === 'new'
      ? { kind: 'choice', groupLabel: '', question: '', hint: '', options: [blankOption(), blankOption()], askDuring: [] }
      : { kind: item.kind, groupLabel: item.groupLabel, question: item.question, hint: item.hint, options: item.options.length > 0 ? item.options : [blankOption(), blankOption()], askDuring: item.askDuring ?? [] })
    setFormError(null)
    setEditing(item)
  }

  // Ask During offers the use cases of the list's own product, or every product's for the All products list.
  const allTargets = useAskTargets()
  const targets = useMemo(() => (allTargets === null ? null : askTargetsInScope(allTargets, { allProducts: state.allProducts, productIds: state.allProducts ? [] : [state.productId] })), [allTargets, state.allProducts, state.productId])

  const isOpen = form.kind === 'open'
  // An open question has no answers to pick from, so nothing to check.
  const cleaned = isOpen ? [] : cleanDiscoveryOptions(form.options)
  const problem = isOpen ? null : discoveryOptionsProblem(cleaned)
  const missing = [
    ...(form.question.trim() ? [] : [t('admin.demo_discovery.field_question')]),
    ...(problem === 'too_few' ? [t('admin.demo_discovery.field_options')] : []),
  ]
  const setOption = (i: number, patch: Partial<DiscoveryOption>) =>
    setForm({ ...form, options: form.options.map((o, j) => (j === i ? { ...o, ...patch } : o)) })

  async function save() {
    if (!editing || !form.question.trim() || problem) return
    setSaving(true)
    setFormError(null)
    const failed = await state.save(editing === 'new' ? null : editing.id, {
      // The type is set when a question is added and does not change afterwards.
      ...(editing === 'new' ? { kind: form.kind } : {}),
      groupLabel: form.groupLabel.trim(), question: form.question.trim(), hint: form.hint.trim(), options: cleaned,
      // Left out while the use cases are still loading, so a quick save never clears the ties.
      ...(targets === null ? {} : { askDuring: asksInTargets(form.askDuring, targets) }),
    })
    setSaving(false)
    if (failed) { setFormError(failed); return }
    setEditing(null)
  }

  async function addStarter() {
    setStarterBusy(true)
    setStarterError(null)
    setStarterAdded(null)
    const before = state.items?.length ?? 0
    const res = await api.post<DemoDiscoveryQuestion[]>('/api/playbooks/demo-discovery-questions/starter', { items: discoveryStarterItems((key) => t(key)) })
    setStarterBusy(false)
    if (!res.data) { setStarterError(res.error ?? 'errors.network'); return }
    state.replace(res.data)
    setStarterAdded(Math.max(0, res.data.length - before))
  }

  return (
    <ProductContentShell
      state={state}
      icon={MessageCircleQuestion}
      description={t('admin.demo_discovery.description')}
      addLabel={t('admin.demo_discovery.add')}
      noProductsText={t('admin.demo_discovery.no_products')}
      emptyText={(name) => t('admin.demo_discovery.empty', { name })}
      emptyHint={t('admin.demo_discovery.empty_hint')}
      max={DEMO_CONTENT_PER_PRODUCT_MAX}
      actions={state.allProducts ? (
        <Button size="sm" variant="outline" onClick={() => { void addStarter() }} disabled={starterBusy || !state.items} title={t('admin.demo_discovery.starter_hint')}>
          {starterBusy ? <Spinner className="mr-1 h-3 w-3" /> : <ListPlus className="mr-1 h-3.5 w-3.5" />}{t('admin.demo_discovery.starter_add')}
        </Button>
      ) : undefined}
      onAdd={() => open('new')}
      onEdit={open}
      deleteConfirm={(item) => t('admin.demo_discovery.delete_confirm', { question: item.question })}
      renderRow={(item) => (
        <>
          <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{item.question}</p>
          {item.hint && <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{item.hint}</p>}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {item.groupLabel && <span className={MUTED_PILL}><Heading className="h-3 w-3" />{item.groupLabel}</span>}
            {item.kind === 'open' && <span className={MUTED_PILL}><MessagesSquare className="h-3 w-3" />{t('admin.demo_discovery.kind_open')}</span>}
            {item.options.map((o) => {
              const ImpactIcon = IMPACT_ICON[o.impactType]
              return (
                <span key={o.label} className={`${PILL} ${IMPACT_CLASS[o.impactType]}`} title={o.impactText || t(`admin.demo_discovery.impact_${o.impactType}`)}>
                  <ImpactIcon className="h-3 w-3" />{o.label}
                </span>
              )
            })}
            {item.kind !== 'open' && item.options.length === 0 && <span className={MUTED_PILL}><ListChecks className="h-3 w-3" />{t('admin.demo_discovery.no_options')}</span>}
            <AskDuringPills asks={item.askDuring} targets={targets} />
          </div>
        </>
      )}
    >
      {state.allProducts && (starterAdded !== null || starterError) && (
        <p role="status" className={cn('mt-3 flex items-start gap-1.5 text-xs', starterError ? 'text-red-700 dark:text-red-300' : 'text-gray-600 dark:text-gray-300')}>
          {starterError ? <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />}
          {starterError ? t(starterError, { defaultValue: starterError }) : starterAdded === 0 ? t('admin.demo_discovery.starter_none') : t('admin.demo_discovery.starter_added', { count: starterAdded ?? 0 })}
        </p>
      )}
      <Dialog
        open={editing !== null}
        onClose={() => { if (!saving) setEditing(null) }}
        title={editing === 'new' ? t('admin.demo_discovery.add_title') : t('admin.demo_discovery.edit_title')}
        titleIcon={MessageCircleQuestion}
        className="max-w-2xl"
      >
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <p className="text-xs text-gray-500 dark:text-gray-400">{state.allProducts ? t('demos.all_products') : state.product?.name ?? ''}</p>
          <div className="flex flex-col gap-1">
            <FieldLabel htmlFor="demo-discovery-kind">{t('admin.demo_discovery.kind_label')}</FieldLabel>
            <Select id="demo-discovery-kind" value={form.kind} disabled={editing !== 'new'} onChange={(e) => { const k = DISCOVERY_KINDS.find((x) => x === e.target.value); if (k) setForm({ ...form, kind: k }) }}>
              {DISCOVERY_KINDS.map((k) => <option key={k} value={k}>{t(`admin.demo_discovery.kind_${k}`)}</option>)}
            </Select>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{t(`admin.demo_discovery.kind_${form.kind}_hint`)}</p>
          </div>
          <div className="flex flex-col gap-1">
            <FieldLabel required htmlFor="demo-discovery-question">{t('admin.demo_discovery.field_question')}</FieldLabel>
            <Input id="demo-discovery-question" value={form.question} maxLength={DEMO_QUESTION_MAX} onChange={(e) => setForm({ ...form, question: e.target.value })} placeholder={t('admin.demo_discovery.field_question_placeholder')} />
          </div>
          <div className="flex flex-col gap-1">
            <FieldLabel optional htmlFor="demo-discovery-hint">{t('admin.demo_discovery.field_hint')}</FieldLabel>
            <Textarea id="demo-discovery-hint" rows={2} value={form.hint} maxLength={DEMO_HINT_MAX} onChange={(e) => setForm({ ...form, hint: e.target.value })} />
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_discovery.field_hint_hint')}</p>
          </div>

          <div className="flex flex-col gap-1">
            <FieldLabel optional htmlFor="demo-discovery-group">{t('admin.demo_discovery.field_group')}</FieldLabel>
            <Input id="demo-discovery-group" value={form.groupLabel} maxLength={DISCOVERY_GROUP_LABEL_MAX} onChange={(e) => setForm({ ...form, groupLabel: e.target.value })} placeholder={t('admin.demo_discovery.field_group_placeholder')} />
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_discovery.field_group_hint')}</p>
          </div>

          <AskDuringField id="demo-discovery-ask" targets={targets} value={form.askDuring} onChange={(askDuring) => setForm({ ...form, askDuring })} />

          {!isOpen && (
          <div className="flex flex-col gap-2">
            <FieldLabel required>{t('admin.demo_discovery.field_options')}</FieldLabel>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_discovery.field_options_hint', { min: DISCOVERY_OPTIONS_MIN, max: DISCOVERY_OPTIONS_MAX })}</p>
            {form.options.map((o, i) => (
              <div key={i} className="flex items-start gap-2 rounded-md border border-gray-200 p-2 dark:border-gray-700">
                <span className="mt-2 w-5 shrink-0 text-right text-[11px] tabular-nums text-gray-400 dark:text-gray-500">{i + 1}</span>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_11rem]">
                    <Input value={o.label} maxLength={DISCOVERY_OPTION_LABEL_MAX} onChange={(e) => setOption(i, { label: e.target.value })} placeholder={t('admin.demo_discovery.option_label_placeholder')} aria-label={t('admin.demo_discovery.option_label')} />
                    <Select value={o.impactType} aria-label={t('admin.demo_discovery.option_impact_type')} onChange={(e) => { if (isDiscoveryImpactType(e.target.value)) setOption(i, { impactType: e.target.value }) }}>
                      {DISCOVERY_IMPACT_TYPES.map((k) => <option key={k} value={k}>{t(`admin.demo_discovery.impact_${k}`)}</option>)}
                    </Select>
                  </div>
                  <Input value={o.impactText} maxLength={DISCOVERY_OPTION_IMPACT_MAX} onChange={(e) => setOption(i, { impactText: e.target.value })} placeholder={t('admin.demo_discovery.option_impact_placeholder')} aria-label={t('admin.demo_discovery.option_impact')} />
                </div>
                <Button
                  type="button" size="sm" variant="ghost" title={t('admin.demo_steps.remove_line')} aria-label={t('admin.demo_steps.remove_line')}
                  disabled={form.options.length <= DISCOVERY_OPTIONS_MIN}
                  onClick={() => setForm({ ...form, options: form.options.filter((_, j) => j !== i) })}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
            {form.options.length < DISCOVERY_OPTIONS_MAX && (
              <div>
                <Button type="button" size="sm" variant="outline" onClick={() => setForm({ ...form, options: [...form.options, blankOption()] })}>
                  <Plus className="mr-1 h-3.5 w-3.5" />{t('admin.demo_discovery.add_option')}
                </Button>
              </div>
            )}
            {problem === 'duplicate' && (
              <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('admin.demo_discovery.duplicate_options')}
              </p>
            )}
          </div>
          )}

          {formError && (
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t(formError, { defaultValue: formError })}</span>
            </div>
          )}

          <FormSaveBar missing={missing}>
            <Button type="button" size="sm" variant="outline" onClick={() => setEditing(null)} disabled={saving}>
              <X className="mr-1 h-3.5 w-3.5" />{t('common.cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={saving || missing.length > 0 || problem !== null}>
              {saving ? <Spinner className="mr-1 h-3 w-3" /> : <Save className="mr-1 h-3.5 w-3.5" />}
              {t('common.save')}
            </Button>
          </FormSaveBar>
        </form>
      </Dialog>
    </ProductContentShell>
  )
}
