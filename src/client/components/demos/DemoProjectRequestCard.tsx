import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Building2, CheckCircle2, ExternalLink, FlaskConical, Info, Search, Send, X } from 'lucide-react'
import { api } from '../../lib/api.js'
import { cn } from '../../lib/utils.js'
import { Button } from '../ui/button.js'
import { Input } from '../ui/input.js'
import { Spinner } from '../ui/spinner.js'
import { Textarea } from '../ui/textarea.js'
import type { DemoDetail } from '../../../shared/demoRecord.js'
import {
  PROJECT_REQUEST_ACCOUNT_QUERY_MAX, PROJECT_REQUEST_ACCOUNT_QUERY_MIN, PROJECT_REQUEST_TEXT_MAX, projectRequestProblem,
  type ProjectRequestAccount, type ProjectRequestOptions, type ProjectRequestRef, type ProjectRequestSolution, type ProjectRequestView,
} from '../../../shared/demoProjectRequest.js'
import { CARD, ERROR_BOX, INFO_PILL, OK_PILL, formatDemoTime } from './demoUi.js'
import { BODY, SECTION_TITLE } from './DemoTabs.js'

// A CriteriaIQ project request from a demo's Review tab (v1.514.0,
// src/shared/demoProjectRequest.ts). Shown once CriteriaIQ is connected. The
// owner picks the account and the solutions in CriteriaIQ's own lists, the
// dates and the reasons; CriteriaIQ files it under their email. One per demo.
// Everyone else who can open the demo sees only that a request was made.

const FIELD_LABEL = 'mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300'
const NOTICE = 'flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
const ROW = 'flex w-full items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-sm'
const ROW_OFF = 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800'
const ROW_ON = 'border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-200'

function isoDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function Form({ demo, url, onSent, onCancel }: { demo: DemoDetail; url: string; onSent: (ref: ProjectRequestRef) => void; onCancel: () => void }) {
  const { t } = useTranslation()
  const [query, setQuery] = useState((demo.crm?.accountName ?? '').slice(0, PROJECT_REQUEST_ACCOUNT_QUERY_MAX))
  const [accounts, setAccounts] = useState<ProjectRequestAccount[] | null>(null)
  const [account, setAccount] = useState<ProjectRequestAccount | null>(null)
  const [solutions, setSolutions] = useState<ProjectRequestSolution[] | null>(null)
  const [picked, setPicked] = useState<number[]>([])
  const [startDate, setStartDate] = useState(() => isoDay(new Date()))
  const [endDate, setEndDate] = useState(() => isoDay(new Date(Date.now() + 30 * 86_400_000)))
  const [topReasons, setTopReasons] = useState(demo.outcomeSummary.slice(0, PROJECT_REQUEST_TEXT_MAX))
  const [compellingEvent, setCompellingEvent] = useState('')
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function load(text: string, first: boolean) {
    setLoading(true)
    setError(null)
    const q = text.trim()
    const res = await api.get<ProjectRequestOptions>(`${url}/options${q.length >= PROJECT_REQUEST_ACCOUNT_QUERY_MIN ? `?account=${encodeURIComponent(q)}` : ''}`)
    setLoading(false)
    if (!res.data) { setError(res.error ?? 'errors.network'); return }
    setAccounts(q.length >= PROJECT_REQUEST_ACCOUNT_QUERY_MIN ? res.data.accounts : null)
    setSolutions(res.data.solutions)
    // The solutions the demo's products came from start ticked.
    if (first) setPicked(res.data.solutions.filter((s) => s.onDemo).map((s) => s.id))
    // A single match is the account meant.
    if (first && res.data.accounts.length === 1 && q.length >= PROJECT_REQUEST_ACCOUNT_QUERY_MIN) setAccount(res.data.accounts[0] ?? null)
  }

  // Once, when the form opens: CriteriaIQ's solutions, and the accounts matching the demo's own account name.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(query, true) }, [])

  const input = { accountId: account?.id ?? 0, solutionIds: picked, startDate, endDate, topReasons, compellingEvent }
  const problem = projectRequestProblem(input)

  async function send() {
    if (problem) return
    setBusy(true)
    setError(null)
    const res = await api.post<ProjectRequestRef>(url, input)
    setBusy(false)
    if (!res.data) { setError(res.error ?? 'errors.network'); return }
    onSent(res.data)
  }

  return (
    <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void send() }}>
      <div>
        <label className={FIELD_LABEL} htmlFor="demo-request-account">{t('demos.project_request.account_label')}</label>
        {account ? (
          <div className={cn(ROW, ROW_ON)}>
            <Building2 className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 break-words">{account.name}</span>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAccount(null)} aria-label={t('demos.project_request.account_change')} title={t('demos.project_request.account_change')}>
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id="demo-request-account" className="min-w-0 flex-1 basis-48" value={query} maxLength={PROJECT_REQUEST_ACCOUNT_QUERY_MAX}
                placeholder={t('demos.project_request.account_placeholder')} onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void load(query, false) } }}
              />
              <Button type="button" size="sm" variant="outline" disabled={loading || query.trim().length < PROJECT_REQUEST_ACCOUNT_QUERY_MIN} onClick={() => void load(query, false)}>
                {loading ? <Spinner className="h-3.5 w-3.5" /> : <Search className="h-3.5 w-3.5" />}{t('demos.project_request.account_find')}
              </Button>
            </div>
            {accounts && accounts.length === 0 && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t('demos.project_request.account_none')}</p>}
            {accounts && accounts.length > 0 && (
              <ul className="mt-2 flex max-h-48 flex-col gap-1 overflow-y-auto">
                {accounts.map((a) => (
                  <li key={a.id}>
                    <button type="button" className={cn(ROW, ROW_OFF)} onClick={() => setAccount(a)}>
                      <Building2 className="h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500" /><span className="min-w-0 break-words">{a.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {!accounts && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t('demos.project_request.account_hint')}</p>}
          </>
        )}
      </div>

      <fieldset>
        <legend className={FIELD_LABEL}>{t('demos.project_request.solutions_label')}</legend>
        {solutions === null && loading && <Spinner className="h-4 w-4" />}
        {solutions && solutions.length === 0 && <p className="text-xs text-gray-500 dark:text-gray-400">{t('demos.project_request.solutions_none')}</p>}
        {solutions && solutions.length > 0 && (
          <ul className="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-2">
            {solutions.map((s) => {
              const on = picked.includes(s.id)
              return (
                <li key={s.id}>
                  <label className={cn(ROW, 'cursor-pointer', on ? ROW_ON : ROW_OFF)}>
                    <input
                      type="checkbox" checked={on} className="h-4 w-4 shrink-0 rounded border-gray-300 text-indigo-600 dark:border-gray-600 dark:bg-gray-900"
                      onChange={(e) => setPicked((list) => (e.target.checked ? [...list, s.id] : list.filter((id) => id !== s.id)))}
                    />
                    <span className="min-w-0 flex-1 break-words">{s.name}</span>
                    {s.solutionType && <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">{s.solutionType}</span>}
                  </label>
                </li>
              )
            })}
          </ul>
        )}
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t('demos.project_request.solutions_hint')}</p>
      </fieldset>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={FIELD_LABEL} htmlFor="demo-request-start">{t('demos.project_request.start_label')}</label>
          <Input id="demo-request-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </div>
        <div>
          <label className={FIELD_LABEL} htmlFor="demo-request-end">{t('demos.project_request.end_label')}</label>
          <Input id="demo-request-end" type="date" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} />
        </div>
        <div className="sm:col-span-2">
          <label className={FIELD_LABEL} htmlFor="demo-request-reasons">{t('demos.project_request.reasons_label')}</label>
          <Textarea id="demo-request-reasons" rows={3} value={topReasons} maxLength={PROJECT_REQUEST_TEXT_MAX} placeholder={t('demos.project_request.reasons_placeholder')} onChange={(e) => setTopReasons(e.target.value)} />
        </div>
        <div className="sm:col-span-2">
          <label className={FIELD_LABEL} htmlFor="demo-request-event">{t('demos.project_request.event_label')}</label>
          <Textarea id="demo-request-event" rows={2} value={compellingEvent} maxLength={PROJECT_REQUEST_TEXT_MAX} placeholder={t('demos.project_request.event_placeholder')} onChange={(e) => setCompellingEvent(e.target.value)} />
        </div>
      </div>

      {error && <div className={ERROR_BOX} role="alert"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error)}</span></div>}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={busy || problem !== null}>
          {busy ? <Spinner className="h-3.5 w-3.5" /> : <Send className="h-3.5 w-3.5" />}{t(busy ? 'demos.project_request.sending' : 'demos.project_request.send')}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}><X className="h-3.5 w-3.5" />{t('demos.project_request.cancel')}</Button>
        {problem && <span className="text-xs text-gray-500 dark:text-gray-400">{t(`demos.project_request.missing.${problem}`)}</span>}
      </div>
      <p className="flex items-start gap-1.5 text-xs text-gray-500 dark:text-gray-400"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('demos.project_request.note')}</p>
    </form>
  )
}

