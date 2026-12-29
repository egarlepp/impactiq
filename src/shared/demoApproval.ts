// Playbooks content approval (v1.535.0). Every piece of demo content (steps,
// discovery questions, objections, competitor cards, Rescue Me answers, roles,
// pains) records who added it and whether it is approved.
//
// - Content added by an App Admin, a Team Admin or a Leader starts approved.
//   Anyone else's starts unapproved and sits in the page's "User Created" group
//   with the creator's name until one of those people approves it.
// - Only approved content reaches the Demo Library, a demo's plan and the
//   presenter view.
// - An unapproved item is edited by its creator or an approver, and deleted by
//   its creator, an App Admin or a Team Admin. Approved content keeps the
//   Playbooks rules it always had (anyone with the page can change it).

export const APPROVAL_KINDS = ['steps', 'discovery', 'objections', 'competitors', 'rescue', 'roles', 'pains', 'outcomes', 'open_questions', 'value_statements', 'stories', 'use_cases', 'review_choices', 'prep_steps'] as const
export type ApprovalKind = (typeof APPROVAL_KINDS)[number]

export function isApprovalKind(v: unknown): v is ApprovalKind {
  return typeof v === 'string' && (APPROVAL_KINDS as readonly string[]).includes(v)
}

/** What the caller is, across all their teams. */
export interface ApprovalCaller {
  id: string
  isAppAdmin: boolean
  /** Team Admin ("team_admin" or "admin") on any team. */
  isTeamAdmin: boolean
  /** Leader on any team. */
  isLeader: boolean
}

/** The stored facts about one item. */
export interface ApprovalFacts {
  createdBy: string | null
  approved: boolean
}

/** Sent with every Playbooks item: its state and what this caller may do with it. */
export interface ContentApproval {
  approved: boolean
  /** Null for content from before v1.535.0, sample content and deleted users. */
  createdByName: string | null
  mine: boolean
  approvedByName: string | null
  approvedAt: string | null
  canEdit: boolean
  canDelete: boolean
  canApprove: boolean
}

export interface WithApproval { approval: ContentApproval }

export function isContentApprover(c: ApprovalCaller): boolean {
  return c.isAppAdmin || c.isTeamAdmin || c.isLeader
}

/** Whether something this caller adds is approved from the start. */
export const startsApproved = isContentApprover

export function canEditContent(c: ApprovalCaller, item: ApprovalFacts): boolean {
  return item.approved || item.createdBy === c.id || isContentApprover(c)
}

export function canDeleteContent(c: ApprovalCaller, item: ApprovalFacts): boolean {
  return item.approved || item.createdBy === c.id || c.isAppAdmin || c.isTeamAdmin
}

/** Splits a list into the main (approved) part and the User Created (unapproved) part, order kept. */
export function splitByApproval<T extends WithApproval>(items: readonly T[]): { approved: T[]; userCreated: T[] } {
  return { approved: items.filter((i) => i.approval.approved), userCreated: items.filter((i) => !i.approval.approved) }
}
