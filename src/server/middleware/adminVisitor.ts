import type { NextFunction, Request, Response } from 'express'
import { eq, inArray } from 'drizzle-orm'
import { db } from '../db/index.js'
import { teamMembers } from '../../../drizzle/schema.js'

/**
 * Admin for a demo visitor (a session opened by a personal access link or a
 * reviewer pass): a look at the settings pages, never a change, and only the
 * demo team's part of them.
 *
 * Everything a visitor may ask the admin API for is in VISITOR_READS. A path
 * that isn't listed is refused, so a new admin route stays closed to visitors
 * until someone decides otherwise here. Each entry says what is sent: the
 * route's own answer, the answer with parts taken out (other teams' rows,
 * connection details, real people), or a fixed answer that never reaches the
 * route. The pages the client shows are VISITOR_ADMIN_SECTIONS
 * (src/client/lib/adminSections.ts).
 */
export interface AdminVisitor {
  teamIds: Set<string>
  userIds: Set<string>
}

type Row = Record<string, unknown>
type Shape = (data: unknown, visitor: AdminVisitor) => unknown
type VisitorRead = { path: RegExp; shape?: Shape; answer?: unknown }

const rows = (data: unknown): Row[] => (Array.isArray(data) ? data as Row[] : [])
const isIn = (ids: Set<string>, id: unknown): boolean => typeof id === 'string' && ids.has(id)
const idsIn = (ids: Set<string>, list: unknown): string[] => (Array.isArray(list) ? list.filter((id): id is string => isIn(ids, id)) : [])

/** Rows whose `teamIds` name the demo team, naming no other team. */
const sharedWithTeam: Shape = (data, v) => rows(data)
  .map((r) => ({ ...r, teamIds: idsIn(v.teamIds, r['teamIds']) }))
  .filter((r) => r.teamIds.length > 0)
const ofTeam: Shape = (data, v) => rows(data).filter((r) => isIn(v.teamIds, r['teamId']))
const ofUsers: Shape = (data, v) => rows(data).filter((r) => isIn(v.userIds, r['userId']))
const without = (...keys: string[]): Shape => (data) => rows(data).map((r) => ({ ...r, ...Object.fromEntries(keys.map((k) => [k, null])) }))

const part = (data: unknown): Row => (data !== null && typeof data === 'object' ? data as Row : {})
/** One record with these fields emptied. */
const blank = (...keys: string[]): Shape => (data) => ({ ...part(data), ...Object.fromEntries(keys.map((k) => [k, null])) })

