import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { and, desc, eq, gte, inArray, isNotNull, lte, sql, type SQL } from 'drizzle-orm'
import { db } from '../db/index.js'
import { demoRoles, demoSteps, demos } from '../../../drizzle/schema.js'
import { getAccessibleTeamIds } from '../middleware/rbac.js'
import { canSeeDemo, demosAccess, readableDemoTeams, seesTeamDemos } from '../services/demos/access.js'
import { isDemosEnabled } from '../services/demos/settings.js'
import { stepsOfferedFor } from '../services/playbooks/useCases.js'
import { searchDocs } from '../services/docSources/search.js'
import { shapeDemoRole } from '../services/demos/personas.js'
import { summarize } from './demos.js'
import { buildDemoLibrary, publishedProductIds } from './demoLibrary.js'
import { demoLiveState, demoNeedsReview } from '../../shared/demoBoard.js'
import { buildDemoPlan } from '../../shared/demoPlan.js'
import { filterLibraryProduct, libraryItemCount, libraryWords, DEMO_LIBRARY_QUERY_MAX, type DemoLibraryProduct } from '../../shared/demoLibrary.js'
import { DOC_SNIPPET_END, DOC_SNIPPET_START } from '../../shared/docSources.js'
import type { DemoSummary } from '../../shared/demoRecord.js'
import type { DemoRole } from '../../shared/demoContent.js'

// Read-only MCP tools for Demos, Playbooks and copied documentation (v1.556.0), registered by routes/mcp.ts.
//
// They answer exactly what the caller could read in the app, through the same helpers:
// - Demos must be on (Admin → Integrations → Demo Settings) and the caller needs the "demos" page key, as for the
//   Demos page and the Demo Library.
// - demos.list / demos.get read through summarize() (routes/demos.ts), so a teammate's linked activity names follow
//   the page's rule (submitted or the caller's own). Never sent, as for demo event webhooks: notes, step notes, review
//   text, people on the call, the prep brief, coaching and scores. No transcript is read.
// - playbooks.search reads buildDemoLibrary(): approved content of the team's published products only.
// - docs.search is the Demo Library's documentation search: Postgres full-text search, no AI call.

export const MCP_DEMO_TOOLS = ['demos.list', 'demos.get', 'playbooks.search', 'docs.search'] as const

type Gate = { ok: true } | { ok: false; error: 'demos_off' | 'no_access' }

async function demosGate(userId: string): Promise<Gate> {
  if (!(await isDemosEnabled())) return { ok: false, error: 'demos_off' }
  if (!(await demosAccess(userId)).hasPage) return { ok: false, error: 'no_access' }
  return { ok: true }
}

// ── demos.list / demos.get ───────────────────────────────────────────────────

export interface McpDemo {
  id: string
  title: string
  status: DemoSummary['status']
  ownerName: string
  isOwner: boolean
  teamId: string
  scheduledStart: string | null
  meetingMinutes: number | null
  products: string[]
  subtypeName: string | null
  crm: { whatType: string | null; whatName: string | null; accountName: string | null; salesStage: string | null; forecastCategory: string | null; amount: number | null; closeDate: string | null } | null
  /** Live or Paused with the seconds in that state, while the demo is being presented; null otherwise. */
  live: { state: 'live' | 'paused'; seconds: number } | null
  runStartedAt: string | null
  runEndedAt: string | null
  needsReview: boolean
  /** The review (v1.582.0): its disposition and what the Assessment and Sentiment count as, never their wording. */
  disposition: DemoSummary['disposition']
  assessment: string | null
  sentiment: string | null
  reviewedAt: string | null
  wrappedUpAt: string | null
}

/** What an MCP client gets of a demo: no notes, review text, people or scores. */
export function mcpDemoOf(d: DemoSummary, now: Date): McpDemo {
  return {
    id: d.id,
    title: d.title,
    status: d.status,
    ownerName: d.ownerName,
    isOwner: d.isOwner,
    teamId: d.teamId,
    scheduledStart: d.scheduledStart,
    meetingMinutes: d.meetingMinutes,
    products: d.products.map((p) => p.name),
    subtypeName: d.subtypeName,
    crm: d.crm
      ? {
        whatType: d.crm.whatType, whatName: d.crm.whatName, accountName: d.crm.accountName,
        salesStage: d.crm.salesStage, forecastCategory: d.crm.forecastCategory, amount: d.crm.amount, closeDate: d.crm.closeDate,
      }
      : null,
    live: demoLiveState(d, now),
    runStartedAt: d.runStartedAt,
    runEndedAt: d.runEndedAt,
    needsReview: demoNeedsReview(d, now),
    disposition: d.disposition,
    assessment: d.assessment?.category ?? null,
    sentiment: d.sentiment?.category ?? null,
    reviewedAt: d.reviewedAt,
    wrappedUpAt: d.wrappedUpAt,
  }
}

