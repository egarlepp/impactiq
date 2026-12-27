import { type ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import {
  ClipboardCheck, FlaskConical, GraduationCap, History, LayoutDashboard, ListChecks, Pencil, Presentation, Printer, Route, StickyNote, Trash2, User,
} from 'lucide-react'
import { Button, buttonVariants } from '../ui/button.js'
import { cn } from '../../lib/utils.js'
import { demoIsRunning } from '../../../shared/demoBoard.js'
import type { DemoDetail } from '../../../shared/demoRecord.js'
import { DemoStartButton } from './DemoStartButton.js'
import { DEMO_TABS, type DemoTab } from './DemoTabs.js'
import { DemoAutoEndedMark, DemoLivePill, DemoStatusPill, DemoTemplateMark, ProductPill } from './demoUi.js'

// The card on top of an open demo (v1.634.0): its name and its tabs on the
// theme's dark color with the world map, so it stands apart from the sections
// below. The open tab takes the page's color and runs into the page. Colors are
// `.demo-head` in index.css, mixed from the theme's primary color.
//
// `dark` is set only on the parts that sit straight on the dark color (the name
// and the buttons). The pills keep their own background, so they follow the
// page's mode.

const TAB_ICON: Record<DemoTab, ComponentType<{ className?: string }>> = {
  overview: LayoutDashboard, runsheet: ListChecks, lifecycle: Route, projects: FlaskConical, history: History, review: ClipboardCheck, coaching: GraduationCap, notes: StickyNote,
}

export interface DemoHeaderProps {
  demo: DemoDetail
  tab: DemoTab
  onTab: (tab: DemoTab) => void
  needsReview: boolean
  showCoaching: boolean
  busy: boolean
  onPrint: () => void
  onDelete: () => void
}

export function DemoHeader({ demo, tab, onTab, needsReview, showCoaching, busy, onPrint, onDelete }: DemoHeaderProps) {
  const { t } = useTranslation()
  return (
    <section className="demo-head @container relative isolate overflow-hidden rounded-t-[10px] px-4 pt-4 print:hidden">
      <div aria-hidden="true" className="demo-head-world pointer-events-none absolute inset-0 -z-10" />
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 basis-60">
          <h2 className="dark flex items-start gap-2.5 text-[22px] font-bold leading-[30px] text-white">
            <Presentation className="mt-[3px] h-6 w-6 shrink-0 text-indigo-400" />
            <span className="min-w-0 break-words">{demo.title}</span>
            <span className="mt-[7px] inline-flex items-center gap-1"><DemoAutoEndedMark demo={demo} className="h-4 w-4" /><DemoTemplateMark demo={demo} className="h-4 w-4" /></span>
          </h2>
          <div className="demo-head-pills mt-2 flex flex-wrap items-center gap-1.5">
            {!demoIsRunning(demo) && <DemoStatusPill demo={demo} />}
            {!demo.isOwner && <span className="inline-flex items-center gap-1 text-xs text-white"><User className="h-3 w-3" />{demo.ownerName}</span>}
            {demo.products.map((p) => <ProductPill key={p.id} product={p} />)}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DemoLivePill demo={demo} large />
          <div className="dark flex flex-wrap items-center gap-2">
            {demo.isOwner && demo.plan.steps.length > 0 && <DemoStartButton demo={demo} />}
            <div className="flex items-center gap-0.5">
              <Button size="sm" variant="ghost" className="w-8 px-0" title={t('demos.sheet.print')} aria-label={t('demos.sheet.print')} onClick={onPrint}><Printer className="h-4 w-4" /></Button>
              {demo.isOwner && demo.status === 'planned' && <Link to={`/demos/${demo.id}/edit`} className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'w-8 px-0')} title={t('common.edit')} aria-label={t('common.edit')}><Pencil className="h-4 w-4" /></Link>}
              {demo.isOwner && <Button size="sm" variant="ghost" className="w-8 px-0" disabled={busy} title={t('common.delete')} aria-label={t('common.delete')} onClick={onDelete}><Trash2 className="h-4 w-4 text-red-600 dark:text-red-300" /></Button>}
            </div>
          </div>
        </div>
      </div>
      <div role="tablist" aria-label={demo.title} className="mt-4 flex gap-0.5 overflow-x-auto [scrollbar-width:none]">
        {DEMO_TABS.filter((key) => key !== 'coaching' || showCoaching).map((key) => {
          const Icon = TAB_ICON[key]
          const label = t(`demos.tabs.${key}`)
          const on = tab === key
          const flag = key === 'review' && needsReview
          return (
            <button
              key={key} type="button" role="tab" aria-selected={on} title={label} onClick={() => onTab(key)}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-t-lg px-1.5 py-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-current @sm:px-2 @lg:px-3',
                on ? 'demo-head-tab font-bold' : 'font-medium text-gray-400 hover:bg-white/10 hover:text-white',
                flag && !on && 'font-bold text-white',
              )}
            >
              <Icon className="h-4 w-4" />
              {/* With no room for every name, only the open tab shows its own; the rest are icons named on hover. */}
              <span className={cn(!on && 'sr-only @min-[62rem]:not-sr-only')}>{label}</span>
              {flag && (
                <>
                  <span className="h-2 w-2 rounded-full bg-rose-500 @min-[62rem]:hidden" aria-hidden="true" />
                  <span className="hidden rounded-full bg-rose-600 px-1.5 text-[11px] font-bold leading-4 text-white @min-[62rem]:inline">{t('demos.tabs.review_to_do')}</span>
                </>
              )}
            </button>
          )
        })}
      </div>
    </section>
  )
}
