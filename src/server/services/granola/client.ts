import { GRANOLA_API_BASE_URL } from '../../../shared/granola.js'
import { recordIntegrationCall } from '../health/integrationStatus.js'
import { SlidingWindowLimiter } from '../hubspot/rateLimiter.js'
import { getGranolaConfig } from './config.js'

// Granola REST client. Every Granola call in ImpactIQ goes through
// granolaRequest(): it adds the key, keeps under Granola's limit of 5
// requests a second, waits out a 429, and reports each outcome to App Health.
// The host is fixed, so nothing an admin types can point the server
// elsewhere. Failures throw GranolaError with an i18n key, never Granola's own
// response text.

export type GranolaErrorCode =
  | 'errors.granola.not_configured'
  | 'errors.granola.unauthorized'
  | 'errors.granola.forbidden'
  | 'errors.granola.rate_limited'
  | 'errors.granola.unreachable'
  | 'errors.granola.bad_response'

export class GranolaError extends Error {
  constructor(public readonly code: GranolaErrorCode, public readonly status?: number) {
    super(code)
    this.name = 'GranolaError'
  }
}

const TIMEOUT_MS = 20_000
// Granola allows 5 requests a second sustained (25 in a 5 second burst); a
// little under it leaves room for anything else using the same key.
export const granolaLimiter = new SlidingWindowLimiter({ max: 4, intervalMs: 1_100 })
const MAX_429_RETRIES = 2
const MAX_RETRY_WAIT_MS = 60_000

export interface GranolaResponse {
  status: number
  body: unknown
}

function retryAfterMs(res: Response): number {
  const s = Number(res.headers.get('retry-after'))
  if (Number.isFinite(s) && s > 0) return Math.min(s * 1000, MAX_RETRY_WAIT_MS)
  return 2_000
}

export interface GranolaRequestOptions {
  query?: Record<string, string | undefined>
  // Answer these statuses instead of throwing (a note that isn't summarized
  // yet answers 404; transcript access turned off answers 403).
  allowStatuses?: number[] | undefined
  // A key that isn't saved yet (the check before saving).
  apiKey?: string
}

export async function granolaRequest(path: string, opts: GranolaRequestOptions = {}): Promise<GranolaResponse> {
  const apiKey = opts.apiKey ?? (await getGranolaConfig())?.apiKey
  if (!apiKey) throw new GranolaError('errors.granola.not_configured')
  const url = new URL(path, GRANOLA_API_BASE_URL)
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) url.searchParams.set(k, v)
  let rateRetries = 0
  for (;;) {
    await granolaLimiter.acquire()
    let res: Response
    try {
      res = await fetch(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
        // The host is fixed; never follow a redirect off it.
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch {
      recordIntegrationCall('granola', false, 'errors.granola.unreachable')
      throw new GranolaError('errors.granola.unreachable')
    }
    if (res.status === 429) {
      if (rateRetries >= MAX_429_RETRIES) {
        recordIntegrationCall('granola', false, 'errors.granola.rate_limited')
        throw new GranolaError('errors.granola.rate_limited', 429)
      }
      granolaLimiter.pause(retryAfterMs(res))
      rateRetries += 1
      continue
    }
    const allowed = opts.allowStatuses?.includes(res.status) ?? false
    if (res.status === 401) {
      recordIntegrationCall('granola', false, 'errors.granola.unauthorized')
      throw new GranolaError('errors.granola.unauthorized', 401)
    }
    if (res.status === 403 && !allowed) {
      recordIntegrationCall('granola', false, 'errors.granola.forbidden')
      throw new GranolaError('errors.granola.forbidden', 403)
    }
    if (res.status >= 500) {
      recordIntegrationCall('granola', false, `Granola answered ${res.status}`)
      throw new GranolaError('errors.granola.unreachable', res.status)
    }
    recordIntegrationCall('granola', true)
    let body: unknown = null
    if ((res.headers.get('content-type') ?? '').includes('application/json')) {
      try { body = await res.json() } catch { body = null }
    }
    if (!res.ok && !allowed) throw new GranolaError('errors.granola.bad_response', res.status)
    return { status: res.status, body }
  }
}
