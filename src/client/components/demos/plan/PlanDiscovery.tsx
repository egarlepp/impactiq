import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, ArrowRight, Check, CheckCircle2, Info, MessageCircleQuestion, Plus, X } from 'lucide-react'
import type { DemoDiscoveryQuestion, DiscoveryImpactType } from '../../../../shared/demoContent.js'
import { cn } from '../../../lib/utils.js'
import { Button } from '../../ui/button.js'
import { MUTED_PILL } from '../demoUi.js'
import { AddedByPill, PlanAddQuestion, UnapprovedPill } from './PlanAddQuestion.js'
import { HINT, THEME_BORDER, THEME_FILL, THEME_SOFT, THEME_TEXT } from './planUi.js'

// Quick discovery on Plan a Demo, as DemoIQ asks it: the picked products'
// questions in order, one open at a time. Picking an answer shows what it
// means for the demo ("So: ...") and opens the next unanswered question.
// Clicking the picked answer again clears it. No AI call.
//
// v1.536.0: Add a Question lists the questions other people added for these
// products that are still waiting for approval, and lets the planner write a
// new one (PlanAddQuestion). A question added that way is marked Unapproved
// and can be taken off this demo again. An answer whose question was deleted
// since stays, read only, with the text the demo kept.

export interface PlanDiscoveryAdd {
  teamId: string
  products: readonly { id: string; name: string }[]
  available: readonly DemoDiscoveryQuestion[]
  onAdd: (id: string) => void
  onRemove: (id: string) => void
  onCreated: (question: DemoDiscoveryQuestion) => void
  onDelete: (question: DemoDiscoveryQuestion) => Promise<string | null>
}

export const IMPACT_ICON: Record<DiscoveryImpactType, typeof Info> = { ok: CheckCircle2, warn: AlertTriangle, info: Info }
export const IMPACT_TEXT: Record<DiscoveryImpactType, string> = {
  ok: 'text-emerald-700 dark:text-emerald-300',
  warn: 'text-amber-700 dark:text-amber-300',
  info: 'text-sky-700 dark:text-sky-300',
}

