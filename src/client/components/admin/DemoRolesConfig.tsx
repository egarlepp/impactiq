import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, ChevronDown, ChevronRight, CircleDashed, FolderOpen, Pencil, Plus, Save, Trash2, UsersRound, X } from 'lucide-react'
import { api } from '../../lib/api.js'
import { ApprovalButton, ApprovalPills, ApprovedHeading, UserCreatedGroup, canDelete, canEdit, saveApproval, splitApproved } from './demoContent/ContentApproval.js'
import { Button } from '../ui/button.js'
import { Dialog } from '../ui/dialog.js'
import { Input } from '../ui/input.js'
import { Textarea } from '../ui/textarea.js'
import { Spinner } from '../ui/spinner.js'
import { DEMO_LABEL_MAX, DEMO_PERSONA_FIELDS, DEMO_PERSONA_TEXT_MAX, DEMO_ROLES_MAX, DEMO_ROLE_GROUP_MAX, groupDemoRoles, personaHasProfile, type DemoPersonaField, type DemoRole } from '../../../shared/demoContent.js'
import { FieldLabel, FormSaveBar } from './FormSection.js'
import { MUTED_PILL } from './demoContent/ProductContentShell.js'
import { PersonaProfiles } from '../demos/PersonaProfiles.js'

// Playbooks → Demo Content → Demo Personas (docs/demos.md, phase 2; Demo Roles
// before v1.540.0, so the API, table and i18n keys still say "roles"). The people
// who can be on a demo call, listed under optional headings, each with a profile:
// goals, context and frustrations. A presenter picks the ones attending when
// planning a demo. Not tied to a product.

const EMPTY_PROFILE: Record<DemoPersonaField, string> = { goals: '', context: '', frustrations: '' }

