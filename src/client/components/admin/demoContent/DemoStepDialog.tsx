import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, ListOrdered, MessageSquareText, MousePointerClick, Plus, Save, X } from 'lucide-react'
import { api } from '../../../lib/api.js'
import { Button } from '../../ui/button.js'
import { Dialog } from '../../ui/dialog.js'
import { Input } from '../../ui/input.js'
import { Select } from '../../ui/select.js'
import { Spinner } from '../../ui/spinner.js'
import { Textarea } from '../../ui/textarea.js'
import { ColorPicker } from '../../ui/color-picker.js'
import { DynamicIcon, IconPicker } from '../../ui/icon-picker.js'
import { STEP_ROLES, type StepRole } from '../../../../shared/demoPlan.js'
import {
  DEMO_STEP_CHECK_IN_MAX, DEMO_STEP_DO_ACTION_MAX, DEMO_STEP_DO_DETAIL_MAX, DEMO_STEP_KEY_POINT_MAX,
  DEMO_STEP_LIST_MAX, DEMO_STEP_MAX_MINUTES, DEMO_STEP_TALK_MAX, DEMO_STEP_TITLE_MAX, DEMO_STEP_WHY_MAX, cleanDoSteps, cleanLines,
  isStepRole, type DemoDoStep, type DemoStep,
} from '../../../../shared/demoSteps.js'
import type { DemoUseCase } from '../../../../shared/demoUseCases.js'
import { FieldLabel, FormSaveBar, FormSection, FormSectionsToolbar, useFormSections } from '../FormSection.js'

// The form for one demo step (Playbooks → Use Cases, v1.547.0; the Demo Steps
// page before): what to say, what to do on screen, the points to land and a
// question to check in with, and the use case the step shows.

interface StepForm {
  title: string
  durationMinutes: string
  optional: boolean
  role: StepRole
  talkTrack: string[]
  doSteps: DemoDoStep[]
  keyPoints: string[]
  why: string
  checkIn: string
  icon: string | null
  iconColor: string | null
  /** '' = in no use case. */
  useCaseId: string
}

const EMPTY_FORM: StepForm = {
  title: '', durationMinutes: '5', optional: false, role: 'core', talkTrack: [''], doSteps: [{ action: '', nav: '', tip: '' }],
  keyPoints: [''], why: '', checkIn: '', icon: null, iconColor: null, useCaseId: '',
}

function formOf(step: DemoStep): StepForm {
  return {
    title: step.title,
    durationMinutes: String(step.durationMinutes),
    optional: step.optional,
    role: step.role,
    talkTrack: step.talkTrack.length > 0 ? step.talkTrack : [''],
    doSteps: step.doSteps.length > 0 ? step.doSteps : [{ action: '', nav: '', tip: '' }],
    keyPoints: step.keyPoints.length > 0 ? step.keyPoints : [''],
    why: step.why,
    checkIn: step.checkIn,
    icon: step.icon,
    iconColor: step.iconColor,
    useCaseId: step.useCaseId ?? '',
  }
}

function minutesOf(form: StepForm): number | null {
  if (!/^\d{1,3}$/.test(form.durationMinutes.trim())) return null
  const n = Number(form.durationMinutes.trim())
  return n <= DEMO_STEP_MAX_MINUTES ? n : null
}

/** A list of one-line or multi-line entries with add and remove. */
function LinesEditor({ lines, onChange, maxLength, multiline, addLabel, removeLabel, placeholder }: {
  lines: string[]
  onChange: (next: string[]) => void
  maxLength: number
  multiline?: boolean
  addLabel: string
  removeLabel: string
  placeholder?: string
}) {
  const set = (i: number, v: string) => onChange(lines.map((l, j) => (j === i ? v : l)))
  return (
    <div className="flex flex-col gap-2">
      {lines.map((line, i) => (
        <div key={i} className="flex items-start gap-2">
          <span className="mt-2 w-5 shrink-0 text-right text-[11px] tabular-nums text-gray-400 dark:text-gray-500">{i + 1}</span>
          {multiline
            ? <Textarea rows={2} value={line} maxLength={maxLength} placeholder={placeholder} onChange={(e) => set(i, e.target.value)} />
            : <Input value={line} maxLength={maxLength} placeholder={placeholder} onChange={(e) => set(i, e.target.value)} />}
          <Button
            type="button" size="sm" variant="ghost" title={removeLabel} aria-label={removeLabel}
            onClick={() => onChange(lines.length > 1 ? lines.filter((_, j) => j !== i) : [''])}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      ))}
      {lines.length < DEMO_STEP_LIST_MAX && (
        <div>
          <Button type="button" size="sm" variant="outline" onClick={() => onChange([...lines, ''])}>
            <Plus className="mr-1 h-3.5 w-3.5" />{addLabel}
          </Button>
        </div>
      )}
    </div>
  )
}