export function PlanDiscovery({ questions, answers, onAnswer, productNames, kept, add }: {
  questions: readonly DemoDiscoveryQuestion[]
  answers: Readonly<Record<string, string>>
  onAnswer: (questionId: string, label: string | null) => void
  productNames: ReadonlyMap<string, string>
  /** Answers whose question was deleted since: the text the demo kept, and the answer. */
  kept: readonly { id: string; question: string; answer: string }[]
  add: PlanDiscoveryAdd
}) {
  const { t } = useTranslation()
  const firstOpen = questions.find((q) => !answers[q.id])?.id ?? null
  const [openId, setOpenId] = useState<string | null>(firstOpen)
  const [adding, setAdding] = useState(false)
  const canAdd = add.products.length > 0
  const manyProducts = new Set(questions.map((q) => q.productId)).size > 1

  function pick(q: DemoDiscoveryQuestion, label: string) {
    const clearing = answers[q.id] === label
    onAnswer(q.id, clearing ? null : label)
    if (clearing) return
    const after = questions.slice(questions.indexOf(q) + 1).concat(questions.slice(0, questions.indexOf(q)))
    setOpenId(after.find((x) => x.id !== q.id && !answers[x.id])?.id ?? null)
  }

  return (
    <div className="flex flex-col gap-2">
    {questions.length === 0 && kept.length === 0 && <p className={HINT}>{t('demos.plan_page.discovery_empty')}</p>}
    <ol className="flex flex-col gap-2">
      {questions.map((q, i) => {
        const answer = answers[q.id] ?? null
        const picked = answer ? q.options.find((o) => o.label === answer) ?? null : null
        const open = openId === q.id
        const showProduct = manyProducts && (i === 0 || questions[i - 1]!.productId !== q.productId)
        const Impact = picked ? IMPACT_ICON[picked.impactType] : null
        return (
          <li key={q.id}>
            {showProduct && <p className="mb-1 mt-1 text-[11px] font-semibold text-gray-500 dark:text-gray-400">{q.productId === null ? t('demos.all_products') : productNames.get(q.productId) ?? ''}</p>}
            <div className={cn('rounded-md border', open ? THEME_BORDER : 'border-gray-200 dark:border-gray-700')}>
              <button type="button" onClick={() => setOpenId(open ? null : q.id)} aria-expanded={open} className="flex w-full items-start gap-2 p-2 text-left">
                <span className={cn('mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold', answer ? THEME_FILL : 'border-2 border-gray-300 text-gray-500 dark:border-gray-600 dark:text-gray-400')}>
                  {answer ? <Check className="h-3 w-3" /> : i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">{q.question}</span>
                  {!open && answer && <span className="mt-0.5 block truncate text-xs text-gray-500 dark:text-gray-400">{answer}</span>}
                  {q.approval?.approved === false && (
                    <span className="mt-1 flex flex-wrap items-center gap-1">
                      <UnapprovedPill />
                      <AddedByPill name={q.approval.createdByName} mine={q.approval.mine} />
                    </span>
                  )}
                </span>
              </button>
              {open && (
                <div className="flex flex-col gap-2 px-2 pb-2 pl-9">
                  {q.hint && (
                    <p className="flex items-start gap-1 text-xs text-gray-500 dark:text-gray-400">
                      <MessageCircleQuestion className="mt-0.5 h-3 w-3 shrink-0" />
                      <span><span className="font-semibold">{t('demos.plan_page.discovery_ask')}</span> {q.hint}</span>
                    </p>
                  )}
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {q.options.map((o) => {
                      const on = answer === o.label
                      return (
                        <button
                          key={o.label}
                          type="button"
                          aria-pressed={on}
                          onClick={() => pick(q, o.label)}
                          className={cn('rounded-md border px-2 py-1.5 text-left text-xs transition-colors', on ? cn(THEME_BORDER, THEME_SOFT, THEME_TEXT, 'font-semibold') : 'border-gray-200 text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-700/50')}
                        >
                          {o.label}
                        </button>
                      )
                    })}
                  </div>
                  {q.approval?.approved === false && (
                    <div>
                      <Button type="button" size="sm" variant="ghost" onClick={() => add.onRemove(q.id)}>
                        <X className="mr-1 h-3.5 w-3.5" />{t('demos.plan_page.add_question_take_off')}
                      </Button>
                    </div>
                  )}
                  {picked && Impact && picked.impactText && (
                    <p className={cn('flex items-start gap-1 text-xs', IMPACT_TEXT[picked.impactType])}>
                      <ArrowRight className="mt-0.5 h-3 w-3 shrink-0" />
                      <span><span className="font-semibold">{t('demos.plan_page.discovery_so')}</span> {picked.impactText}</span>
                    </p>
                  )}
                </div>
              )}
            </div>
          </li>
        )
      })}
    </ol>
    {kept.length > 0 && (
      <ul className="flex flex-col gap-2">
        {kept.map((k) => (
          <li key={k.id} className="flex items-start gap-2 rounded-md border border-gray-200 p-2 dark:border-gray-700">
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">{k.question}</span>
              <span className="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">{k.answer}</span>
              <span className={cn(MUTED_PILL, 'mt-1')}><Info className="h-3 w-3" />{t('demos.plan_page.question_deleted')}</span>
            </span>
            <Button type="button" size="sm" variant="ghost" onClick={() => onAnswer(k.id, null)} title={t('demos.plan_page.question_deleted_clear')} aria-label={t('demos.plan_page.question_deleted_clear')}>
              <X className="h-3.5 w-3.5" />
            </Button>
          </li>
        ))}
      </ul>
    )}
    {canAdd && (adding ? (
      <PlanAddQuestion
        teamId={add.teamId}
        products={add.products}
        available={add.available}
        onAdd={add.onAdd}
        onCreated={add.onCreated}
        onDelete={add.onDelete}
        onClose={() => setAdding(false)}
      />
    ) : (
      <div>
        <Button type="button" size="sm" variant="outline" onClick={() => setAdding(true)}>
          <Plus className="mr-1 h-3.5 w-3.5" />{t('demos.plan_page.add_question')}
          {add.available.length > 0 && <span className={cn(MUTED_PILL, 'ml-1.5')}>{add.available.length}</span>}
        </Button>
      </div>
    ))}
    </div>
  )
}