export const DEMOS_LIST_STATES = ['any', 'in_progress', 'upcoming', 'needs_review', 'reviewed'] as const
export type DemosListState = (typeof DEMOS_LIST_STATES)[number]

export interface DemosListInput {
  scope: 'mine' | 'team'
  state: DemosListState
  from?: string | undefined
  to?: string | undefined
  limit: number
}

function inState(d: McpDemo, state: DemosListState, now: Date): boolean {
  switch (state) {
    case 'any': return true
    case 'in_progress': return d.live !== null
    case 'needs_review': return d.needsReview
    case 'reviewed': return d.reviewedAt !== null
    case 'upcoming': return d.live === null && d.runStartedAt === null && d.reviewedAt === null
      && d.scheduledStart !== null && Date.parse(d.scheduledStart) > now.getTime()
  }
}

export async function mcpDemosList(userId: string, input: DemosListInput, now: Date = new Date()) {
  const gate = await demosGate(userId)
  if (!gate.ok) return { data: [], count: 0, error: gate.error }
  const access = await demosAccess(userId)
  if (input.scope === 'team' && !seesTeamDemos(access)) return { data: [], count: 0, error: 'no_access' }
  const teams = readableDemoTeams(access)
  const clauses: SQL[] = []
  if (input.scope === 'mine') clauses.push(eq(demos.userId, userId))
  else if (teams !== 'all') {
    if (teams.length === 0) return { data: [], count: 0 }
    clauses.push(inArray(demos.teamId, teams))
  }
  const when = sql`coalesce(${demos.scheduledStart}, ${demos.createdAt})`
  if (input.from) clauses.push(gte(when, sql`${new Date(input.from).toISOString()}::timestamptz`))
  if (input.to) clauses.push(lte(when, sql`${new Date(input.to).toISOString()}::timestamptz`))
  // A state filter reads more rows than it returns, so it looks a little further back.
  const read = input.state === 'any' ? input.limit : Math.min(input.limit * 4, 400)
  const rows = await db.select().from(demos).where(clauses.length > 0 ? and(...clauses) : undefined).orderBy(desc(when)).limit(read)
  const data = (await summarize(rows, userId))
    .map((d) => mcpDemoOf(d, now))
    .filter((d) => inState(d, input.state, now))
    .slice(0, input.limit)
  return { data, count: data.length }
}

export async function mcpDemoGet(userId: string, id: string, now: Date = new Date()) {
  const gate = await demosGate(userId)
  if (!gate.ok) return { data: null, error: gate.error }
  const [row] = await db.select().from(demos).where(eq(demos.id, id)).limit(1)
  // A demo the caller may not see answers the same as one that does not exist.
  if (!row || !canSeeDemo(await demosAccess(userId), userId, row)) return { data: null, error: 'not_found' }
  const [summary] = await summarize([row], userId)
  const productIds = summary!.products.map((p) => p.id)
  const steps = productIds.length === 0 ? [] : await db.select({
    id: demoSteps.id, productId: demoSteps.productId, title: demoSteps.title, durationMinutes: demoSteps.durationMinutes,
    optional: demoSteps.optional, role: demoSteps.role, position: demoSteps.position, useCaseId: demoSteps.useCaseId,
  }).from(demoSteps).where(stepsOfferedFor(productIds))
  // The plan follows the presenter's script when one is picked (v1.571.0), as the Demos page shows it.
  const plan = buildDemoPlan(productIds, steps, row.meetingMinutes, summary!.script)
  const productName = new Map(summary!.products.map((p) => [p.id, p.name]))
  return {
    data: {
      ...mcpDemoOf(summary!, now),
      personas: summary!.roles,
      painLabel: summary!.painLabel,
      expectedOutcomes: summary!.expectedOutcomes,
      customOutcomes: summary!.customOutcomes.map((o) => o.label),
      plan: {
        meetingMinutes: plan.meetingMinutes,
        plannedMinutes: plan.plannedMinutes,
        followsScript: plan.scripted,
        steps: plan.steps.map((s) => ({ title: s.title, product: s.productId === null ? null : productName.get(s.productId) ?? null, minutes: s.durationMinutes, role: s.role, optional: s.optional })),
        cut: plan.cut.map((c) => ({ title: c.step.title, reason: c.reason })),
      },
    },
  }
}

