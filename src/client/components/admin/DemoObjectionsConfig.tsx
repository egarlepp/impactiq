import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Save, ShieldQuestion, X } from 'lucide-react'
import { Button } from '../ui/button.js'
import { Dialog } from '../ui/dialog.js'
import { Input } from '../ui/input.js'
import { Spinner } from '../ui/spinner.js'
import { Textarea } from '../ui/textarea.js'
import {
  DEMO_CONTENT_PER_PRODUCT_MAX, DEMO_OBJECTION_ANSWER_MAX, DEMO_QUESTION_MAX, type DemoObjection,
} from '../../../shared/demoContent.js'
import { FieldLabel, FormSaveBar } from './FormSection.js'
import { ProductContentShell } from './demoContent/ProductContentShell.js'
import { useProductContent } from './demoContent/useProductContent.js'

// Playbooks → Demo Content → Objections (docs/demos.md, phase 2). What a buyer
// pushes back with on a product, and the answer a presenter gives.

export function DemoObjectionsConfig() {
  const { t } = useTranslation()
  const state = useProductContent<DemoObjection>('/api/playbooks/demo-objections', 'objections')
  // null = closed, 'new' = adding, otherwise the objection being edited.
  const [editing, setEditing] = useState<'new' | DemoObjection | null>(null)
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  function open(item: 'new' | DemoObjection) {
    setQuestion(item === 'new' ? '' : item.question)
    setAnswer(item === 'new' ? '' : item.answer)
    setFormError(null)
    setEditing(item)
  }

  const missing = [
    ...(question.trim() ? [] : [t('admin.demo_objections.field_question')]),
    ...(answer.trim() ? [] : [t('admin.demo_objections.field_answer')]),
  ]

  async function save() {
    if (!editing || missing.length > 0) return
    setSaving(true)
    setFormError(null)
    const failed = await state.save(editing === 'new' ? null : editing.id, { question: question.trim(), answer: answer.trim() })
    setSaving(false)
    if (failed) { setFormError(failed); return }
    setEditing(null)
  }

  return (
    <ProductContentShell
      state={state}
      icon={ShieldQuestion}
      title={t('admin.demo_objections.title')}
      description={t('admin.demo_objections.description')}
      addLabel={t('admin.demo_objections.add')}
      noProductsText={t('admin.demo_objections.no_products')}
      emptyText={(name) => t('admin.demo_objections.empty', { name })}
      emptyHint={t('admin.demo_objections.empty_hint')}
      max={DEMO_CONTENT_PER_PRODUCT_MAX}
      onAdd={() => open('new')}
      onEdit={open}
      deleteConfirm={(item) => t('admin.demo_objections.delete_confirm', { question: item.question })}
      renderRow={(item) => (
        <>
          <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{item.question}</p>
          <p className="mt-1 line-clamp-3 whitespace-pre-line text-xs text-gray-600 dark:text-gray-300">{item.answer}</p>
        </>
      )}
    >
      <Dialog
        open={editing !== null}
        onClose={() => { if (!saving) setEditing(null) }}
        title={editing === 'new' ? t('admin.demo_objections.add_title') : t('admin.demo_objections.edit_title')}
        titleIcon={ShieldQuestion}
        className="max-w-2xl"
      >
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <p className="text-xs text-gray-500 dark:text-gray-400">{state.allProducts ? t('demos.all_products') : state.product?.name ?? ''}</p>
          <div className="flex flex-col gap-1">
            <FieldLabel required htmlFor="demo-objection-question">{t('admin.demo_objections.field_question')}</FieldLabel>
            <Input id="demo-objection-question" value={question} maxLength={DEMO_QUESTION_MAX} onChange={(e) => setQuestion(e.target.value)} placeholder={t('admin.demo_objections.field_question_placeholder')} />
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_objections.field_question_hint')}</p>
          </div>
          <div className="flex flex-col gap-1">
            <FieldLabel required htmlFor="demo-objection-answer">{t('admin.demo_objections.field_answer')}</FieldLabel>
            <Textarea id="demo-objection-answer" rows={6} value={answer} maxLength={DEMO_OBJECTION_ANSWER_MAX} onChange={(e) => setAnswer(e.target.value)} />
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_objections.field_answer_hint')}</p>
          </div>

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
            <Button type="submit" size="sm" disabled={saving || missing.length > 0}>
              {saving ? <Spinner className="mr-1 h-3 w-3" /> : <Save className="mr-1 h-3.5 w-3.5" />}
              {t('common.save')}
            </Button>
          </FormSaveBar>
        </form>
      </Dialog>
    </ProductContentShell>
  )
}
