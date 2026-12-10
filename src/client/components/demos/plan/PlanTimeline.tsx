import { useTranslation } from 'react-i18next'
import { Goal, HelpCircle, Star, Timer, X } from 'lucide-react'
import type { CutReason, PlanStepInput } from '../../../../shared/demoPlan.js'
import { timelinePartsFor, type DemoPlanSectionKey, type DemoTimelinePart, type DiscoveryStepFlag } from '../../../../shared/demoPlanPage.js'
import { groupStepsByUseCase, hasNamedGroup, type DemoPlanUseCase } from '../../../../shared/demoUseCases.js'
import { cn } from '../../../lib/utils.js'
import { HINT, THEME_BORDER, THEME_EDGE_BOTTOM, THEME_OUTLINE, THEME_TEXT } from './planUi.js'

// The run timeline under Plan a Demo: the minutes kept for discovery and
// questions, then every step in run order, each as wide as its minutes, and
// the steps cut for time striped at the end. The card open last lights up the
// part of the run it shapes (timelinePartsFor) and dims the rest.
// v1.533.0: a step the Quick discovery answers stress gets a star, one an open
// question still decides a question mark (discoveryStepFlags), and Quick
// discovery lights both up; a step cut for time gets an X.
// v1.534.0: the theme tint with a bottom edge, and the presenters' initials on
// each product's first step and beside its name under the bar.
// v1.567.0: the steps that show one use case sit under its name, so the bar
// reads use case by use case; with no use case named the bar is as it was.

// One tone per product, in the order picked (MAX_DEMO_PRODUCTS is 4).
const PRODUCT_TONES = [
  'bg-indigo-100 dark:bg-indigo-500/20',
  'bg-emerald-100 dark:bg-emerald-500/20',
  'bg-amber-100 dark:bg-amber-500/20',
  'bg-sky-100 dark:bg-sky-500/20',
] as const
export const PRODUCT_SWATCHES = ['bg-indigo-400', 'bg-emerald-400', 'bg-amber-400', 'bg-sky-400'] as const
// The steps of a use case kept for All products (v1.585.0) belong to no product, so they get a tone of their own.
const SHARED_TONE = 'bg-violet-100 dark:bg-violet-500/20'
export const SHARED_SWATCH = 'bg-violet-400'
const STRIPES = 'bg-[repeating-linear-gradient(45deg,rgba(156,163,175,0.3)_0_6px,transparent_6px_12px)]'

/** Someone presenting a product, as the timeline marks them. */
export interface TimelinePresenter {
  key: string
  /** Full name for the tooltip ("You" for the owner). */
  label: string
  initials: string
  partner: boolean
}

function Initials({ people }: { people: readonly TimelinePresenter[] }) {
  if (people.length === 0) return null
  return (
    <span className="flex shrink-0 -space-x-1">
      {people.map((p) => (
        <span key={p.key} title={p.label}
          className={cn('inline-grid h-4 w-4 place-items-center rounded-full text-[8px] font-bold ring-1 ring-white dark:ring-gray-800',
            p.partner ? 'bg-violet-600 text-white dark:bg-violet-500' : 'bg-[var(--color-primary-light,#2563eb)] text-[var(--color-primary-fg-light,#ffffff)] dark:bg-[var(--color-primary-dark,#3b82f6)] dark:text-[var(--color-primary-fg-dark,#ffffff)]')}>
          {p.initials}
        </span>
      ))}
    </span>
  )
}

interface Segment {
  key: string
  label: string
  minutes: number
  part: DemoTimelinePart
  tone: string
  flag: DiscoveryStepFlag | null
  productId: string | null
  /** The use case a kept step shows; never set on the discovery minutes or on a step cut for time. */
  useCaseId: string | null
}