export function DemoStepDialog({ open, step, productId, productName, useCases, useCaseRequired = false, defaultUseCaseId, onClose, onSaved }: {
  open: boolean
  /** The step being edited; null adds one. */
  step: DemoStep | null
  productId: string
  productName: string
  /** The product's use cases, to put the step in. */
  useCases: readonly Pick<DemoUseCase, 'id' | 'title'>[]
  /** True for the All products list (v1.585.0): its steps are always in one of its use cases. */
  useCaseRequired?: boolean
  /** The use case a new step starts in. */
  defaultUseCaseId: string | null
  onClose: () => void
  onSaved: (saved: DemoStep, isNew: boolean) => void
}) {
  const { t } = useTranslation()
  const [form, setForm] = useState<StepForm>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const sections = useFormSections('demoStep', { basics: true, say: true, do: true })

  // A fresh form each time the dialog opens.
  const stepId = step?.id ?? null
  useEffect(() => {
    if (!open) return
    setForm(step ? formOf(step) : { ...EMPTY_FORM, useCaseId: defaultUseCaseId ?? '' })
    setFormError(null)
    // `step` is read once when the dialog opens; its id says which one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, stepId, defaultUseCaseId])

  const minutes = minutesOf(form)
  const missing = [
    ...(form.title.trim() ? [] : [t('admin.demo_steps.field_title')]),
    ...(minutes === null ? [t('admin.demo_steps.field_minutes')] : []),
  ]

  async function save() {
    if (minutes === null || !form.title.trim()) return
    setSaving(true)
    setFormError(null)
    const body = {
      title: form.title.trim(),
      durationMinutes: minutes,
      optional: form.optional,
      role: form.role,
      talkTrack: cleanLines(form.talkTrack),
      doSteps: cleanDoSteps(form.doSteps),
      keyPoints: cleanLines(form.keyPoints),
      why: form.why.trim(),
      checkIn: form.checkIn.trim(),
      icon: form.icon,
      iconColor: form.iconColor,
    }
    const useCaseId = form.useCaseId === '' ? null : form.useCaseId
    const res = step === null
      ? await api.post<DemoStep>('/api/playbooks/demo-steps', { productId, useCaseId, ...body })
      // The use case is sent only when it changed: a move puts the step at the end of its new use case.
      : await api.patch<DemoStep>(`/api/playbooks/demo-steps/${step.id}`, useCaseId === step.useCaseId ? body : { ...body, useCaseId })
    setSaving(false)
    if (!res.data) { setFormError(res.error); return }
    onSaved(res.data, step === null)
  }

  return (
    <Dialog
      open={open}
      onClose={() => { if (!saving) onClose() }}
      title={step === null ? t('admin.demo_steps.add_title') : t('admin.demo_steps.edit_title')}
      titleIcon={ListOrdered}
      className="max-w-2xl"
    >
      <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <FormSectionsToolbar title={productName} state={sections} />

        <FormSection
          id="demo-step-basics" icon={ListOrdered} color="indigo" title={t('admin.demo_steps.section_basics')}
          summary={[form.title.trim(), minutes === null ? '' : t('admin.demo_steps.minutes', { count: minutes }), t(`admin.demo_steps.role_${form.role}`)].filter(Boolean).join(' · ')}
          status={missing.length === 0 ? { kind: 'done', label: t('admin.users.sections.required_done') } : { kind: 'missing', label: t('admin.users.sections.required_missing') }}
          open={sections.isOpen('basics') || missing.length > 0} onToggle={() => sections.toggle('basics')}
        >
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <FieldLabel required htmlFor="demo-step-title">{t('admin.demo_steps.field_title')}</FieldLabel>
              <Input id="demo-step-title" value={form.title} maxLength={DEMO_STEP_TITLE_MAX} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={t('admin.demo_steps.field_title_placeholder')} />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <FieldLabel required htmlFor="demo-step-minutes">{t('admin.demo_steps.field_minutes')}</FieldLabel>
                <Input id="demo-step-minutes" type="number" min={0} max={DEMO_STEP_MAX_MINUTES} value={form.durationMinutes} onChange={(e) => setForm({ ...form, durationMinutes: e.target.value })} />
                <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_steps.field_minutes_hint', { max: DEMO_STEP_MAX_MINUTES })}</p>
              </div>
              <div className="flex flex-col gap-1">
                <FieldLabel htmlFor="demo-step-role">{t('admin.demo_steps.field_role')}</FieldLabel>
                <Select id="demo-step-role" value={form.role} onChange={(e) => { if (isStepRole(e.target.value)) setForm({ ...form, role: e.target.value }) }}>
                  {STEP_ROLES.map((r) => <option key={r} value={r}>{t(`admin.demo_steps.role_${r}`)}</option>)}
                </Select>
                <p className="text-[11px] text-gray-500 dark:text-gray-400">{t(`admin.demo_steps.role_${form.role}_hint`)}</p>
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <FieldLabel htmlFor="demo-step-use-case">{t('admin.demo_use_cases.step_use_case')}</FieldLabel>
              <Select id="demo-step-use-case" value={form.useCaseId} onChange={(e) => setForm({ ...form, useCaseId: e.target.value })}>
                {!useCaseRequired && <option value="">{t('admin.demo_use_cases.step_use_case_none')}</option>}
                {useCases.map((u) => <option key={u.id} value={u.id}>{u.title}</option>)}
              </Select>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_use_cases.step_use_case_hint')}</p>
            </div>
            <label className="flex items-start gap-2 text-sm text-gray-800 dark:text-gray-200">
              <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-gray-300 dark:border-gray-600" checked={form.optional} onChange={(e) => setForm({ ...form, optional: e.target.checked })} />
              <span>
                {t('admin.demo_steps.field_optional')}
                <span className="block text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_steps.field_optional_hint')}</span>
              </span>
            </label>
            <div className="flex flex-wrap items-end gap-6">
              <div className="flex flex-col gap-1">
                <FieldLabel optional>{t('admin.demo_steps.field_icon')}</FieldLabel>
                <div className="flex items-center gap-2">
                  <IconPicker value={form.icon} onChange={(icon) => setForm({ ...form, icon })} />
                  {form.icon && (
                    <DynamicIcon
                      name={form.icon}
                      className={`h-5 w-5 ${form.iconColor ? '' : 'text-indigo-600 dark:text-indigo-400'}`}
                      style={form.iconColor ? { color: form.iconColor } : undefined}
                    />
                  )}
                </div>
              </div>
              <ColorPicker
                label={t('admin.demo_steps.field_icon_color')}
                value={form.iconColor}
                onChange={(next) => setForm({ ...form, iconColor: next })}
                onReset={() => setForm({ ...form, iconColor: null })}
              />
            </div>
          </div>
        </FormSection>

        <FormSection
          id="demo-step-say" icon={MessageSquareText} color="teal" title={t('admin.demo_steps.section_say')}
          summary={[
            t('admin.demo_steps.count_talk', { count: cleanLines(form.talkTrack).length }),
            t('admin.demo_steps.count_points', { count: cleanLines(form.keyPoints).length }),
          ].join(' · ')}
          open={sections.isOpen('say')} onToggle={() => sections.toggle('say')}
        >
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <FieldLabel optional htmlFor="demo-step-why">{t('admin.demo_steps.field_why')}</FieldLabel>
              <Textarea id="demo-step-why" rows={2} value={form.why} maxLength={DEMO_STEP_WHY_MAX} onChange={(e) => setForm({ ...form, why: e.target.value })} />
              <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_steps.field_why_hint')}</p>
            </div>
            <div className="flex flex-col gap-1">
              <FieldLabel optional>{t('admin.demo_steps.field_talk_track')}</FieldLabel>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_steps.field_talk_track_hint')}</p>
              <LinesEditor
                multiline lines={form.talkTrack} maxLength={DEMO_STEP_TALK_MAX}
                onChange={(talkTrack) => setForm({ ...form, talkTrack })}
                addLabel={t('admin.demo_steps.add_talk')} removeLabel={t('admin.demo_steps.remove_line')}
              />
            </div>
            <div className="flex flex-col gap-1">
              <FieldLabel optional>{t('admin.demo_steps.field_key_points')}</FieldLabel>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_steps.field_key_points_hint')}</p>
              <LinesEditor
                lines={form.keyPoints} maxLength={DEMO_STEP_KEY_POINT_MAX}
                onChange={(keyPoints) => setForm({ ...form, keyPoints })}
                addLabel={t('admin.demo_steps.add_point')} removeLabel={t('admin.demo_steps.remove_line')}
              />
            </div>
            <div className="flex flex-col gap-1">
              <FieldLabel optional htmlFor="demo-step-check-in">{t('admin.demo_steps.field_check_in')}</FieldLabel>
              <Input id="demo-step-check-in" value={form.checkIn} maxLength={DEMO_STEP_CHECK_IN_MAX} onChange={(e) => setForm({ ...form, checkIn: e.target.value })} placeholder={t('admin.demo_steps.field_check_in_placeholder')} />
              <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_steps.field_check_in_hint')}</p>
            </div>
          </div>
        </FormSection>

        <FormSection
          id="demo-step-do" icon={MousePointerClick} color="violet" title={t('admin.demo_steps.section_do')}
          summary={t('admin.demo_steps.count_do', { count: cleanDoSteps(form.doSteps).length })}
          open={sections.isOpen('do')} onToggle={() => sections.toggle('do')}
        >
          <div className="flex flex-col gap-3">
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_steps.field_do_hint')}</p>
            {form.doSteps.map((d, i) => {
              const set = (patch: Partial<DemoDoStep>) => setForm({ ...form, doSteps: form.doSteps.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
              return (
                <div key={i} className="flex items-start gap-2 rounded-md border border-gray-200 p-2 dark:border-gray-700">
                  <span className="mt-2 w-5 shrink-0 text-right text-[11px] tabular-nums text-gray-400 dark:text-gray-500">{i + 1}</span>
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <Input value={d.action} maxLength={DEMO_STEP_DO_ACTION_MAX} onChange={(e) => set({ action: e.target.value })} placeholder={t('admin.demo_steps.do_action_placeholder')} aria-label={t('admin.demo_steps.do_action')} />
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <Input value={d.nav} maxLength={DEMO_STEP_DO_DETAIL_MAX} onChange={(e) => set({ nav: e.target.value })} placeholder={t('admin.demo_steps.do_nav_placeholder')} aria-label={t('admin.demo_steps.do_nav')} />
                      <Input value={d.tip} maxLength={DEMO_STEP_DO_DETAIL_MAX} onChange={(e) => set({ tip: e.target.value })} placeholder={t('admin.demo_steps.do_tip_placeholder')} aria-label={t('admin.demo_steps.do_tip')} />
                    </div>
                  </div>
                  <Button
                    type="button" size="sm" variant="ghost" title={t('admin.demo_steps.remove_line')} aria-label={t('admin.demo_steps.remove_line')}
                    onClick={() => setForm({ ...form, doSteps: form.doSteps.length > 1 ? form.doSteps.filter((_, j) => j !== i) : [{ action: '', nav: '', tip: '' }] })}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )
            })}
            {form.doSteps.length < DEMO_STEP_LIST_MAX && (
              <div>
                <Button type="button" size="sm" variant="outline" onClick={() => setForm({ ...form, doSteps: [...form.doSteps, { action: '', nav: '', tip: '' }] })}>
                  <Plus className="mr-1 h-3.5 w-3.5" />{t('admin.demo_steps.add_do')}
                </Button>
              </div>
            )}
          </div>
        </FormSection>

        {formError && (
          <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{t(formError, { defaultValue: formError })}</span>
          </div>
        )}

        <FormSaveBar missing={missing}>
          <Button type="button" size="sm" variant="outline" onClick={onClose} disabled={saving}>
            <X className="mr-1 h-3.5 w-3.5" />{t('common.cancel')}
          </Button>
          <Button type="submit" size="sm" disabled={saving || missing.length > 0}>
            {saving ? <Spinner className="mr-1 h-3 w-3" /> : <Save className="mr-1 h-3.5 w-3.5" />}
            {t('common.save')}
          </Button>
        </FormSaveBar>
      </form>
    </Dialog>
  )
}
