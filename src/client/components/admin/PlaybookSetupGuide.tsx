import { useState, type ComponentType } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, BookOpen, Check, ChevronDown, ChevronRight, ExternalLink, Lock, Package, Sprout } from 'lucide-react'
import { useCurrentUser } from '../../hooks/useCurrentUser.js'
import { Spinner } from '../ui/spinner.js'
import { SingleSelect } from '../ui/single-select.js'
import { cn } from '../../lib/utils.js'
import { canOpenAdminSection, isSectionKey, SECTION_ICONS } from '../../lib/adminSections.js'
import { howToUseHref } from '../../lib/howToUse.js'
import { isPlaybookSection, PLAYBOOK_SECTION_ICONS } from '../../lib/playbookSections.js'
import { THEME_BORDER, THEME_FILL, THEME_TEXT } from '../demos/plan/planUi.js'
import { usePlaybookSetup } from './demoContent/usePlaybookSetup.js'
import {
  setupProgress, setupSteps, walkthroughProductId, type PlaybookSetupStatus, type SetupStep, type SetupTier,
} from '../../../shared/playbookSetup.js'

// Playbooks → Setup Guide (v1.591.0, src/shared/playbookSetup.ts): what to write in Playbooks before a
// demo can be planned and run, with live counts across the whole install. It opens on one product while no
// product is demo ready (a first-time walkthrough), and on the whole install after that; the picker on top
// switches. The product is in the URL (?product=), so the readiness table on Products can link to it.

const CARD = 'rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800'
const PILL = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs'
const PILL_DONE = 'border-emerald-200 bg-emerald-50 font-medium text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
const PILL_WAIT = 'border-amber-200 bg-amber-50 font-medium text-amber-700 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
const PILL_NONE = 'border-gray-200 bg-white text-gray-600 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300'
const INSTALL = 'all'

/** Tiers folded by default: their steps can wait. Starter content opens itself when a list was emptied. */
const FOLDED: readonly SetupTier[] = ['optional', 'starter']

