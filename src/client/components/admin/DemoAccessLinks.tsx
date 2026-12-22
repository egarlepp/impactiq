import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, CheckCircle2, CircleSlash, Clock, Copy, Globe, Link2, LogOut, PauseCircle, Plus, ShieldAlert } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Button } from '../ui/button.js'
import { Spinner } from '../ui/spinner.js'
import {
  ACCESS_LINK_DAY_CHOICES,
  ACCESS_LINK_LABEL_MAX,
  DEFAULT_ACCESS_LINK_DAYS,
  accessLinkUrl,
  type AccessLinkDays,
  type AccessLinkSettings,
  type AccessLinkStatus,
  type DemoAccessLinkRow,
} from '../../../shared/demoAccessLinks.js'

// Admin → Sample Data → Demo Data: personal access links to the demo leader
// account (v1.608.0). One link per person: it signs them in as the demo leader
// with no password or MFA until it expires or is revoked, and Login History
// shows their name. Server: routes/admin/demoAccessLinks.ts.

interface Created { label: string; url: string }

/** 'paused': a link that would work if personal links were turned on. */
type ShownStatus = AccessLinkStatus | 'paused'

const STATUS_PILL: Record<ShownStatus, string> = {
  active: 'bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-300',
  paused: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  expired: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
  revoked: 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300',
}

