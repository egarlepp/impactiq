import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, AlertTriangle, BookmarkPlus, Check, CheckCircle2, Clock, Globe, LayoutTemplate, Package, Pencil, Save, Settings2, Trash2, User, Users, X } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Button } from '../ui/button.js'
import { Input } from '../ui/input.js'
import { Select } from '../ui/select.js'
import { FieldLabel } from '../admin/FormSection.js'
import { cn } from '../../lib/utils.js'
import type { ExpectedOutcomeKey } from '../../../shared/demoRecord.js'
import type { DemoScriptItem } from '../../../shared/demoScript.js'
import { DEMO_TEMPLATE_NAME_MAX, sortDemoTemplates, type DemoTemplate, type DemoTemplateScope } from '../../../shared/demoTemplate.js'
import { CARD, ERROR_BOX, INFO_PILL, MUTED_PILL, OK_PILL, WARN_PILL } from './demoUi.js'
import { THEME_TEXT } from './plan/planUi.js'

// Demo Templates on the Plan a Demo form: start from a template, keep the
// form's choices as one, and rename or delete the ones the person may manage.
// Personal templates are the person's own; a team's leaders keep team ones and
// App Admins system ones (the server decides, meta.scopes says which).

/** What the form currently has chosen: what a template is saved from. */
export interface TemplateFormChoices {
  productIds: string[]
  meetingMinutes: number | null
  painId: string | null
  roles: string[]
  expectedOutcomes: ExpectedOutcomeKey[]
  expectedOutcomeOther: string
  /** The ticked outcomes from Playbooks → Outcomes. */
  customOutcomeIds: string[]
  /** The questions waiting for approval that this demo asks. */
  discoveryAdded: string[]
  /** The use cases picked for this demo, in order. */
  script: DemoScriptItem[]
  notes: string
  /** The picked Subtype's name: a template keeps the name, not the team's own row. */
  subtypeName: string | null
}

const SCOPE_ICON = { personal: User, team: Users, system: Globe } as const
const HINT = 'text-xs text-gray-500 dark:text-gray-400'