export function PlanTimeline({ plan, productIds, productNames, focus, flags, presenters, useCases, scripted = false }: {
  plan: { steps: PlanStepInput[]; cut: { step: PlanStepInput; reason: CutReason }[]; reserveMinutes: number; plannedMinutes: number; meetingMinutes: number | null }
  productIds: readonly string[]
  productNames: ReadonlyMap<string, string>
  focus: DemoPlanSectionKey | null
  /** Steps the discovery answers stress or still decide, by step id. */
  flags: ReadonlyMap<string, DiscoveryStepFlag>
  /** Who presents each product, by product id. */
  presenters: ReadonlyMap<string, readonly TimelinePresenter[]>
  /** The approved use cases of the products picked. */
  useCases: readonly Pick<DemoPlanUseCase, 'id' | 'title' | 'goal'>[]
  /** The demo has a script (v1.570.0): nothing is cut to fit, so the title says how far over the meeting it runs. */
  scripted?: boolean
}) {
  const { t } = useTranslation()
  const tone = (productId: string | null) => productId === null ? SHARED_TONE : PRODUCT_TONES[Math.max(0, productIds.indexOf(productId)) % PRODUCT_TONES.length]!
  const segments: Segment[] = [
    ...(plan.reserveMinutes > 0 ? [{ key: 'reserve', label: t('demos.plan_page.timeline_discovery'), minutes: plan.reserveMinutes, part: 'discovery' as const, tone: 'bg-gray-100 dark:bg-gray-700/60', flag: null, productId: null, useCaseId: null }] : []),
    ...plan.steps.map((s) => ({ key: s.id, label: s.title, minutes: s.durationMinutes, part: s.role, tone: tone(s.productId), flag: flags.get(s.id) ?? null, productId: s.productId, useCaseId: s.useCaseId ?? null })),
    ...plan.cut.filter((c) => c.reason === 'time').map((c) => ({ key: c.step.id, label: c.step.title, minutes: c.step.durationMinutes, part: 'cut' as const, tone: cn(STRIPES, 'bg-gray-50 dark:bg-gray-900'), flag: null, productId: null, useCaseId: null })),
  ]
  const lit = new Set(timelinePartsFor(focus))
  const groups = groupStepsByUseCase(segments, useCases)
  const named = hasNamedGroup(groups)
  const used = plan.reserveMinutes + plan.plannedMinutes
  // The presenters' initials go on the first step of each product in run order.
  const firstOfProduct = new Set<string>()
  const seenProducts = new Set<string>()
  for (const s of segments) {
    if (s.productId && s.part !== 'cut' && !seenProducts.has(s.productId)) { seenProducts.add(s.productId); firstOfProduct.add(s.key) }
  }
  return (
    <section className={cn('rounded-lg bg-white p-4 shadow-sm dark:bg-gray-800', THEME_OUTLINE, THEME_EDGE_BOTTOM)}>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
          <Timer className={cn('h-4 w-4 shrink-0', THEME_TEXT)} />
          {plan.meetingMinutes !== null
            ? t('demos.plan_page.timeline_title_of', { used, total: plan.meetingMinutes })
            : t('demos.plan_page.timeline_title', { used })}
          {scripted && plan.meetingMinutes !== null && used > plan.meetingMinutes && (
            <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">{t('demos.script.over', { count: used - plan.meetingMinutes })}</span>
          )}
        </h2>
        <span className={HINT}>{t(focus ? `demos.plan_page.timeline_caption_${focus}` : 'demos.plan_page.timeline_caption_all')}</span>
      </div>
      {segments.length === 0
        ? <p className={HINT}>{t('demos.form.plan_empty')}</p>
        : (
          <div className="flex gap-0.5 overflow-hidden">
            {groups.map((g) => (
              // A group is as wide as its steps' minutes together; the run order is the list order.
              <div key={g.steps[0]!.key} className="flex min-w-0 flex-col gap-0.5" style={{ flex: `${g.steps.reduce((n, x) => n + x.minutes, 0)} 1 0` }}>
                {named && (
                  <p
                    title={g.useCase ? [g.useCase.title, g.useCase.goal.trim()].filter(Boolean).join(' · ') : undefined}
                    className={cn('flex h-4 min-w-0 items-center gap-1 px-0.5 text-[10px] font-semibold text-gray-600 dark:text-gray-300', g.useCase && 'border-b-2', g.useCase && THEME_BORDER, focus !== null && 'opacity-60')}
                  >
                    {g.useCase && <><Goal className={cn('h-3 w-3 shrink-0', THEME_TEXT)} aria-label={t('demos.use_case.label')} /><span className="truncate">{g.useCase.title}</span></>}
                  </p>
                )}
                <ol className="flex min-h-[3.5rem] flex-1 gap-0.5 overflow-hidden">
                  {g.steps.map((s) => {
              const on = focus !== null && (lit.has(s.part) || (focus === 'discovery' && s.flag !== null))
              const dim = focus !== null && !on
              return (
                <li
                  key={s.key}
                  title={`${s.label} · ${t('demos.minutes', { count: s.minutes })}`}
                  className={cn(
                    'min-w-0 overflow-hidden rounded-md border-2 px-1.5 py-1 text-[11px] text-gray-800 transition-opacity dark:text-gray-200',
                    s.tone,
                    on ? THEME_BORDER : 'border-transparent',
                    dim && 'opacity-30',
                    s.part === 'cut' && !dim && 'opacity-60',
                  )}
                  // Each step is as wide as its minutes; the run order is the list order.
                  style={{ flex: `${s.minutes} 1 0` }}
                >
                  <span className="flex items-center justify-between gap-1 text-[10px]">
                    <span className="font-bold text-gray-700 dark:text-gray-200">{t('demos.minutes', { count: s.minutes })}</span>
                    {s.part === 'cut' && <X className="h-3 w-3 shrink-0 text-gray-500 dark:text-gray-400" aria-label={t('demos.plan_page.timeline_cut_legend')} />}
                    {s.flag === 'stress' && <Star className={cn('h-3 w-3 shrink-0 fill-current', THEME_TEXT)} aria-label={t('demos.plan_page.timeline_stress_legend')} />}
                    {s.flag === 'decide' && <HelpCircle className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" aria-label={t('demos.plan_page.timeline_decide_legend')} />}
                  </span>
                  <span className="flex min-w-0 items-center gap-1">
                    {firstOfProduct.has(s.key) && s.productId && <Initials people={presenters.get(s.productId) ?? []} />}
                    <span className={cn('block truncate font-medium', s.part === 'cut' && 'line-through')}>{s.label}</span>
                  </span>
                </li>
              )
                  })}
                </ol>
              </div>
            ))}
          </div>
        )}
      {productIds.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-gray-500 dark:text-gray-400">
          {plan.steps.some((s) => s.productId === null) && <span className="flex items-center gap-1"><span className={cn('h-2 w-2 rounded-sm', SHARED_SWATCH)} />{t('demos.all_products')}</span>}
          {productIds.map((id, i) => (
            <span key={id} className="flex items-center gap-1"><span className={cn('h-2 w-2 rounded-sm', PRODUCT_SWATCHES[i % PRODUCT_SWATCHES.length])} />{productNames.get(id) ?? ''}<Initials people={presenters.get(id) ?? []} /></span>
          ))}
          {segments.some((s) => s.flag === 'stress') && <span className="flex items-center gap-1"><Star className={cn('h-3 w-3 fill-current', THEME_TEXT)} />{t('demos.plan_page.timeline_stress_legend')}</span>}
          {segments.some((s) => s.flag === 'decide') && <span className="flex items-center gap-1"><HelpCircle className="h-3 w-3 text-amber-600 dark:text-amber-400" />{t('demos.plan_page.timeline_decide_legend')}</span>}
          {plan.cut.some((c) => c.reason === 'time') && <span className="flex items-center gap-1"><span className={cn('h-2.5 w-4 rounded-sm border border-gray-300 dark:border-gray-600', STRIPES)} /><X className="h-3 w-3" />{t('demos.plan_page.timeline_cut_legend')}</span>}
        </div>
      )}
    </section>
  )
}