export function DemoProjectRequestCard({ demo }: { demo: DemoDetail }) {
  const { t, i18n } = useTranslation()
  const [view, setView] = useState<ProjectRequestView | null>(null)
  const [open, setOpen] = useState(false)
  const url = `/api/demos/${encodeURIComponent(demo.id)}/criteriaiq`

  // Whether a request can be made follows the demo's outcome and its run, so the view is read again when those change.
  useEffect(() => {
    setView(null)
    setOpen(false)
    let cancelled = false
    void api.get<ProjectRequestView>(url).then((res) => { if (!cancelled && res.data) setView(res.data) })
    return () => { cancelled = true }
  }, [url, demo.outcome, demo.runEndedAt])

  if (!view?.visible) return null
  const request = view.request

  return (
    <section className={CARD}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className={`${SECTION_TITLE} mb-0`}><FlaskConical className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{t('demos.project_request.title')}</h3>
        {request && <span className={OK_PILL}><CheckCircle2 className="h-3 w-3" />{t('demos.project_request.requested', { when: formatDemoTime(request.requestedAt, i18n.language) })}</span>}
        {!request && view.canRequest && !open && <span className={INFO_PILL}><Info className="h-3 w-3" />{t('demos.project_request.optional')}</span>}
      </div>

      {request ? (
        <div className="mt-2 flex flex-col gap-2">
          <p className={BODY}>{t('demos.project_request.done', { id: request.id })}</p>
          {request.url && (
            <a href={request.url} target="_blank" rel="noopener noreferrer" className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400">
              <ExternalLink className="h-3.5 w-3.5" />{t('demos.project_request.open')}
            </a>
          )}
        </div>
      ) : (
        <>
          <p className={`${BODY} mt-2`}>{t('demos.project_request.about')}</p>
          {view.blockedReason === 'too_early' && (
            <div className={`${NOTICE} mt-3`}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t('demos.project_request.too_early')}</span></div>
          )}
          {view.canRequest && !open && (
            <div className="mt-3">
              <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Send className="h-3.5 w-3.5" />{t('demos.project_request.start')}</Button>
            </div>
          )}
          {view.canRequest && open && (
            <Form demo={demo} url={url} onCancel={() => setOpen(false)} onSent={(ref) => { setOpen(false); setView({ visible: true, canRequest: false, blockedReason: null, request: ref }) }} />
          )}
        </>
      )}
    </section>
  )
}