export function DemoRolesConfig() {
  const { t } = useTranslation()
  const [roles, setRoles] = useState<DemoRole[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  // null = closed, 'new' = adding, otherwise the role being edited.
  const [editing, setEditing] = useState<'new' | DemoRole | null>(null)
  const [label, setLabel] = useState('')
  const [groupLabel, setGroupLabel] = useState('')
  const [profile, setProfile] = useState<Record<DemoPersonaField, string>>(EMPTY_PROFILE)
  // Personas whose profile is open in the list, by id.
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void api.get<DemoRole[]>('/api/playbooks/demo-roles').then((res) => {
      if (cancelled) return
      if (!res.data) setError(res.error)
      setRoles(res.data ?? [])
    })
    return () => { cancelled = true }
  }, [])

  // Headings hold approved roles; what other people added waits in User Created.
  const { approved, userCreated } = useMemo(() => splitApproved(roles ?? []), [roles])
  const groups = useMemo(() => groupDemoRoles(approved), [approved])
  const headings = groups.map((g) => g.group).filter((g) => g !== '')

  function open(item: 'new' | DemoRole, group = '') {
    setLabel(item === 'new' ? '' : item.label)
    setGroupLabel(item === 'new' ? group : item.groupLabel)
    setProfile(item === 'new' ? EMPTY_PROFILE : { goals: item.goals, context: item.context, frustrations: item.frustrations })
    setFormError(null)
    setEditing(item)
  }

  const missing = label.trim() ? [] : [t('admin.demo_roles.field_label')]

  async function save() {
    if (!editing || !roles || missing.length > 0) return
    setSaving(true)
    setFormError(null)
    const body = { label: label.trim(), groupLabel: groupLabel.trim(), goals: profile.goals.trim(), context: profile.context.trim(), frustrations: profile.frustrations.trim() }
    const res = editing === 'new'
      ? await api.post<DemoRole>('/api/playbooks/demo-roles', body)
      : await api.patch<DemoRole>(`/api/playbooks/demo-roles/${editing.id}`, body)
    setSaving(false)
    if (!res.data) { setFormError(res.error ?? 'errors.network'); return }
    const saved = res.data
    setRoles(editing === 'new' ? [...roles, saved] : roles.map((r) => (r.id === saved.id ? saved : r)))
    setEditing(null)
  }

  async function remove(item: DemoRole) {
    if (!roles || !window.confirm(t('admin.demo_roles.delete_confirm', { label: item.label }))) return
    setBusyId(item.id)
    setError(null)
    const res = await api.delete<{ id: string }>(`/api/playbooks/demo-roles/${item.id}`)
    setBusyId(null)
    if (!res.data) { setError(res.error); return }
    setRoles(roles.filter((r) => r.id !== item.id))
  }

  async function approve(item: DemoRole, approved: boolean) {
    if (!roles) return
    setBusyId(item.id)
    setError(null)
    const result = await saveApproval('roles', item.id, approved)
    setBusyId(null)
    if (typeof result === 'string') { setError(result); return }
    setRoles(roles.map((x) => (x.id === item.id ? { ...x, approval: result } : x)))
  }

  const toggleOpen = (id: string) => setOpenIds((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })

  const roleRow = (item: DemoRole, showGroup = false) => {
    const hasProfile = personaHasProfile(item)
    const isOpen = hasProfile && openIds.has(item.id)
    const toggleLabel = t(isOpen ? 'admin.demo_roles.hide_profile' : 'admin.demo_roles.show_profile', { label: item.label })
    return (
    <li key={item.id} className="px-3 py-1.5">
     <div className="flex flex-wrap items-center gap-2">
      {hasProfile ? (
        <button type="button" onClick={() => toggleOpen(item.id)} aria-expanded={isOpen} title={toggleLabel} aria-label={toggleLabel}
          className="flex min-w-0 flex-1 items-center gap-1 text-left text-sm text-gray-900 hover:text-indigo-700 dark:text-gray-100 dark:hover:text-indigo-300">
          {isOpen ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-gray-400" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-gray-400" />}
          <span className="truncate">{item.label}</span>
        </button>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-1 text-sm text-gray-900 dark:text-gray-100">
          <span className="w-3.5 shrink-0" />
          <span className="truncate">{item.label}</span>
          <span className={MUTED_PILL}><CircleDashed className="h-3 w-3" />{t('admin.demo_roles.no_profile')}</span>
        </span>
      )}
      {showGroup && item.groupLabel && <span className={MUTED_PILL}><FolderOpen className="h-3 w-3" />{item.groupLabel}</span>}
      <ApprovalPills item={item} />
      {busyId === item.id && <Spinner className="h-3.5 w-3.5" />}
      <ApprovalButton item={item} disabled={busyId !== null} onChange={(next) => { void approve(item, next) }} />
      {canEdit(item) && (
        <Button size="sm" variant="ghost" disabled={busyId !== null} onClick={() => open(item)} title={t('common.edit')} aria-label={t('common.edit')}>
          <Pencil className="h-3.5 w-3.5" />
        </Button>
      )}
      {canDelete(item) && (
        <Button size="sm" variant="ghost" disabled={busyId !== null} onClick={() => { void remove(item) }} title={t('common.delete')} aria-label={t('common.delete')}>
          <Trash2 className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
        </Button>
      )}
     </div>
      {isOpen && <PersonaProfiles personas={[item]} showLabel={false} className="mb-1 mt-1.5 lg:grid-cols-1" />}
    </li>
    )
  }

  const header = (
    <>
      <div className="mb-2 flex items-center gap-2">
        <UsersRound className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
        <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('admin.demo_roles.title')}</h2>
      </div>
      <p className="mb-3 max-w-prose text-sm text-gray-500 dark:text-gray-400">{t('admin.demo_roles.description')}</p>
    </>
  )

  if (!roles) return <section>{header}<div className="flex justify-center p-6"><Spinner /></div></section>

  return (
    <section>
      {header}

      {error && (
        <div className="mb-3 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t(error, { defaultValue: error })}</span>
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className={MUTED_PILL}><UsersRound className="h-3 w-3" />{t('admin.demo_roles.count', { count: roles.length })}</span>
        <div className="ml-auto">
          <Button size="sm" onClick={() => open('new')} disabled={roles.length >= DEMO_ROLES_MAX}>
            <Plus className="mr-1 h-3.5 w-3.5" />{t('admin.demo_roles.add')}
          </Button>
        </div>
      </div>

      {roles.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-300 bg-white p-6 text-center dark:border-gray-700 dark:bg-gray-900">
          <UsersRound className="mx-auto mb-2 h-6 w-6 text-gray-400 dark:text-gray-500" />
          <p className="text-sm text-gray-600 dark:text-gray-300">{t('admin.demo_roles.empty')}</p>
          <p className="mx-auto mt-1 max-w-prose text-xs text-gray-500 dark:text-gray-400">{t('admin.demo_roles.empty_hint')}</p>
        </div>
      ) : (
        <>
        {userCreated.length > 0 && <ApprovedHeading count={approved.length} />}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {groups.map((g) => (
            <div key={g.group} className="rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
              <div className="flex items-center gap-2 border-b border-gray-200 px-3 py-2 dark:border-gray-700">
                <FolderOpen className="h-3.5 w-3.5 text-gray-400 dark:text-gray-500" />
                <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-300">{g.group || t('admin.demo_roles.no_group')}</h3>
                <span className="text-xs text-gray-400 dark:text-gray-500">{g.roles.length}</span>
                <Button size="sm" variant="ghost" className="ml-auto" disabled={roles.length >= DEMO_ROLES_MAX} onClick={() => open('new', g.group)} title={t('admin.demo_roles.add_to_group')} aria-label={t('admin.demo_roles.add_to_group')}>
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              </div>
              <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                {g.roles.map((item) => roleRow(item))}
              </ul>
            </div>
          ))}
        </div>
        <UserCreatedGroup count={userCreated.length}>
          <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white dark:divide-gray-800 dark:border-gray-700 dark:bg-gray-900">
            {userCreated.map((item) => roleRow(item, true))}
          </ul>
        </UserCreatedGroup>
        </>
      )}

      <Dialog
        open={editing !== null}
        onClose={() => { if (!saving) setEditing(null) }}
        title={editing === 'new' ? t('admin.demo_roles.add_title') : t('admin.demo_roles.edit_title')}
        titleIcon={UsersRound}
        className="max-w-2xl"
      >
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <div className="flex flex-col gap-1">
            <FieldLabel required htmlFor="demo-role-label">{t('admin.demo_roles.field_label')}</FieldLabel>
            <Input id="demo-role-label" value={label} maxLength={DEMO_LABEL_MAX} onChange={(e) => setLabel(e.target.value)} placeholder={t('admin.demo_roles.field_label_placeholder')} />
          </div>
          <div className="flex flex-col gap-1">
            <FieldLabel optional htmlFor="demo-role-group">{t('admin.demo_roles.field_group')}</FieldLabel>
            <Input id="demo-role-group" list="demo-role-groups" value={groupLabel} maxLength={DEMO_ROLE_GROUP_MAX} onChange={(e) => setGroupLabel(e.target.value)} placeholder={t('admin.demo_roles.field_group_placeholder')} />
            <datalist id="demo-role-groups">
              {headings.map((h) => <option key={h} value={h} />)}
            </datalist>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_roles.field_group_hint')}</p>
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400">{t('admin.demo_roles.profile_hint')}</p>
          {DEMO_PERSONA_FIELDS.map((f) => (
            <div key={f} className="flex flex-col gap-1">
              <FieldLabel optional htmlFor={`demo-role-${f}`}>{t(`admin.demo_roles.field_${f}`)}</FieldLabel>
              <Textarea id={`demo-role-${f}`} rows={3} value={profile[f]} maxLength={DEMO_PERSONA_TEXT_MAX}
                onChange={(e) => { const v = e.target.value; setProfile((p) => ({ ...p, [f]: v })) }}
                placeholder={t(`admin.demo_roles.field_${f}_placeholder`)} />
              <p className="text-[11px] text-gray-500 dark:text-gray-400">{t(`admin.demo_roles.field_${f}_hint`)}</p>
            </div>
          ))}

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
    </section>
  )
}