// ── playbooks.search ─────────────────────────────────────────────────────────

export const PLAYBOOK_KINDS = [
  'use_cases', 'steps', 'discovery', 'objections', 'competitors', 'rescue', 'value_statements', 'stories', 'open_questions', 'personas',
] as const
export type PlaybookKind = (typeof PLAYBOOK_KINDS)[number]

const PRODUCT_KIND: Record<Exclude<PlaybookKind, 'personas'>, keyof DemoLibraryProduct> = {
  use_cases: 'useCases', steps: 'steps', discovery: 'discovery', objections: 'objections', competitors: 'competitors',
  rescue: 'rescue', value_statements: 'valueStatements', stories: 'stories', open_questions: 'openQuestions',
}

/** A product's matches, each kind cut to `perKind` items and only the kinds asked for. */
export function playbookMatches(p: DemoLibraryProduct, q: string, kinds: readonly PlaybookKind[], perKind: number) {
  const hit = filterLibraryProduct(p, q)
  if (libraryItemCount(hit) === 0) return null
  const out: Record<string, unknown> = { productId: p.id, product: p.name }
  let any = false
  for (const kind of kinds) {
    if (kind === 'personas') continue
    const list = hit[PRODUCT_KIND[kind]] as readonly unknown[]
    if (list.length === 0) continue
    out[kind] = list.slice(0, perKind)
    any = true
  }
  if (kinds.includes('steps') && hit.closingQuestion.trim()) { out['closingQuestion'] = hit.closingQuestion; any = true }
  return any ? out : null
}

/** Approved personas whose name or profile has every word of the search. */
export function matchPersonas(rows: readonly DemoRole[], q: string): DemoRole[] {
  const words = libraryWords(q)
  return rows.filter((r) => {
    const text = [r.label, r.groupLabel, r.goals, r.context, r.frustrations].join('\n').toLowerCase()
    return words.every((w) => text.includes(w))
  })
}

export interface PlaybooksSearchInput {
  q: string
  teamId?: string | undefined
  kinds?: readonly PlaybookKind[] | undefined
  limit: number
}

export async function mcpPlaybooksSearch(userId: string, input: PlaybooksSearchInput) {
  const gate = await demosGate(userId)
  if (!gate.ok) return { data: { products: [], personas: [] }, error: gate.error }
  const teamIds = await getAccessibleTeamIds(userId)
  if (input.teamId && !teamIds.includes(input.teamId)) return { data: { products: [], personas: [] }, error: 'team_not_accessible' }
  const kinds = input.kinds && input.kinds.length > 0 ? input.kinds : PLAYBOOK_KINDS
  const seen = new Set<string>()
  const products: Record<string, unknown>[] = []
  for (const teamId of input.teamId ? [input.teamId] : teamIds) {
    for (const p of await buildDemoLibrary(teamId)) {
      if (seen.has(p.id)) continue
      seen.add(p.id)
      const m = playbookMatches(p, input.q, kinds, input.limit)
      if (m) products.push(m)
    }
  }
  const personas = kinds.includes('personas')
    ? matchPersonas((await db.select().from(demoRoles).where(isNotNull(demoRoles.approvedAt))).map((r) => shapeDemoRole(r)), input.q)
      .slice(0, input.limit)
      .map((r) => ({ label: r.label, groupLabel: r.groupLabel, goals: r.goals, context: r.context, frustrations: r.frustrations }))
    : []
  return { data: { products, personas } }
}

// ── docs.search ──────────────────────────────────────────────────────────────

/** Matched words come back in **bold** instead of the app's own markers. */
export const plainSnippet = (s: string): string => s.split(DOC_SNIPPET_START).join('**').split(DOC_SNIPPET_END).join('**')