export const VISITOR_READS: VisitorRead[] = [
  // Activities & Rules
  { path: /^\/activity-types$/, shape: sharedWithTeam },
  { path: /^\/teams\/[^/]+\/activity-types$/ },
  { path: /^\/teams\/[^/]+\/activity-types\/[^/]+\/(sf-extras|subtypes)$/ },
  { path: /^\/teams\/[^/]+\/(keyword-rules|nudge-rules|attach-rate-fields|sf-field-mappings)$/ },
  { path: /^\/teams\/[^/]+\/nudge-rules\/[^/]+\/translations$/ },
  { path: /^\/what-changed\/(settings|activity-types)$/ },
  { path: /^\/teams\/[^/]+\/what-changed(\/activity-types)?$/ },
  { path: /^\/teams\/[^/]+\/(ai-assessments|ai-notes|ai-note-profiles)$/ },
  { path: /^\/sales-stages$/ },
  { path: /^\/activity-templates$/, shape: ofTeam },
  { path: /^\/products$/, answer: [] },
  { path: /^\/sf\/(objects|fields)$/, answer: [] },
  // People
  { path: /^\/teams$/, shape: (data, v) => rows(data).filter((r) => isIn(v.teamIds, r['id'])).map((r) => ({ ...r, slackWebhookUrl: null })) },
  { path: /^\/teams\/[^/]+\/subteams$/ },
  { path: /^\/users$/, shape: (data, v) => rows(data)
    .filter((r) => isIn(v.userIds, r['id']))
    .map((r) => ({ id: r['id'], email: r['email'], displayName: r['displayName'], firstName: r['firstName'], lastName: r['lastName'], defaultTeamId: r['defaultTeamId'], teamIds: idsIn(v.teamIds, r['teamIds']) })) },
  { path: /^\/(capacity|cost)-groups$/, shape: sharedWithTeam },
  { path: /^\/(capacity|cost)-user-overrides$/, shape: ofTeam },
  { path: /^\/fx-rates$/ },
  { path: /^\/sales-team-alignment\/roster$/ },
  { path: /^\/sf-users$/, answer: [] },
  { path: /^\/users\/[^/]+\/sf-alignment$/ },
  // Workplace and Appearance
  { path: /^\/holiday-calendars$/ },
  { path: /^\/holiday-calendars\/assignments$/, shape: ofUsers },
  { path: /^\/holiday-calendars\/[^/]+\/dates$/ },
  { path: /^\/teams\/[^/]+\/holiday-calendars$/ },
  { path: /^\/terminology$/ },
  { path: /^\/teams\/[^/]+\/flight-deck-items(\/[^/]+\/translations)?$/ },
  { path: /^\/themes$/ },
  { path: /^\/integrations\/(login-logo|public-base-url)$/ },
  { path: /^\/integrations\/support-email$/, answer: { email: null } },
  // Integrations: whether each one is set up, never the connection behind it
  { path: /^\/integrations\/status$/, shape: (data) => {
    const { microsoft, salesforce, smtp, slack, aiAssistant } = part(data)
    return { microsoft, salesforce, smtp, slack, aiAssistant }
  } },
  { path: /^\/integrations\/(crm-provider|crm-features|evaluation-source|transcripts)$/ },
  { path: /^\/integrations\/config$/, answer: {} },
  { path: /^\/integrations\/slack$/, shape: blank('workspaceUrl') },
  { path: /^\/integrations\/outlook-app-only$/ },
  { path: /^\/integrations\/outlook-sync$/, shape: (data) => ({ ...part(data), internalEmailDomains: [] }) },
  { path: /^\/integrations\/sf-internal-domains$/, answer: { domains: [] } },
  { path: /^\/integrations\/hubspot$/, shape: (data) => ({
    ...part(blank('tokenHint', 'portalId', 'portalName', 'accountType', 'uiDomain', 'lastCheck')(data, NOBODY)),
    owners: { ...part(part(data)['owners']), unmatchedUsers: [] },
  }) },
  { path: /^\/integrations\/criteriaiq$/, shape: blank('baseUrl', 'apiKeyHint') },
  { path: /^\/integrations\/gong$/, shape: (data) => ({
    ...part(blank('apiBaseUrl', 'credentialHint', 'lastCheck')(data, NOBODY)),
    oauth: part(blank('clientId', 'redirectUri')(part(data)['oauth'], NOBODY)),
    webhook: part(blank('url')(part(data)['webhook'], NOBODY)),
    workspaceIds: [],
    users: { ...part(part(data)['users']), unmatchedUsers: [], manualLinks: [] },
  }) },
  { path: /^\/integrations\/gong\/users$/, answer: [] },
  { path: /^\/integrations\/gong\/transcript-access$/, shape: ofTeam },
  { path: /^\/integrations\/granola$/, shape: blank('keyHint', 'lastCheck') },
  { path: /^\/integrations\/kaia$/, shape: blank('storage', 'secretHint', 'lastCheck') },
  { path: /^\/integrations\/teams-transcripts$/ },
  { path: /^\/email-rules$/ },
  { path: /^\/mcp-config$/ },
  { path: /^\/demos\/settings$/ },
  { path: /^\/ai$/, shape: (data) => ({
    ...part(data),
    providers: without('endpoint', 'apiVersion', 'allowedCustomHost', 'region', 'accessKeyId', 'resource', 'organization', 'lastTestMessage')(part(data)['providers'], NOBODY),
  }) },
  { path: /^\/event-webhooks$/, answer: { webhooks: [], deliveries: [] } },
  { path: /^\/historical-import\/status$/, shape: (data) => {
    const d = part(data)
    return { ...d, state: d['state'] ? { ...part(d['state']), lastError: null } : d['state'], runs: without('error')(d['runs'], NOBODY), exclusions: [], topCreators: [] }
  } },
  // Monitoring
  { path: /^\/activity-health$/, shape: ofUsers },
  { path: /^\/nudge-history$/, shape: ofUsers },
  { path: /^\/teams\/[^/]+\/nudge-dismissals$/ },
  { path: /^\/scheduling$/, shape: (data) => ({ ...part(data), latest: without('message')(part(data)['latest'], NOBODY), recent: without('message')(part(data)['recent'], NOBODY) }) },
]

const NOBODY: AdminVisitor = { teamIds: new Set(), userIds: new Set() }

async function loadVisitor(userId: string): Promise<AdminVisitor> {
  const mine = await db.select({ teamId: teamMembers.teamId }).from(teamMembers).where(eq(teamMembers.userId, userId))
  const teamIds = mine.map((m) => m.teamId)
  const members = teamIds.length > 0
    ? await db.select({ userId: teamMembers.userId }).from(teamMembers).where(inArray(teamMembers.teamId, teamIds))
    : []
  return { teamIds: new Set(teamIds), userIds: new Set(members.map((m) => m.userId)) }
}

/** The team and person a request names, in its path or query, are the visitor's own. */
function staysInDemoTeam(req: Request, visitor: AdminVisitor): boolean {
  const teamId = /^\/teams\/([^/]+)\//.exec(req.path)?.[1]
  if (teamId !== undefined && !visitor.teamIds.has(teamId)) return false
  const userId = /^\/users\/([^/]+)\//.exec(req.path)?.[1]
  if (userId !== undefined && !visitor.userIds.has(userId)) return false
  const asked = req.query['teamId']
  return asked === undefined || asked === '' || asked === 'all' || isIn(visitor.teamIds, asked)
}

/** Runs right after requireAuth on the admin router; does nothing for everyone else. */
export async function adminVisitorView(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.accessLinkId) { next(); return }
  if (req.method !== 'GET') { res.status(403).json({ data: null, error: 'errors.demo_access.read_only', meta: {} }); return }
  const read = VISITOR_READS.find((r) => r.path.test(req.path))
  const visitor = read ? await loadVisitor(req.user!.id) : NOBODY
  if (!read || !staysInDemoTeam(req, visitor)) {
    res.status(403).json({ data: null, error: 'errors.demo_access.not_allowed', meta: {} })
    return
  }
  if (read.answer !== undefined) { res.json({ data: read.answer, error: null, meta: {} }); return }
  req.adminVisitor = visitor
  const { shape } = read
  if (shape) {
    const send = res.json.bind(res)
    res.json = (body: { data?: unknown } | null) => send(
      body && body.data !== null && body.data !== undefined ? { ...body, data: shape(body.data, visitor) } : body,
    )
  }
  next()
}