export function DemoTemplateBar({ teamId, current, onApply, applied, skipped, keptLength }: {
  teamId: string
  /** The form's choices right now, read when a template is saved. */
  current: () => TemplateFormChoices
  onApply: (template: DemoTemplate | null) => void
  /** The template the form was last filled from, if any. */
  applied: DemoTemplate | null
  /** Names of that template's products this team cannot plan with. */
  skipped: string[]
  /** Where the meeting length was kept from instead of the template: the activity or the picked Outlook meeting. */
  keptLength: 'activity' | 'meeting' | null
}) {
  const { t } = useTranslation()
  const [templates, setTemplates] = useState<DemoTemplate[] | null>(null)
  const [scopes, setScopes] = useState<DemoTemplateScope[]>(['personal'])
  const [error, setError] = useState<string | null>(null)
  const [panel, setPanel] = useState<'none' | 'save' | 'manage'>('none')
  const [name, setName] = useState('')
  const [scope, setScope] = useState<DemoTemplateScope>('personal')
  const [target, setTarget] = useState<'new' | 'update'>('new')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    void api.get<DemoTemplate[]>(`/api/demos/templates?teamId=${encodeURIComponent(teamId)}`).then((res) => {
      if (cancelled) return
      if (!res.data) { setError(res.error ?? 'errors.network'); setTemplates([]); return }
      setTemplates(res.data)
      const allowed = (res.meta as { scopes?: DemoTemplateScope[] } | undefined)?.scopes
      if (allowed && allowed.length > 0) setScopes(allowed)
    })
    return () => { cancelled = true }
  }, [teamId])

  const groups = useMemo(() => (['personal', 'team', 'system'] as const)
    .map((s) => ({ scope: s, items: (templates ?? []).filter((x) => x.scope === s) }))
    .filter((g) => g.items.length > 0), [templates])
  const manageable = (templates ?? []).filter((x) => x.canManage)
  const canUpdate = !!applied && applied.canManage

  function openSave() {
    setName(canUpdate ? applied!.name : '')
    setTarget(canUpdate ? 'update' : 'new')
    setScope('personal')
    setSaved(false)
    setError(null)
    setPanel(panel === 'save' ? 'none' : 'save')
  }

  async function save() {
    if (!templates || !name.trim()) return
    setBusy(true)
    setError(null)
    const body = { name: name.trim(), ...current() }
    const res = target === 'update' && applied
      ? await api.patch<DemoTemplate>(`/api/demos/templates/${applied.id}`, body)
      : await api.post<DemoTemplate>('/api/demos/templates', { ...body, scope, teamId: scope === 'team' ? teamId : null })
    setBusy(false)
    if (!res.data) { setError(res.error ?? 'errors.network'); return }
    const next = res.data
    setTemplates(sortDemoTemplates([...templates.filter((x) => x.id !== next.id), next]))
    setSaved(true)
    setPanel('none')
  }

  async function rename() {
    if (!templates || !renaming || !renaming.name.trim()) return
    setBusy(true)
    setError(null)
    const res = await api.patch<DemoTemplate>(`/api/demos/templates/${renaming.id}`, { name: renaming.name.trim() })
    setBusy(false)
    if (!res.data) { setError(res.error ?? 'errors.network'); return }
    const next = res.data
    setTemplates(sortDemoTemplates(templates.map((x) => (x.id === next.id ? next : x))))
    setRenaming(null)
  }

  async function remove(item: DemoTemplate) {
    if (!templates || !window.confirm(t('demos.templates.delete_confirm', { name: item.name }))) return
    setBusy(true)
    setError(null)
    const res = await api.delete<{ id: string }>(`/api/demos/templates/${item.id}`)
    setBusy(false)
    if (!res.data) { setError(res.error ?? 'errors.network'); return }
    setTemplates(templates.filter((x) => x.id !== item.id))
    if (applied?.id === item.id) onApply(null)
  }

  return (
    <section className={CARD}>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-64">
          <FieldLabel optional htmlFor="demo-template">
            <span className="inline-flex items-center gap-1.5"><LayoutTemplate className={cn('h-4 w-4 shrink-0', THEME_TEXT)} />{t('demos.templates.pick_label')}</span>
          </FieldLabel>
          <Select
            id="demo-template" className="mt-1" value={applied?.id ?? ''} disabled={!templates || templates.length === 0}
            onChange={(e) => { setSaved(false); onApply(templates?.find((x) => x.id === e.target.value) ?? null) }}
          >
            <option value="">{templates && templates.length === 0 ? t('demos.templates.pick_empty') : t('demos.templates.pick_none')}</option>
            {groups.map((g) => (
              <optgroup key={g.scope} label={t(`demos.templates.group_${g.scope}`)}>
                {g.items.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </optgroup>
            ))}
          </Select>
        </div>
        <Button type="button" size="sm" variant={panel === 'save' ? 'default' : 'outline'} aria-expanded={panel === 'save'} onClick={openSave}>
          <BookmarkPlus className="h-3.5 w-3.5" />{t('demos.templates.save_as')}
        </Button>
        {manageable.length > 0 && (
          <Button type="button" size="sm" variant={panel === 'manage' ? 'default' : 'outline'} aria-expanded={panel === 'manage'} onClick={() => { setError(null); setPanel(panel === 'manage' ? 'none' : 'manage') }}>
            <Settings2 className="h-3.5 w-3.5" />{t('demos.templates.manage')}
          </Button>
        )}
      </div>
      <p className={cn(HINT, 'mt-1')}>{t('demos.templates.hint')}</p>

      {(applied || saved) && (
        <div className="mt-2 flex flex-wrap gap-1">
          {applied && <span className={INFO_PILL}><LayoutTemplate className="h-3 w-3" />{t('demos.templates.applied', { name: applied.name })}</span>}
          {applied && keptLength && <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t(keptLength === 'meeting' ? 'demos.templates.kept_length_meeting' : 'demos.templates.kept_length')}</span>}
          {applied && skipped.length > 0 && <span className={cn(WARN_PILL, 'shrink')}><AlertTriangle className="h-3 w-3 shrink-0" /><span className="min-w-0 break-words">{t('demos.templates.skipped', { names: skipped.join(', ') })}</span></span>}
          {saved && <span className={OK_PILL}><CheckCircle2 className="h-3 w-3" />{t('demos.templates.saved')}</span>}
        </div>
      )}
      {error && <div className={cn(ERROR_BOX, 'mt-2')}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(error, { defaultValue: error })}</span></div>}

      {panel === 'save' && (
        <div className="mt-3 flex flex-col gap-3 rounded-md border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-900">
          {canUpdate && (
            <fieldset className="flex flex-col gap-1 text-sm text-gray-800 dark:text-gray-200">
              <label className="flex items-center gap-2"><input type="radio" name="demo-template-target" checked={target === 'update'} onChange={() => { setTarget('update'); setName(applied!.name) }} />{t('demos.templates.update_existing', { name: applied!.name })}</label>
              <label className="flex items-center gap-2"><input type="radio" name="demo-template-target" checked={target === 'new'} onChange={() => { setTarget('new'); setName('') }} />{t('demos.templates.save_new')}</label>
            </fieldset>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1 basis-56">
              <FieldLabel required htmlFor="demo-template-name">{t('demos.templates.name_label')}</FieldLabel>
              <Input id="demo-template-name" className="mt-1" value={name} maxLength={DEMO_TEMPLATE_NAME_MAX} placeholder={t('demos.templates.name_placeholder')} onChange={(e) => setName(e.target.value)} />
            </div>
            {target === 'new' && (
              <div className="basis-48">
                <FieldLabel htmlFor="demo-template-scope">{t('demos.templates.scope_label')}</FieldLabel>
                <Select id="demo-template-scope" className="mt-1" value={scope} onChange={(e) => setScope(e.target.value as DemoTemplateScope)}>
                  {scopes.map((s) => <option key={s} value={s}>{t(`demos.templates.scope_${s}`)}</option>)}
                </Select>
              </div>
            )}
            <Button type="button" size="sm" disabled={busy || !name.trim()} onClick={() => void save()}>
              <Save className="h-3.5 w-3.5" />{t('demos.templates.save')}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setPanel('none')}>
              <X className="h-3.5 w-3.5" />{t('common.cancel')}
            </Button>
          </div>
          <p className={HINT}>{t('demos.templates.save_hint')}</p>
        </div>
      )}

      {panel === 'manage' && (
        <ul className="mt-3 flex flex-col divide-y divide-gray-200 rounded-md border border-gray-200 dark:divide-gray-700 dark:border-gray-700">
          {manageable.map((x) => {
            const Icon = SCOPE_ICON[x.scope]
            const editing = renaming?.id === x.id
            return (
              <li key={x.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                {editing ? (
                  <Input className="min-w-0 flex-1 basis-48" value={renaming.name} maxLength={DEMO_TEMPLATE_NAME_MAX} aria-label={t('demos.templates.name_label')} onChange={(e) => setRenaming({ id: x.id, name: e.target.value })} />
                ) : (
                  <span className="min-w-0 flex-1 basis-40 break-words font-medium text-gray-900 dark:text-gray-100">{x.name}</span>
                )}
                <span className={MUTED_PILL}><Icon className="h-3 w-3" />{x.scope === 'team' && x.teamName ? x.teamName : t(`demos.templates.scope_${x.scope}`)}</span>
                <span className={MUTED_PILL}><Package className="h-3 w-3" />{t('demos.templates.products_count', { count: x.products.length })}</span>
                {x.meetingMinutes !== null && <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t('demos.minutes', { count: x.meetingMinutes })}</span>}
                <span className="ml-auto inline-flex shrink-0 items-center gap-1">
                {editing ? (
                  <>
                    <Button type="button" size="sm" disabled={busy || !renaming.name.trim()} onClick={() => void rename()} title={t('common.save')} aria-label={t('common.save')}><Check className="h-3.5 w-3.5" /></Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setRenaming(null)} title={t('common.cancel')} aria-label={t('common.cancel')}><X className="h-3.5 w-3.5" /></Button>
                  </>
                ) : (
                  <>
                    <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setRenaming({ id: x.id, name: x.name })} title={t('demos.templates.rename')} aria-label={t('demos.templates.rename')}><Pencil className="h-3.5 w-3.5" /></Button>
                    <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void remove(x)} title={t('demos.templates.delete')} aria-label={t('demos.templates.delete')}><Trash2 className="h-3.5 w-3.5 text-red-600 dark:text-red-400" /></Button>
                  </>
                )}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
