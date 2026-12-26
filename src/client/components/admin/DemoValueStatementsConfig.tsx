import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Flame, Gem, Target } from 'lucide-react'
import { api } from '../../lib/api.js'
import { cn } from '../../lib/utils.js'
import { MultiSelect } from '../ui/multi-select.js'
import { Textarea } from '../ui/textarea.js'
import { FieldLabel } from './FormSection.js'
import { MUTED_PILL, PILL } from './demoContent/ProductContentShell.js'
import { ScopedLibraryPage, type ScopedLibraryConfig } from './demoContent/ScopedLibraryPage.js'
import { VALUE_KIND_ICON } from '../demos/DemoRunSheet.js'
import type { DemoOutcome, DemoPain } from '../../../shared/demoContent.js'
import { EXPECTED_OUTCOME_KEYS } from '../../../shared/demoRecord.js'
import { SCRIPT_LIBRARY_MAX, VALUE_KINDS, VALUE_STATEMENT_MAX, type DemoValueStatement, type ValueKind } from '../../../shared/demoScriptLibrary.js'

// Playbooks → Build The Script → Value Statements (v1.543.0, docs/demos.md):
// what the buyer gains, said as a business or a technology statement and tied
// to the pains it answers and the outcomes it serves.

interface Form { statement: string; kind: ValueKind; painIds: string[]; outcomes: string[] }

// Built-in outcomes and added ones share one picker: a built-in key is sent as `key:<key>`.
const KEY = 'key:'
const KIND_PILL: Record<ValueKind, string> = {
  business: `${PILL} border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300`,
  technology: `${PILL} border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300`,
}

export function DemoValueStatementsConfig() {
  const { t } = useTranslation()
  const [pains, setPains] = useState<DemoPain[]>([])
  const [outcomes, setOutcomes] = useState<DemoOutcome[]>([])

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      api.get<DemoPain[]>('/api/playbooks/demo-pains'),
      api.get<DemoOutcome[]>('/api/playbooks/demo-outcomes'),
    ]).then(([p, o]) => {
      if (cancelled) return
      setPains(p.data ?? [])
      setOutcomes(o.data ?? [])
    })
    return () => { cancelled = true }
  }, [])

  const config = useMemo((): ScopedLibraryConfig<DemoValueStatement, Form> => {
    const painLabel = new Map(pains.map((p) => [p.id, p.label]))
    const outcomeLabel = new Map(outcomes.map((o) => [o.id, o.label]))
    return {
      endpoint: '/api/playbooks/demo-value-statements',
      kind: 'value_statements',
      section: 'demo_value_statements',
      icon: Gem,
      i18n: 'admin.demo_value_statements',
      max: SCRIPT_LIBRARY_MAX,
      blank: { statement: '', kind: 'business', painIds: [], outcomes: [] },
      toForm: (item) => ({ statement: item.statement, kind: item.kind, painIds: item.painIds, outcomes: [...item.outcomeKeys.map((k) => `${KEY}${k}`), ...item.outcomeIds] }),
      missing: (form) => (form.statement.trim() ? [] : [t('admin.demo_value_statements.field_statement')]),
      body: (form) => ({
        statement: form.statement.trim(),
        kind: form.kind,
        links: {
          painIds: form.painIds,
          outcomeKeys: form.outcomes.filter((o) => o.startsWith(KEY)).map((o) => o.slice(KEY.length)),
          outcomeIds: form.outcomes.filter((o) => !o.startsWith(KEY)),
        },
      }),
      label: (item) => item.statement,
      sort: (a, b) => VALUE_KINDS.indexOf(a.kind) - VALUE_KINDS.indexOf(b.kind) || a.statement.toLowerCase().localeCompare(b.statement.toLowerCase()),
      renderRow: (item) => <p className="text-sm text-gray-900 dark:text-gray-100">{item.statement}</p>,
      renderPills: (item) => {
        const KindIcon = VALUE_KIND_ICON[item.kind]
        return (
          <>
            <span className={KIND_PILL[item.kind]}><KindIcon className="h-3 w-3" />{t(`demos.value_kind.${item.kind}`)}</span>
            {item.painIds.flatMap((id) => { const l = painLabel.get(id); return l ? [<span key={id} className={MUTED_PILL}><Flame className="h-3 w-3" />{l}</span>] : [] })}
            {item.outcomeKeys.map((k) => <span key={k} className={MUTED_PILL}><Target className="h-3 w-3" />{t(`demos.outcome.${k}`)}</span>)}
            {item.outcomeIds.flatMap((id) => { const l = outcomeLabel.get(id); return l ? [<span key={id} className={MUTED_PILL}><Target className="h-3 w-3" />{l}</span>] : [] })}
          </>
        )
      },
      renderFields: (form, set) => (
        <>
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1"><FieldLabel required>{t('admin.demo_value_statements.field_kind')}</FieldLabel></legend>
            <div className="flex flex-wrap gap-2">
              {VALUE_KINDS.map((kind) => {
                const KindIcon = VALUE_KIND_ICON[kind]
                const on = form.kind === kind
                return (
                  <button
                    key={kind} type="button" aria-pressed={on} onClick={() => set({ kind })}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors',
                      on
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-800 dark:border-indigo-400 dark:bg-indigo-950/50 dark:text-indigo-200'
                        : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800',
                    )}
                  >
                    <KindIcon className="h-3.5 w-3.5" />{t(`demos.value_kind.${kind}`)}
                  </button>
                )
              })}
            </div>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{t(`admin.demo_value_statements.kind_hint_${form.kind}`)}</p>
          </fieldset>
          <div className="flex flex-col gap-1">
            <FieldLabel required htmlFor="demo-value-statement">{t('admin.demo_value_statements.field_statement')}</FieldLabel>
            <Textarea id="demo-value-statement" rows={3} value={form.statement} maxLength={VALUE_STATEMENT_MAX} onChange={(e) => set({ statement: e.target.value })} placeholder={t(`admin.demo_value_statements.placeholder_${form.kind}`)} />
          </div>
          <div className="flex flex-col gap-1">
            <FieldLabel>{t('admin.demo_value_statements.field_links')}</FieldLabel>
            <div className="flex flex-wrap items-center gap-2">
              <MultiSelect
                label={t('admin.sections.demo_pains')} labelIcon={Flame} placeholder={t('admin.demo_value_statements.links_none')}
                options={pains.map((p) => ({ value: p.id, label: p.label }))}
                selected={form.painIds} onChange={(painIds) => set({ painIds })}
              />
              <MultiSelect
                label={t('admin.sections.demo_outcomes')} labelIcon={Target} placeholder={t('admin.demo_value_statements.links_none')}
                options={[
                  ...EXPECTED_OUTCOME_KEYS.filter((k) => k !== 'other').map((k) => ({ value: `${KEY}${k}`, label: t(`demos.outcome.${k}`) })),
                  ...outcomes.map((o) => ({ value: o.id, label: o.label })),
                ]}
                selected={form.outcomes} onChange={(next) => set({ outcomes: next })}
              />
            </div>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_value_statements.links_hint')}</p>
          </div>
        </>
      ),
    }
  }, [t, pains, outcomes])

  return <ScopedLibraryPage config={config} />
}