export interface DocsSearchInput {
  q: string
  teamId?: string | undefined
  productId?: string | undefined
  limit: number
}

export async function mcpDocsSearch(userId: string, input: DocsSearchInput) {
  const gate = await demosGate(userId)
  if (!gate.ok) return { data: [], count: 0, error: gate.error }
  const teamIds = await getAccessibleTeamIds(userId)
  if (input.teamId && !teamIds.includes(input.teamId)) return { data: [], count: 0, error: 'team_not_accessible' }
  const published = new Set<string>()
  for (const teamId of input.teamId ? [input.teamId] : teamIds) for (const id of await publishedProductIds(teamId)) published.add(id)
  // Only a product the library shows the caller: a draft, retired or other team's product answers like a missing one.
  if (input.productId && !published.has(input.productId)) return { data: [], count: 0, error: 'not_found' }
  const productIds = input.productId ? [input.productId] : [...published]
  const hits = await searchDocs(input.q, { productIds, limit: input.limit })
  const data = hits.map((h) => ({ source: h.sourceName, title: h.title, heading: h.heading, url: h.url, snippet: plainSnippet(h.snippet) }))
  return { data, count: data.length }
}

// ── Registration ─────────────────────────────────────────────────────────────

const json = (payload: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(payload) }] })
const query = z.string().trim().min(2).max(DEMO_LIBRARY_QUERY_MAX)

export function registerDemoTools(server: McpServer, context: { userId: string }): void {
  server.registerTool('demos.list', {
    description: "List demos the calling user can read on the Demos page: their own (scope 'mine') or their teams' (scope 'team', default). Each demo has its title, owner, time, products, the linked deal's names and stage, Live/Paused with seconds in that state while it is being presented, whether it needs its review, and its review (disposition: completed, no_show or cancelled, plus what its Technical Assessment and Technical Sentiment count as). Filter by state (in_progress, upcoming, needs_review, reviewed) and by from/to on the meeting time. No notes, review text, people on the call or scores. Needs Demos turned on. Read-only.",
    inputSchema: {
      scope: z.enum(['mine', 'team']).default('team'),
      state: z.enum(DEMOS_LIST_STATES).default('any'),
      from: z.string().datetime().optional(),
      to: z.string().datetime().optional(),
      limit: z.number().int().min(1).max(100).default(25),
    },
  }, async (args) => json(await mcpDemosList(context.userId, args)))

  server.registerTool('demos.get', {
    description: "One demo by id, as demos.list shows it, plus its personas, pain, expected next steps and run plan (steps with minutes, in the presenter's script order when one is picked, and the steps left out: cut for time, or not in the script). Only a demo the caller can read on the Demos page. Read-only.",
    inputSchema: { id: z.string().uuid() },
  }, async ({ id }) => json(await mcpDemoGet(context.userId, id)))

  server.registerTool('playbooks.search', {
    description: "Search approved Playbooks content the way the Demo Library does, across the published products of the caller's teams (or one team): use cases, demo steps, discovery questions, objections, competitor cards, Rescue Me answers, value statements, stories, open-ended questions and personas. Every word of q must appear in the same item. Optional kinds narrows what is searched; limit caps items per kind. Needs Demos turned on. Read-only, no AI call.",
    inputSchema: {
      q: query,
      teamId: z.string().uuid().optional(),
      kinds: z.array(z.enum(PLAYBOOK_KINDS)).max(PLAYBOOK_KINDS.length).optional(),
      limit: z.number().int().min(1).max(50).default(10),
    },
  }, async (args) => json(await mcpPlaybooksSearch(context.userId, args)))

  server.registerTool('docs.search', {
    description: "Full-text search of the documentation copied into ImpactIQ (Playbooks → Documentation Sources) for the published products of the caller's teams, or one team or product. Returns source, page title, heading, URL and a snippet with the matched words in **bold**. Needs Demos turned on. Read-only, no AI call.",
    inputSchema: {
      q: query,
      teamId: z.string().uuid().optional(),
      productId: z.string().uuid().optional(),
      limit: z.number().int().min(1).max(20).default(6),
    },
  }, async (args) => json(await mcpDocsSearch(context.userId, args)))
}
