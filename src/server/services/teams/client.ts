import { getMicrosoftAccessToken } from '../outlook/client.js'
import { recordIntegrationCall } from '../health/integrationStatus.js'
import type { TeamsAccessState } from '../../../shared/teamsTranscripts.js'

// Every Microsoft Graph request for Teams transcripts goes through here: one
// person's own delegated token, a fixed host, and the result recorded for App
// Health under the Microsoft integration.

const GRAPH = 'https://graph.microsoft.com/v1.0'
const TIMEOUT_MS = 20_000
// A transcript of several hours is well under this.
const MAX_TEXT_BYTES = 8 * 1024 * 1024

export class TeamsError extends Error {
  constructor(public readonly code: string) {
    super(code)
    this.name = 'TeamsError'
  }
}

export interface TeamsResponse { status: number; body: unknown; text: string }

export async function teamsAccessToken(userId: string): Promise<string | null> {
  try {
    return await getMicrosoftAccessToken(userId)
  } catch {
    // A refresh that failed: the person has to reconnect Outlook.
    return null
  }
}

// What a Graph access token says about the transcript permission. Graph
// tokens are JWTs today, but Microsoft doesn't promise it: anything that
// can't be read is 'unknown', never 'missing'.
export function teamsAccessOf(accessToken: string | null): TeamsAccessState {
  if (!accessToken) return 'not_connected'
  const part = accessToken.split('.')[1]
  if (!part) return 'unknown'
  try {
    const payload = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>
    const scp = payload['scp']
    if (typeof scp !== 'string') return 'unknown'
    return scp.split(' ').some((s) => s.toLowerCase() === 'onlinemeetingtranscript.read.all') ? 'granted' : 'missing'
  } catch {
    return 'unknown'
  }
}

function retryAfterMs(res: Response): number {
  const s = Number(res.headers.get('retry-after'))
  return Number.isFinite(s) && s > 0 ? Math.min(s, 5) * 1000 : 1500
}

// GET one Graph path as this person. `allowStatuses` come back to the caller
// instead of throwing (403: no permission or not their meeting; 404: gone).
export async function teamsGraphGet(
  userId: string,
  path: string,
  opts: { query?: Record<string, string>; as?: 'json' | 'text'; allowStatuses?: number[]; accessToken?: string } = {},
): Promise<TeamsResponse> {
  const token = opts.accessToken ?? await teamsAccessToken(userId)
  if (!token) throw new TeamsError('errors.teams_transcripts.not_connected')
  const qs = opts.query ? `?${new URLSearchParams(opts.query).toString()}` : ''
  const url = `${GRAPH}${path}${qs}`
  for (let attempt = 0; ; attempt++) {
    let res: Response
    try {
      res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: opts.as === 'text' ? 'text/vtt' : 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch (err) {
      recordIntegrationCall('microsoft', false, err)
      throw new TeamsError('errors.teams_transcripts.unreachable')
    }
    if (res.status === 429 && attempt === 0) {
      await new Promise((r) => setTimeout(r, retryAfterMs(res)))
      continue
    }
    const text = await res.text()
    if (text.length > MAX_TEXT_BYTES) throw new TeamsError('errors.teams_transcripts.unreachable')
    const allowed = opts.allowStatuses?.includes(res.status) ?? false
    if (!res.ok && !allowed) {
      // A refused request is the person's permission, not an outage.
      const refused = res.status === 401 || res.status === 403
      recordIntegrationCall('microsoft', refused, refused ? undefined : new Error(`Graph ${res.status}`))
      throw new TeamsError(refused ? 'errors.teams_transcripts.no_permission' : res.status === 429 ? 'errors.teams_transcripts.rate_limited' : 'errors.teams_transcripts.unreachable')
    }
    recordIntegrationCall('microsoft', true)
    let body: unknown = null
    if (opts.as !== 'text' && text !== '') {
      try { body = JSON.parse(text) } catch { body = null }
    }
    return { status: res.status, body, text }
  }
}
