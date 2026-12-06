import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, ListChecks, Plus, Save, Swords, X } from 'lucide-react'
import { Button } from '../ui/button.js'
import { Dialog } from '../ui/dialog.js'
import { Input } from '../ui/input.js'
import { Spinner } from '../ui/spinner.js'
import { Textarea } from '../ui/textarea.js'
import {
  COMPETITOR_NAME_MAX, COMPETITOR_POINTS_MAX, COMPETITOR_POINT_DETAIL_MAX, COMPETITOR_POINT_HEADLINE_MAX, DEMO_CONTENT_PER_PRODUCT_MAX,
  cleanCompetitorPoints, type CompetitorPoint, type DemoCompetitorCard,
} from '../../../shared/demoContent.js'
import { FieldLabel, FormSaveBar } from './FormSection.js'
import { MUTED_PILL, ProductContentShell } from './demoContent/ProductContentShell.js'
import { useProductContent } from './demoContent/useProductContent.js'

// Playbooks → Demo Content → Competitor Cards (docs/demos.md, phase 2). One card
// per competitor of a product: the points a presenter makes when that
// competitor comes up.

const blankPoint = (): CompetitorPoint => ({ headline: '', detail: '' })

export function DemoCompetitorsConfig() {
  const { t } = useTranslation()
  const state = useProductContent<DemoCompetitorCard>('/api/playbooks/demo-competitor-cards', 'competitors')
  // null = closed, 'new' = adding, otherwise the card being edited.
  const [editing, setEditing] = useState<'new' | DemoCompetitorCard | null>(null)
  const [competitor, setCompetitor] = useState('')
  const [points, setPoints] = useState<CompetitorPoint[]>([])
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  function open(item: 'new' | DemoCompetitorCard) {
    setCompetitor(item === 'new' ? '' : item.competitor)
    setPoints(item === 'new' || item.points.length === 0 ? [blankPoint()] : item.points)
    setFormError(null)
    setEditing(item)
  }

  const missing = competitor.trim() ? [] : [t('admin.demo_competitors.field_competitor')]
  const setPoint = (i: number, patch: Partial<CompetitorPoint>) => setPoints(points.map((p, j) => (j === i ? { ...p, ...patch } : p)))

  async function save() {
    if (!editing || missing.length > 0) return
    setSaving(true)
    setFormError(null)
    const failed = await state.save(editing === 'new' ? null : editing.id, { competitor: competitor.trim(), points: cleanCompetitorPoints(points) })
    setSaving(false)
    if (failed) { setFormError(failed); return }
    setEditing(null)
  }

  return (
    <ProductContentShell
      state={state}
      icon={Swords}
      title={t('admin.demo_competitors.title')}
      description={t('admin.demo_competitors.description')}
      addLabel={t('admin.demo_competitors.add')}
      noProductsText={t('admin.demo_competitors.no_products')}
      emptyText={(name) => t('admin.demo_competitors.empty', { name })}
      emptyHint={t('admin.demo_competitors.empty_hint')}
      max={DEMO_CONTENT_PER_PRODUCT_MAX}
      onAdd={() => open('new')}
      onEdit={open}
      deleteConfirm={(item) => t('admin.demo_competitors.delete_confirm', { competitor: item.competitor })}
      renderRow={(item) => (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{item.competitor}</span>
            <span className={MUTED_PILL}><ListChecks className="h-3 w-3" />{t('admin.demo_competitors.count_points', { count: item.points.length })}</span>
          </div>
          {item.points.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-gray-600 dark:text-gray-300">
              {item.points.slice(0, 3).map((p) => <li key={p.headline}>{p.headline}</li>)}
              {item.points.length > 3 && <li className="list-none text-gray-500 dark:text-gray-400">{t('admin.demo_competitors.more_points', { count: item.points.length - 3 })}</li>}
            </ul>
          )}
        </>
      )}
    >
      <Dialog
        open={editing !== null}
        onClose={() => { if (!saving) setEditing(null) }}
        title={editing === 'new' ? t('admin.demo_competitors.add_title') : t('admin.demo_competitors.edit_title')}
        titleIcon={Swords}
        className="max-w-2xl"
      >
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <p className="text-xs text-gray-500 dark:text-gray-400">{state.allProducts ? t('demos.all_products') : state.product?.name ?? ''}</p>
          <div className="flex flex-col gap-1">
            <FieldLabel required htmlFor="demo-competitor-name">{t('admin.demo_competitors.field_competitor')}</FieldLabel>
            <Input id="demo-competitor-name" value={competitor} maxLength={COMPETITOR_NAME_MAX} onChange={(e) => setCompetitor(e.target.value)} placeholder={t('admin.demo_competitors.field_competitor_placeholder')} />
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_competitors.field_competitor_hint')}</p>
          </div>

          <div className="flex flex-col gap-2">
            <FieldLabel optional>{t('admin.demo_competitors.field_points')}</FieldLabel>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_competitors.field_points_hint')}</p>
            {points.map((p, i) => (
              <div key={i} className="flex items-start gap-2 rounded-md border border-gray-200 p-2 dark:border-gray-700">
                <span className="mt-2 w-5 shrink-0 text-right text-[11px] tabular-nums text-gray-400 dark:text-gray-500">{i + 1}</span>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <Input value={p.headline} maxLength={COMPETITOR_POINT_HEADLINE_MAX} onChange={(e) => setPoint(i, { headline: e.target.value })} placeholder={t('admin.demo_competitors.point_headline_placeholder')} aria-label={t('admin.demo_competitors.point_headline')} />
                  <Textarea rows={2} value={p.detail} maxLength={COMPETITOR_POINT_DETAIL_MAX} onChange={(e) => setPoint(i, { detail: e.target.value })} placeholder={t('admin.demo_competitors.point_detail_placeholder')} aria-label={t('admin.demo_competitors.point_detail')} />
                </div>
                <Button
                  type="button" size="sm" variant="ghost" title={t('admin.demo_steps.remove_line')} aria-label={t('admin.demo_steps.remove_line')}
                  onClick={() => setPoints(points.length > 1 ? points.filter((_, j) => j !== i) : [blankPoint()])}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
            {points.length < COMPETITOR_POINTS_MAX && (
              <div>
                <Button type="button" size="sm" variant="outline" onClick={() => setPoints([...points, blankPoint()])}>
                  <Plus className="mr-1 h-3.5 w-3.5" />{t('admin.demo_competitors.add_point')}
                </Button>
              </div>
            )}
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
