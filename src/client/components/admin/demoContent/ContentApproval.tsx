import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { BadgeCheck, ChevronDown, ChevronRight, CircleDashed, Undo2, UserRound, UsersRound } from 'lucide-react'
import { api } from '../../../lib/api.js'
import { Button } from '../../ui/button.js'
import type { ApprovalKind, ContentApproval } from '../../../../shared/demoApproval.js'

// Playbooks content approval (src/shared/demoApproval.ts), drawn the same way
// on every content page: the main list holds approved content, and what other
// people added waits in a "User Created" group, folded until opened, with the
// creator's name and an Unapproved mark.

interface Approvable { id: string; approval?: ContentApproval }

const PILL = 'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium'

/** Content from before approval existed carries no `approval` and counts as approved. */
export const isApproved = (item: Approvable): boolean => item.approval?.approved !== false
export const canEdit = (item: Approvable): boolean => item.approval?.canEdit !== false
export const canDelete = (item: Approvable): boolean => item.approval?.canDelete !== false

export function splitApproved<T extends Approvable>(items: readonly T[]): { approved: T[]; userCreated: T[] } {
  return { approved: items.filter(isApproved), userCreated: items.filter((i) => !isApproved(i)) }
}

/** Approves an item or sends it back. Returns the new state, or the error key. */
export async function saveApproval(kind: ApprovalKind, id: string, approved: boolean): Promise<ContentApproval | string> {
  const res = await api.post<{ id: string; approval: ContentApproval }>(`/api/playbooks/approval/${kind}/${id}`, { approved })
  return res.data ? res.data.approval : res.error ?? 'errors.network'
}

/** "Unapproved" and who added it. An approved item shows only its creator, when there is one. */
export function ApprovalPills({ item }: { item: Approvable }) {
  const { t } = useTranslation()
  const a = item.approval
  if (!a) return null
  return (
    <>
      {!a.approved && (
        <span className={`${PILL} border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300`}>
          <CircleDashed className="h-3 w-3" />{t('admin.demo_approval.unapproved')}
        </span>
      )}
      {a.createdByName && (
        <span className={`${PILL} border-gray-200 bg-gray-50 text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300`}>
          <UserRound className="h-3 w-3" />{a.mine ? t('admin.demo_approval.added_by_you') : t('admin.demo_approval.added_by', { name: a.createdByName })}
        </span>
      )}
      {a.approved && a.createdByName && (
        <span
          className={`${PILL} border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300`}
          title={a.approvedByName ? t('admin.demo_approval.approved_by', { name: a.approvedByName }) : undefined}
        >
          <BadgeCheck className="h-3 w-3" />{t('admin.demo_approval.approved')}
        </span>
      )}
    </>
  )
}

/** Approve (on an unapproved item) or Unapprove (on an approved one a person added), for approvers only. */
export function ApprovalButton({ item, disabled, onChange }: { item: Approvable; disabled: boolean; onChange: (approved: boolean) => void }) {
  const { t } = useTranslation()
  const a = item.approval
  if (!a?.canApprove) return null
  if (!a.approved) {
    return (
      <Button size="sm" variant="outline" disabled={disabled} onClick={() => onChange(true)}>
        <BadgeCheck className="mr-1 h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />{t('admin.demo_approval.approve')}
      </Button>
    )
  }
  if (!a.createdByName) return null
  return (
    <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onChange(false)} title={t('admin.demo_approval.unapprove')} aria-label={t('admin.demo_approval.unapprove')}>
      <Undo2 className="h-3.5 w-3.5" />
    </Button>
  )
}

/** The heading over the main list, shown only when there is a User Created group to tell it from. */
export function ApprovedHeading({ count }: { count: number }) {
  const { t } = useTranslation()
  return (
    <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-gray-700 dark:text-gray-200">
      <BadgeCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
      {t('admin.demo_approval.approved_heading')}
      <span className="rounded-full bg-gray-100 px-1.5 text-[10px] font-semibold tabular-nums text-gray-600 dark:bg-gray-800 dark:text-gray-300">{count}</span>
    </h3>
  )
}

/**
 * The User Created group: folded until opened. Give it a `key` that changes
 * with the product, so it folds again when another product is picked.
 * Draws nothing when the group is empty.
 */
export function UserCreatedGroup({ count, children }: { count: number; children: ReactNode }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  if (count === 0) return null
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50/50 dark:border-amber-900 dark:bg-amber-950/20">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-2 px-3 py-2 text-left">
        <Chevron className="h-4 w-4 shrink-0 text-gray-500 dark:text-gray-400" />
        <UsersRound className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
        <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('admin.demo_approval.user_created')}</span>
        <span className="rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold tabular-nums text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">{count}</span>
        {!open && <span className="min-w-0 truncate text-xs text-gray-500 dark:text-gray-400">{t('admin.demo_approval.user_created_hint')}</span>}
      </button>
      {open && <div className="border-t border-amber-200 p-2 dark:border-amber-900">{children}</div>}
    </div>
  )
}
