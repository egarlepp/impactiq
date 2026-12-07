import { recordIntegrationCall } from '../health/integrationStatus.js'

// v1.554.0: App Health hears about Documentation Sources calls (GitHub and
// websites) like any other integration. The host answering at all is a
// success, including a 404 for a page that isn't there; a refused key, a rate
// limit, a server error or no answer at all is a failure.
export function docCallFailed(status: number): boolean {
  return status === 401 || status === 403 || status === 429 || status >= 500
}

export function recordDocResponse(status: number): void {
  if (docCallFailed(status)) recordIntegrationCall('doc_sources', false, new Error(`HTTP ${status}`))
  else recordIntegrationCall('doc_sources', true)
}

export function recordDocUnreachable(err: unknown): void {
  recordIntegrationCall('doc_sources', false, err)
}
