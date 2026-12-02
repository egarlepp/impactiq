import { CriteriaIqError, request, requireConfig, type CriteriaIqErrorCode } from './client.js'
import type { CriteriaIqConfig } from './config.js'

// CriteriaIQ's evaluation request API (CriteriaIQ docs: "Evaluation request
// API"), used when a demo's owner asks for a project from the demo
// (services/demos/projectRequest.ts). The only place ImpactIQ writes to
// CriteriaIQ. It uses its own key (config.ts requestKey), made in CriteriaIQ
// with the "Evaluation requests only" access (scope evaluation-requests:write):
// CriteriaIQ has no access level with both that scope and projects:read.
//
//   GET  /api/v1/evaluation-requests/options?account=<text>
//   POST /api/v1/evaluation-requests
//
// CriteriaIQ's own messages are never passed on: every failure becomes a
// CriteriaIqError with an i18n key.

export interface CriteriaIqRequestAccount { id: number; name: string }
export interface CriteriaIqRequestSolution { id: number; name: string; solutionType: string | null }
export interface CriteriaIqRequestOptions { accounts: CriteriaIqRequestAccount[]; solutions: CriteriaIqRequestSolution[] }

export interface CriteriaIqRequestInput {
  requesterEmail: string
  customerId: number
  solutionIds: number[]
  startDate: string
  endDate: string
  topReasons: string
  compellingEvent: string
  externalRef: string
}

export interface CriteriaIqRequestResult {
  id: number
  /** False when CriteriaIQ already had a request with this externalRef and answered with it. */
  created: boolean
}

function record(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' ? v as Record<string, unknown> : {}
}

function named(raw: unknown): { id: number; name: string } | null {
  const r = record(raw)
  const id = r['id']
  const name = typeof r['name'] === 'string' ? r['name'].trim() : ''
  if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0 || !name) return null
  return { id, name }
}

/** The body's `data` when it is an object, else a bad_response error. */
function dataOf(body: unknown): Record<string, unknown> {
  const data = record(body)['data']
  if (!data || typeof data !== 'object') throw new CriteriaIqError('errors.criteriaiq.bad_response')
  return data as Record<string, unknown>
}

// A 403 is a key without the scope (or a CriteriaIQ too old to take API keys
// on this path); a 404 with no code of CriteriaIQ's is a CriteriaIQ without
// the API at all.
const BY_CODE: Record<string, CriteriaIqErrorCode> = {
  requester_not_found: 'errors.criteriaiq.request_requester_not_found',
  account_not_found: 'errors.criteriaiq.request_account_not_found',
  unknown_solutions: 'errors.criteriaiq.request_unknown_solutions',
  external_ref_conflict: 'errors.criteriaiq.request_conflict',
  invalid_request: 'errors.criteriaiq.request_rejected',
}

function refuse(status: number, body: unknown): never {
  const code = record(body)['code']
  const known = typeof code === 'string' && Object.hasOwn(BY_CODE, code) ? BY_CODE[code] : undefined
  if (known) throw new CriteriaIqError(known, status)
  if (status === 403) throw new CriteriaIqError('errors.criteriaiq.request_scope', status)
  if (status === 404) throw new CriteriaIqError('errors.criteriaiq.requests_unsupported', status)
  if (status === 429) throw new CriteriaIqError('errors.criteriaiq.request_rate_limited', status)
  if (status === 409) throw new CriteriaIqError('errors.criteriaiq.request_conflict', status)
  if (status >= 400 && status < 500) throw new CriteriaIqError('errors.criteriaiq.request_rejected', status)
  throw new CriteriaIqError('errors.criteriaiq.unreachable', status)
}

async function requestConfig(): Promise<{ cfg: CriteriaIqConfig; key: string }> {
  const cfg = await requireConfig()
  if (!cfg.requestKey) throw new CriteriaIqError('errors.criteriaiq.request_key_missing')
  return { cfg, key: cfg.requestKey }
}

/** Active solutions and, with 2+ characters, up to 20 accounts whose name matches. */
export async function criteriaIqRequestOptions(account: string | null): Promise<CriteriaIqRequestOptions> {
  const { cfg, key } = await requestConfig()
  const query = account ? `?account=${encodeURIComponent(account)}` : ''
  const { status, body } = await request(cfg, `/api/v1/evaluation-requests/options${query}`, { probe: true, key })
  if (status !== 200) refuse(status, body)
  const data = dataOf(body)
  const accounts = Array.isArray(data['accounts']) ? data['accounts'] : []
  const solutions = Array.isArray(data['solutions']) ? data['solutions'] : []
  return {
    accounts: accounts.map(named).filter((a): a is CriteriaIqRequestAccount => a !== null),
    solutions: solutions.flatMap((raw) => {
      const s = named(raw)
      if (!s) return []
      const type = record(raw)['solutionType']
      return [{ ...s, solutionType: typeof type === 'string' && type.trim() ? type.trim() : null }]
    }),
  }
}

/** One read with a key not saved yet, so a wrong key or a key without the access is refused at save. */
export async function checkCriteriaIqRequestKey(cfg: CriteriaIqConfig, key: string): Promise<void> {
  const { status, body } = await request(cfg, '/api/v1/evaluation-requests/options', { probe: true, key })
  if (status !== 200) refuse(status, body)
  dataOf(body)
}

/** Files the request. Sending the same externalRef again answers with the request already made. */
export async function createCriteriaIqRequest(input: CriteriaIqRequestInput): Promise<CriteriaIqRequestResult> {
  const { cfg, key } = await requestConfig()
  const { status, body } = await request(cfg, '/api/v1/evaluation-requests', { probe: true, json: input, key })
  if (status !== 200 && status !== 201) refuse(status, body)
  const data = dataOf(body)
  const id = data['id']
  if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) throw new CriteriaIqError('errors.criteriaiq.bad_response')
  return { id, created: data['created'] !== false }
}

/** Where a request is in CriteriaIQ, built from the saved address, never from a response. */
export function criteriaIqRequestUrl(baseUrl: string, id: number): string {
  return `${baseUrl}/project?tab=validation&subtab=evaluation-requests&requestId=${id}`
}