export function PlaybookSetupGuide() {
  const { t } = useTranslation()
  const { status, loading, failed } = usePlaybookSetup()
  const [params, setParams] = useSearchParams()

  if (loading && !status) return <div className="flex justify-center py-8"><Spinner className="h-5 w-5" /></div>
  if (failed || !status) return <p className="text-sm text-red-600 dark:text-red-400">{t('admin.playbook_setup.load_failed')}</p>

  const asked = params.get('product')
  const known = asked !== null && status.products.some((p) => p.id === asked)
  const productId = asked === INSTALL ? null : known ? asked : walkthroughProductId(status)
  const product = productId === null ? null : status.products.find((p) => p.id === productId) ?? null
  const steps = setupSteps(status, productId)
  const progress = setupProgress(steps)
  const choose = (value: string) => setParams((prev) => {
    const next = new URLSearchParams(prev)
    next.set('product', value)
    return next
  }, { replace: true })

  return (
    <div className="flex flex-col gap-3">
      <div className={CARD}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
              {product ? t('admin.playbook_setup.title_product', { name: product.name }) : t('admin.playbook_setup.title_install')}
            </h2>
            <p className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">
              {product ? t('admin.playbook_setup.intro_product') : t('admin.playbook_setup.intro_install')}
            </p>
          </div>
          {status.products.length > 0 && (
            <SingleSelect
              label={t('admin.playbook_setup.view_label')}
              labelIcon={Package}
              value={productId ?? INSTALL}
              onChange={choose}
              options={[
                { value: INSTALL, label: t('admin.playbook_setup.view_install') },
                ...status.products.map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className={cn(PILL, progress.requiredDone === progress.requiredTotal ? PILL_DONE : PILL_WAIT)}>
            {progress.requiredDone === progress.requiredTotal ? <Check className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
            {t('admin.playbook_setup.required_progress', { done: progress.requiredDone, total: progress.requiredTotal })}
          </span>
          <span className="text-xs text-gray-500 dark:text-gray-400">{t('admin.playbook_setup.progress', { done: progress.done, total: progress.total })}</span>
          <Link to={howToUseHref('playbooks')} className={cn('ml-auto inline-flex items-center gap-1 text-xs font-medium hover:underline', THEME_TEXT)}>
            <BookOpen className="h-3.5 w-3.5" />
            {t('admin.playbook_setup.how_to_use')}
          </Link>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700" role="progressbar" aria-valuenow={progress.done} aria-valuemin={0} aria-valuemax={progress.total}>
          <div className={cn('h-full rounded-full', THEME_FILL)} style={{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%` }} />
        </div>
        {status.products.length === 0 && (
          <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">{t('admin.playbook_setup.no_products')}</p>
        )}
      </div>

      {(['admin', 'required', 'recommended', 'optional', 'starter'] as const).map((tier) => (
        <TierCard key={tier} tier={tier} steps={steps.filter((s) => s.tier === tier)} status={status} product={product !== null} />
      ))}
    </div>
  )
}

function TierCard({ tier, steps, status, product }: { tier: SetupTier; steps: SetupStep[]; status: PlaybookSetupStatus; product: boolean }) {
  const { t } = useTranslation()
  const warned = steps.some((s) => s.warn)
  const [open, setOpen] = useState(!FOLDED.includes(tier) || warned)
  const done = steps.filter((s) => s.done).length
  const TierIcon = tier === 'admin' ? Lock : tier === 'starter' ? Sprout : null
  // Numbers run through the Playbooks steps only, in setup order.
  const numbered = tier === 'required' || tier === 'recommended' || tier === 'optional'
  const offset = tier === 'recommended' ? 2 : tier === 'optional' ? 5 : 0
  return (
    <div className={CARD}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center gap-2 text-left">
        {open ? <ChevronDown className="h-4 w-4 text-gray-400" /> : <ChevronRight className="h-4 w-4 text-gray-400" />}
        {TierIcon && <TierIcon className="h-3.5 w-3.5 text-gray-500 dark:text-gray-400" />}
        <span className="text-sm font-semibold text-gray-700 dark:text-gray-200">{t(`admin.playbook_setup.tiers.${tier}`)}</span>
        <span className="ml-auto text-xs text-gray-500 dark:text-gray-400">{t('admin.playbook_setup.tier_done', { done, total: steps.length })}</span>
      </button>
      {open && (
        <ol className="mt-2 divide-y divide-gray-100 dark:divide-gray-700">
          {steps.map((s, i) => <StepRow key={s.key} step={s} number={numbered ? offset + i + 1 : null} status={status} product={product} />)}
        </ol>
      )}
    </div>
  )
}

function StepRow({ step, number, status, product }: { step: SetupStep; number: number | null; status: PlaybookSetupStatus; product: boolean }) {
  const { t } = useTranslation()
  const { user } = useCurrentUser()
  const section = step.target.section
  const Icon: ComponentType<{ className?: string }> = step.target.kind === 'playbooks'
    ? (isPlaybookSection(section) ? PLAYBOOK_SECTION_ICONS[section] : Package)
    : (isSectionKey(section) ? SECTION_ICONS[section] : Lock)
  const canOpen = step.target.kind === 'playbooks' || (isSectionKey(section) && canOpenAdminSection(user, section))
  const href = step.target.kind === 'playbooks' ? `/playbooks?section=${section}` : `/admin?section=${section}`
  const current = step.tier === 'required' && !step.done
  return (
    <li className="grid grid-cols-[28px_minmax(0,1fr)] gap-3 py-3 sm:grid-cols-[28px_minmax(0,1fr)_auto]">
      <span
        className={cn(
          'flex h-6 w-6 items-center justify-center rounded-full border-2 text-xs font-bold',
          step.done ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500'
            : step.warn ? 'border-amber-500 text-amber-600 dark:text-amber-400'
              : current ? cn(THEME_BORDER, THEME_TEXT) : 'border-gray-300 text-gray-500 dark:border-gray-600 dark:text-gray-400',
        )}
      >
        {step.done ? <Check className="h-3.5 w-3.5" /> : step.warn ? <AlertTriangle className="h-3 w-3" /> : number ?? ''}
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100">
            <Icon className="h-4 w-4 shrink-0 text-gray-500 dark:text-gray-400" />
            {t(`admin.playbook_setup.steps.${step.key}.title`)}
          </span>
          <StepPill step={step} status={status} />
        </div>
        <p className="mt-0.5 text-sm text-gray-600 dark:text-gray-300">{t(`admin.playbook_setup.steps.${step.key}.why`)}</p>
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          <span className="font-medium">{t('admin.playbook_setup.used_in')}</span> {t(`admin.playbook_setup.steps.${step.key}.used`)}
        </p>
        {!product && step.missing && step.missing.length > 0 && (
          <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">{t('admin.playbook_setup.missing', { names: step.missing.join(', ') })}</p>
        )}
        {current && <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">{t(`admin.playbook_setup.steps.${step.key}.how`)}</p>}
      </div>
      <div className="col-start-2 sm:col-start-auto">
        {canOpen ? (
          <Link
            to={href}
            className={cn(
              'inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-medium',
              current ? cn(THEME_FILL, 'border-transparent') : 'border-gray-200 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700',
            )}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            {t('admin.playbook_setup.open')}
          </Link>
        ) : !step.done ? (
          <span className="inline-flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400"><Lock className="h-3 w-3" />{t('admin.playbook_setup.ask_admin')}</span>
        ) : null}
      </div>
    </li>
  )
}

function StepPill({ step, status }: { step: SetupStep; status: PlaybookSetupStatus }) {
  const { t } = useTranslation()
  let text: string
  if (step.key === 'demos_on') text = step.done ? t('admin.playbook_setup.pill.on') : t('admin.playbook_setup.pill.off')
  else if (step.key === 'outcomes') text = t('admin.playbook_setup.pill.built_in', { n: step.count })
  else if (step.warn) text = t('admin.playbook_setup.pill.emptied')
  else if (step.of !== undefined) text = t('admin.playbook_setup.pill.of', { done: step.count, total: step.of })
  else if (step.key === 'products') text = step.done ? t('admin.playbook_setup.pill.offered') : t('admin.playbook_setup.pill.not_offered')
  else text = step.count === 0 ? t('admin.playbook_setup.pill.none') : String(step.count)
  const tone = step.done ? PILL_DONE : step.warn || step.tier === 'required' || step.tier === 'admin' ? PILL_WAIT : PILL_NONE
  // The What Came of It figure is the three lists added up; Assessment and Sentiment are what a review needs.
  const title = step.key === 'what_came_of_it'
    ? t('admin.playbook_setup.pill.review_title', { assessment: status.reviewChoices.assessment, sentiment: status.reviewChoices.sentiment })
    : undefined
  return <span className={cn(PILL, tone)} title={title}>{text}</span>
}
