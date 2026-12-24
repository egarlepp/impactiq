import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { AlertTriangle, Boxes, Clock, ListChecks, MonitorPlay, Presentation, Tag, Target, UserRound, Users } from 'lucide-react'
import { CardBar } from '../ui/card-bar.js'
import { cn } from '../../lib/utils.js'
import { buttonVariants } from '../ui/button.js'
import { libraryMinutes, libraryTemplateContent, type DemoLibraryProduct } from '../../../shared/demoLibrary.js'
import type { DemoTemplate } from '../../../shared/demoTemplate.js'
import { DemoSheetSections } from './DemoRunSheet.js'
import { CARD, INFO_PILL, MUTED_PILL, ProductIcon, WARN_PILL } from './demoUi.js'
import { LIBRARY_CATEGORY_ICON } from './LibraryNav.js'

// A Demo Template read in the Demo Library (v1.524.0): what it sets on the
// Plan a Demo form, then the full demo of its products that the team has
// published, one after the other. Read only; Plan a Demo opens the form with
// the template applied.

const LABEL = 'flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400'

export function LibraryTemplate({ template, library, onOpenProduct }: {
  template: DemoTemplate
  /** Every published product of the team, whole (never cut down by the search). */
  library: readonly DemoLibraryProduct[]
  onOpenProduct: (id: string) => void
}) {
  const { t } = useTranslation()
  const content = useMemo(() => libraryTemplateContent(template, library), [template, library])
  const ScopeIcon = LIBRARY_CATEGORY_ICON[template.scope]
  const otherOutcome = template.expectedOutcomes.includes('other') ? template.expectedOutcomeOther.trim() : ''

  return (
    <div className="flex w-full flex-col gap-4">
      <section className={CARD}>
        <CardBar className="justify-start gap-2">
          <ScopeIcon className="h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-400" />
          <h2 className="min-w-0 break-words text-lg font-semibold text-gray-900 dark:text-gray-100">{template.name}</h2>
          <span className={INFO_PILL}><ScopeIcon className="h-3 w-3" />{t(`demos.library.category.${template.scope}`)}</span>
          {template.scope === 'team' && template.teamName && <span className={MUTED_PILL}><Users className="h-3 w-3" />{template.teamName}</span>}
          {template.subtypeName && <span className={MUTED_PILL}><Tag className="h-3 w-3" />{template.subtypeName}</span>}
          <span className={MUTED_PILL}><ListChecks className="h-3 w-3" />{t('demos.library.steps_count', { count: content.steps.length })}</span>
          {content.scripted && <span className={INFO_PILL}><MonitorPlay className="h-3 w-3" />{t('demos.script.followed', { count: template.script.length })}</span>}
          <span className={MUTED_PILL}><Clock className="h-3 w-3" />{template.meetingMinutes ? t('demos.minutes', { count: template.meetingMinutes }) : t('demos.minutes', { count: content.products.reduce((n, p) => n + libraryMinutes(p), 0) })}</span>
          <Link to={`/demos/new?template=${encodeURIComponent(template.id)}`} className={cn(buttonVariants({ size: 'sm' }), 'ml-auto')}>
            <Presentation className="h-3.5 w-3.5" />{t('demos.library.template_plan')}
          </Link>
        </CardBar>
        {template.description && <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">{template.description}</p>}

        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <p className={LABEL}><Boxes className="h-3.5 w-3.5" />{t('demos.form.field_products')}</p>
            {content.products.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">{t('demos.library.template_no_products')}</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {content.products.map((p) => (
                  <button key={p.id} type="button" onClick={() => onOpenProduct(p.id)} title={p.tagline || undefined} className={cn(MUTED_PILL, 'hover:border-indigo-300 hover:text-indigo-700 dark:hover:border-indigo-700 dark:hover:text-indigo-300')}>
                    <ProductIcon product={p} />{p.name}
                  </button>
                ))}
              </div>
            )}
            {content.missing.length > 0 && <p className={cn(WARN_PILL, 'self-start whitespace-normal rounded-md')}><AlertTriangle className="h-3 w-3 shrink-0" />{t('demos.templates.skipped', { names: content.missing.join(', ') })}</p>}
          </div>
          {template.roles.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <p className={LABEL}><UserRound className="h-3.5 w-3.5" />{t('demos.form.field_roles')}</p>
              <div className="flex flex-wrap gap-1.5">{template.roles.map((r) => <span key={r} className={MUTED_PILL}>{r}</span>)}</div>
            </div>
          )}
          {(template.expectedOutcomes.length > 0 || template.customOutcomes.length > 0) && (
            <div className="flex flex-col gap-1.5">
              <p className={LABEL}><Target className="h-3.5 w-3.5" />{t('demos.form.field_outcomes')}</p>
              <div className="flex flex-wrap gap-1.5">
                {template.expectedOutcomes.map((k) => <span key={k} className={MUTED_PILL}>{k === 'other' && otherOutcome ? otherOutcome : t(`demos.outcome.${k}`)}</span>)}
                {template.customOutcomes.map((o) => <span key={o.id} className={MUTED_PILL}>{o.label}</span>)}
              </div>
            </div>
          )}
          {template.notes.trim() && (
            <div className="flex flex-col gap-1.5 md:col-span-2">
              <p className={LABEL}>{t('demos.form.field_notes')}</p>
              <p className="whitespace-pre-wrap break-words text-sm text-gray-700 dark:text-gray-200">{template.notes}</p>
            </div>
          )}
        </div>
      </section>
      {content.products.length > 0 && (
        <DemoSheetSections
          key={template.id}
          emptySteps={t('demos.library.no_steps')}
          content={{
            products: content.products,
            useCases: content.useCases,
            steps: content.steps,
            discovery: content.discovery,
            closingQuestions: content.closingQuestions,
            objections: content.objections,
            competitors: content.competitors,
            rescue: content.rescue,
            valueStatements: content.valueStatements,
            stories: content.stories,
            openQuestions: content.openQuestions,
          }}
        />
      )}
    </div>
  )
}