function StatusPill({ status }: { status: ShownStatus }) {
  const { t } = useTranslation()
  const Icon = status === 'active' ? CheckCircle2 : status === 'paused' ? PauseCircle : status === 'expired' ? Clock : CircleSlash
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_PILL[status]}`}>
      <Icon className="h-3 w-3" aria-hidden="true" />
      {t(`admin.demo_access.status.${status}`)}
    </span>
  )
}

function when(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString() : '—'
}

export function DemoAccessLinks() {
  const { t } = useTranslation()
  const [links, setLinks] = useState<DemoAccessLinkRow[] | null>(null)
  const [enabled, setEnabled] = useState(false)
  const [label, setLabel] = useState('')
  const [days, setDays] = useState<AccessLinkDays>(DEFAULT_ACCESS_LINK_DAYS)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<Created | null>(null)
  const [copied, setCopied] = useState(false)

  const load = useCallback(async () => {
    const res = await api.get<DemoAccessLinkRow[]>('/api/admin/demo-data/access-links')
    if (res.error || !res.data) { setError(res.error ?? t('errors.demo_data.request_failed')); return }
    setLinks(res.data)
    setEnabled(res.meta['enabled'] === true)
  }, [t])

  useEffect(() => { void load() }, [load])

  async function toggle(next: boolean) {
    const signedIn = (links ?? []).some((l) => l.source === 'link' && l.openSessions > 0)
    if (!next && signedIn && !window.confirm(t('admin.demo_access.turn_off_confirm'))) return
    setBusy('toggle'); setError(null); setCreated(null)
    const res = await api.put<AccessLinkSettings>('/api/admin/demo-data/access-links/settings', { enabled: next })
    setBusy(null)
    if (res.error || !res.data) { setError(res.error ?? t('errors.demo_data.request_failed')); return }
    await load()
  }

  async function create() {
    const name = label.trim()
    if (!name || !enabled) return
    setBusy('create'); setError(null); setCreated(null); setCopied(false)
    const res = await api.post<{ id: string; token: string; expiresAt: string }>('/api/admin/demo-data/access-links', { label: name, days })
    setBusy(null)
    if (res.error || !res.data) { setError(res.error ?? t('errors.demo_data.request_failed')); return }
    setCreated({ label: name, url: accessLinkUrl(window.location.origin, res.data.token) })
    setLabel('')
    await load()
  }

  async function revoke(link: DemoAccessLinkRow) {
    if (!window.confirm(t(link.source === 'website' ? 'admin.demo_access.sign_out_confirm' : 'admin.demo_access.revoke_confirm', { name: link.label }))) return
    setBusy(link.id); setError(null)
    const res = await api.post<{ id: string; sessionsEnded: number }>(`/api/admin/demo-data/access-links/${link.id}/revoke`, {})
    setBusy(null)
    if (res.error) { setError(res.error); return }
    await load()
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  const th = 'px-2 py-1.5 text-left font-medium'
  return (
    <div className="mt-3 rounded-md border border-violet-200 bg-violet-50/60 px-3 py-3 text-xs text-violet-950 dark:border-violet-800 dark:bg-violet-950/30 dark:text-violet-100">
      <p className="flex flex-wrap items-center gap-1.5 font-semibold">
        <Link2 className="h-3.5 w-3.5" />{t('admin.demo_access.title')}
        {links !== null && (
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${enabled ? STATUS_PILL.active : STATUS_PILL.expired}`}>
            {enabled ? <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> : <CircleSlash className="h-3 w-3" aria-hidden="true" />}
            {t(enabled ? 'admin.demo_access.on' : 'admin.demo_access.off')}
          </span>
        )}
      </p>
      <p className="mt-1 text-violet-900/90 dark:text-violet-200/90">{t('admin.demo_access.intro')}</p>
      <p className="mt-1 flex items-start gap-1 text-violet-900/90 dark:text-violet-200/90">
        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {t('admin.demo_access.limits')}
      </p>

      <label className="mt-3 flex items-start gap-2">
        <input
          type="checkbox"
          checked={enabled}
          disabled={links === null || busy !== null}
          onChange={(e) => void toggle(e.target.checked)}
          className="mt-0.5 h-3.5 w-3.5"
        />
        <span>
          <span className="font-medium">{t('admin.demo_access.enable')}</span>
          <span className="block text-violet-900/80 dark:text-violet-200/80">{t('admin.demo_access.enable_hint')}</span>
        </span>
      </label>

      {enabled && <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1">
          <span className="font-medium">{t('admin.demo_access.name_label')}</span>
          <input
            value={label}
            maxLength={ACCESS_LINK_LABEL_MAX}
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void create() }}
            placeholder={t('admin.demo_access.name_placeholder')}
            className="w-56 rounded-md border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900 placeholder:text-gray-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:placeholder:text-gray-500"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-medium">{t('admin.demo_access.expires_label')}</span>
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value) as AccessLinkDays)}
            className="rounded-md border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
          >
            {ACCESS_LINK_DAY_CHOICES.map((d) => <option key={d} value={d}>{t('admin.demo_access.days', { count: d })}</option>)}
          </select>
        </label>
        <Button size="sm" onClick={() => void create()} disabled={busy !== null || label.trim().length === 0}>
          {busy === 'create' ? <Spinner className="mr-1 h-3 w-3" /> : <Plus className="mr-1 h-3.5 w-3.5" />}
          {t('admin.demo_access.create')}
        </Button>
      </div>}

      {created && (
        <div className="mt-3 rounded-md border border-green-300 bg-white px-3 py-2 dark:border-green-800 dark:bg-gray-900">
          <p className="font-medium text-green-800 dark:text-green-300">{t('admin.demo_access.created_title', { name: created.label })}</p>
          <p className="mt-1 break-all font-mono text-[11px] text-gray-800 dark:text-gray-200">{created.url}</p>
          <p className="mt-1 text-gray-600 dark:text-gray-400">{t('admin.demo_access.created_note', { name: created.label })}</p>
          <Button size="sm" variant="outline" className="mt-2" onClick={() => void copy(created.url)}>
            {copied ? <Check className="mr-1 h-3.5 w-3.5" /> : <Copy className="mr-1 h-3.5 w-3.5" />}
            {copied ? t('admin.demo_access.copied') : t('admin.demo_access.copy')}
          </Button>
        </div>
      )}

      {error && <p className="mt-2 text-red-700 dark:text-red-300">{error}</p>}

      {links === null ? (
        <p className="mt-3 flex items-center gap-1.5 text-gray-600 dark:text-gray-400"><Spinner className="h-3 w-3" />{t('admin.demo_access.loading')}</p>
      ) : links.length === 0 ? enabled && (
        <p className="mt-3 text-gray-600 dark:text-gray-400">{t('admin.demo_access.empty')}</p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-md border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
          <table className="w-full text-xs text-gray-900 dark:text-gray-100">
            <thead className="border-b border-gray-200 bg-gray-50 text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300">
              <tr>
                <th className={th}>{t('admin.demo_access.col_name')}</th>
                <th className={th}>{t('admin.demo_access.col_status')}</th>
                <th className={th}>{t('admin.demo_access.col_expires')}</th>
                <th className={th}>{t('admin.demo_access.col_last_used')}</th>
                <th className={th}>{t('admin.demo_access.col_uses')}</th>
                <th className={th}>{t('admin.demo_access.col_signed_in')}</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {links.map((l) => (
                <tr key={l.id} className="border-b border-gray-100 last:border-b-0 dark:border-gray-800">
                  <td className="px-2 py-1.5">
                    <div className="font-medium">{l.label}</div>
                    {l.source === 'website' && <div className="flex items-center gap-1 text-[11px] text-gray-500 dark:text-gray-400"><Globe className="h-3 w-3" aria-hidden="true" />{t('admin.demo_access.from_website')}</div>}
                    {l.createdByName && <div className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_access.made_by', { name: l.createdByName, when: when(l.createdAt) })}</div>}
                  </td>
                  <td className="px-2 py-1.5"><StatusPill status={!enabled && l.source === 'link' && l.status === 'active' ? 'paused' : l.status} /></td>
                  <td className="px-2 py-1.5 whitespace-nowrap">{when(l.revokedAt ?? l.expiresAt)}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap">{when(l.lastUsedAt)}</td>
                  <td className="px-2 py-1.5">{l.useCount}</td>
                  <td className="px-2 py-1.5">{l.openSessions}</td>
                  <td className="px-2 py-1.5 text-right">
                    {(l.source === 'website' ? l.openSessions > 0 : l.status === 'active') && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void revoke(l)}
                        disabled={busy !== null}
                        className="whitespace-nowrap text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        {busy === l.id ? <Spinner className="mr-1 h-3 w-3" /> : l.source === 'website' ? <LogOut className="mr-1 h-3.5 w-3.5" /> : <CircleSlash className="mr-1 h-3.5 w-3.5" />}
                        {t(l.source === 'website' ? 'admin.demo_access.sign_out' : 'admin.demo_access.revoke')}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
