// A CriteriaIQ project request made from a demo (docs/demos.md, phase 5,
// v1.514.0). When a demo ends with the customer wanting to try the product, its
// owner can ask CriteriaIQ for a project from the demo's Review tab: the
// account, the solutions, the dates and the reasons. CriteriaIQ notifies its
// own account team; ImpactIQ keeps only the request's id and when it was made.
// No AI call anywhere.

export const PROJECT_REQUEST_TEXT_MAX = 5000
export const PROJECT_REQUEST_SOLUTIONS_MAX = 100
export const PROJECT_REQUEST_ACCOUNT_QUERY_MIN = 2
export const PROJECT_REQUEST_ACCOUNT_QUERY_MAX = 200

/** Why the form is not offered. `too_early`: the run has not ended and there is no outcome yet. */
export type ProjectRequestBlockedReason = 'not_owner' | 'not_configured' | 'too_early'

export interface ProjectRequestRef {
  /** CriteriaIQ's id of the request. */
  id: number
  /** The request in CriteriaIQ, built from the saved CriteriaIQ address. Null when CriteriaIQ is no longer connected. */
  url: string | null
  requestedAt: string
}

/** What `GET /api/demos/:id/criteriaiq` answers. */
export interface ProjectRequestView {
  /** False hides the card: CriteriaIQ is not connected and nothing was requested. */
  visible: boolean
  canRequest: boolean
  blockedReason: ProjectRequestBlockedReason | null
  request: ProjectRequestRef | null
}

export const HIDDEN_PROJECT_REQUEST: ProjectRequestView = { visible: false, canRequest: false, blockedReason: 'not_configured', request: null }

export interface ProjectRequestAccount { id: number; name: string }
export interface ProjectRequestSolution {
  id: number
  name: string
  solutionType: string | null
  /** True for a solution one of the demo's products was imported from. */
  onDemo: boolean
}

/** What `GET /api/demos/:id/criteriaiq/options` answers. */
export interface ProjectRequestOptions {
  accounts: ProjectRequestAccount[]
  solutions: ProjectRequestSolution[]
}

export interface ProjectRequestInput {
  accountId: number
  solutionIds: number[]
  /** yyyy-MM-dd */
  startDate: string
  /** yyyy-MM-dd, not before the start. */
  endDate: string
  topReasons: string
  compellingEvent: string
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** A real calendar day written yyyy-MM-dd. */
export function isRequestDay(v: unknown): v is string {
  if (typeof v !== 'string' || !DAY.test(v)) return false
  const d = new Date(`${v}T00:00:00.000Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

/**
 * The CriteriaIQ solution a product was imported from, out of
 * products.criteriaiq_ref ("solution:<id>" or "component:<solution id>:<component id>").
 */
export function solutionIdOfRef(ref: string | null | undefined): number | null {
  const m = /^(?:solution:(\d{1,10})|component:(\d{1,10}):\d{1,10})$/.exec(ref ?? '')
  if (!m) return null
  const id = Number(m[1] ?? m[2])
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

/** The reference CriteriaIQ keeps for the request, so sending it twice makes one request. */
export function projectRequestExternalRef(demoId: string): string {
  return `impactiq:demo:${demoId}`
}

/** Which field of the form is wrong, or null when it can be sent. */
export function projectRequestProblem(input: ProjectRequestInput): 'account' | 'solutions' | 'dates' | 'reasons' | 'event' | null {
  if (!Number.isInteger(input.accountId) || input.accountId <= 0) return 'account'
  if (input.solutionIds.length === 0 || input.solutionIds.length > PROJECT_REQUEST_SOLUTIONS_MAX) return 'solutions'
  if (!isRequestDay(input.startDate) || !isRequestDay(input.endDate) || input.endDate < input.startDate) return 'dates'
  if (!input.topReasons.trim() || input.topReasons.length > PROJECT_REQUEST_TEXT_MAX) return 'reasons'
  if (!input.compellingEvent.trim() || input.compellingEvent.length > PROJECT_REQUEST_TEXT_MAX) return 'event'
  return null
}
