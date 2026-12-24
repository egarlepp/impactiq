import { db } from '../../db/index.js'
import { activeTypeRowsForTeam, typesVisibleToTeam, typeNamesById, resolveTypeForTeam } from '../keywordRules/scope.js'
import { keywordRules, keywordRuleTeams, teamActivityTypeSubtypes, teams, users, aiClassificationCache } from '../../../../drizzle/schema.js'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { aiAvailability, hashInput, runAi } from './gateway.js'
import { answerSchema, classifySystemPrompt, matchSubtype, parseBatchAnswer, typeReference, type ClassifyType, type EventAnswer } from './classifyPrompt.js'

export interface ClassificationResult {
  // Null only when action === 'mark_non_activity' — that action doesn't
  // suggest a type at all.
  activityTypeId: string | null
  activityTypeName: string | null
  // v1.615.0: AI answers only, and only while the team has Subtypes on.
  subtypeId?: string | null
  subtypeName?: string | null
  confidence: number
  source: 'keyword' | 'user_keyword' | 'private_sensitivity' | 'ai' | 'none'
  matchedKeywords?: string[]
  matchedRuleId?: string
  matchedRuleField?: 'subject' | 'body' | 'both'
  // v1.240.0: what the matched keyword rule wants done. Always
  // 'suggest_type' for AI/no-match results — only a keyword rule can
  // request 'mark_non_activity'.
  action: 'suggest_type' | 'mark_non_activity'
}

// Layer 1: keyword matching
export async function matchKeywords(
  teamId: string,
  subject: string,
  body?: string,
): Promise<ClassificationResult | null> {
  // v1.297.0: resolve applicable rules via the keyword_rule_teams junction
  // table, not keywordRules.teamId directly — same fix and same rationale
  // as evaluateNudges() in services/nudge/engine.ts. keywordRules.teamId is
  // only the "home" team set at creation; admin.ts's list/create/update
  // routes already treat the junction as the actual team-assignment source
  // of truth, so a rule reassigned via "Assign to teams" after creation was
  // silently invisible to real classification for the newly-assigned
  // team(s) while still showing correctly in the admin editor.
  const ruleRows = await db
    .select({ rule: keywordRules })
    .from(keywordRules)
    .innerJoin(keywordRuleTeams, and(eq(keywordRuleTeams.keywordRuleId, keywordRules.id), eq(keywordRuleTeams.teamId, teamId)))
    .where(eq(keywordRules.isActive, true))
    .orderBy(keywordRules.priority)
  const rules = ruleRows.map((r) => r.rule)

  // v1.468.0: a rule shared from another team stores that team's type id,
  // so resolve it to this team's own type of the same name. Before this the
  // shared rule was silently skipped here (its id isn't one of this team's
  // types) while the admin list showed it as assigned.
  const types = (await typesVisibleToTeam(teamId)).filter((t) => t.isActive)
  const storedNames = await typeNamesById(rules.map((r) => r.activityTypeId).filter((x): x is string => !!x))

  for (const rule of rules) {
    const text =
      rule.matchField === 'subject'
        ? subject.toLowerCase()
        : rule.matchField === 'body'
          ? (body ?? '').toLowerCase()
          : `${subject} ${body ?? ''}`.toLowerCase()

    const hits = rule.keywords.filter((kw) => text.includes(kw.toLowerCase()))
    if (hits.length === 0) continue

    // v1.240.0: a mark_non_activity rule never needs a type — it's a
    // classification result in its own right, not "suggest_type with no
    // type". Returning here BEFORE the typeMap lookup also means it can't
    // be silently skipped by the "type isn't active" guard below, which
    // exists only to protect the suggest_type path.
    if (rule.action === 'mark_non_activity') {
      return {
        activityTypeId: null,
        activityTypeName: null,
        confidence: 0.95,
        source: 'keyword',
        matchedKeywords: hits,
        matchedRuleId: rule.id,
        matchedRuleField: rule.matchField as 'subject' | 'body' | 'both',
        action: 'mark_non_activity',
      }
    }

    const resolved = resolveTypeForTeam(rule.activityTypeId, rule.activityTypeId ? storedNames.get(rule.activityTypeId) : undefined, types)
    if (!resolved) continue
    return {
      activityTypeId: resolved.id,
      activityTypeName: resolved.name,
      confidence: 0.95,
      source: 'keyword',
      matchedKeywords: hits,
      matchedRuleId: rule.id,
      matchedRuleField: rule.matchField as 'subject' | 'body' | 'both',
      action: 'suggest_type',
    }
  }

  return null
}

// Layer 1.5: the user's OWN Non-Activity subject keywords (v1.243.0).
//
// Personal counterpart to a team keyword_rule with action='mark_non_activity'.
// Runs AFTER the admin rules — an admin rule that assigns a real activity type
// still wins — but BEFORE the AI classifier, because an explicit instruction
// from the user should outrank a guess.
//
// Subject only, deliberately. The admin rules offer a match_field choice
// because a team ruleset is maintained by someone thinking about precision;
// this is a single comma-separated field a contributor fills in once, and
// matching meeting BODIES from it would silently catch meetings whose subject
// looks nothing like the keyword. That surprise is much worse here, where the
// consequence is a meeting quietly vanishing from the user's own list.
export async function matchUserNonActivity(
  userId: string,
  subject: string,
): Promise<ClassificationResult | null> {
  const [row] = await db
    .select({ keywords: users.nonActivityKeywords })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  const keywords = row?.keywords ?? null
  if (!keywords || keywords.length === 0) return null

  const text = subject.toLowerCase()
  const hits = keywords
    .map((k) => k.trim())
    .filter((k) => k.length > 0 && text.includes(k.toLowerCase()))
  if (hits.length === 0) return null

  return {
    activityTypeId: null,
    activityTypeName: null,
    confidence: 0.95,
    // 'user_keyword' rather than 'keyword' so the card can distinguish "your
    // own rule did this" from "a team rule did this" — otherwise a contributor
    // sees KEYWORD MATCH and goes looking in an admin page they may not even
    // have access to.
    source: 'user_keyword',
    matchedKeywords: hits,
    matchedRuleField: 'subject',
    action: 'mark_non_activity',
  }
}

// Layer "sensitivity" (v1.262.0): Outlook's own privacy marking on the
// event. Distinct from Layer 1.5 above on purpose — the PRD ask was
// explicit that this consult Graph's `sensitivity` field directly, not
// reuse the subject-keyword mechanism, and it's gated by its own per-user
// preference (users.privateMeetingsAsNonActivity, default true) rather
// than a keyword list. Runs between Layer 1 and Layer 1.5: after the
// team's keyword rules (an admin rule assigning a real type still wins,
// same principle as 1.5) but ahead of the user's own subject-keyword
// guesswork, because Outlook's own explicit privacy marking is a more
// deliberate signal than a heuristic subject match.
export async function matchPrivateSensitivity(
  userId: string,
  sensitivity: string | null | undefined,
): Promise<ClassificationResult | null> {
  if (sensitivity !== 'private' && sensitivity !== 'confidential') return null
  const [row] = await db
    .select({ enabled: users.privateMeetingsAsNonActivity })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!row?.enabled) return null
  return {
    activityTypeId: null,
    activityTypeName: null,
    confidence: 0.95,
    source: 'private_sensitivity',
    action: 'mark_non_activity',
  }
}

// Layer 2: AI classification (AI Assistant, CLAUDE.md §14). Answers are
// cached per team in ai_classification_cache, keyed on the provider, model,
// the team's active types with their Guide text and Subtypes (v1.615.0), and
// the event text, so a calendar sync doesn't ask
// the AI about the same meeting twice. A cached null type means "nothing
// fits" and is reused too.
export async function classifyWithAI(
  teamId: string,
  subject: string,
  body?: string,
  requestedBy?: string | null,
): Promise<ClassificationResult | null> {
  const [result] = await classifyManyWithAI(teamId, [{ subject, body }], requestedBy)
  return result ?? null
}

export interface ClassifyItem {
  subject: string
  body?: string | null | undefined
}

// Most meetings one AI request covers. A week of unmatched meetings fits in
// one; a bigger set is split so one answer stays well inside the token limit.
export const CLASSIFY_BATCH_SIZE = 40

/**
 * Classifies several events in as few AI requests as possible (v1.473.0): a
 * calendar sync used to send one request per unmatched meeting. Cached events
 * are answered from ai_classification_cache; the rest go in one request per
 * CLASSIFY_BATCH_SIZE, logged with item_count so Usage shows how many meetings
 * it covered. Results come back in input order, null where nothing fits or AI
 * is unavailable.
 */
export async function classifyManyWithAI(
  teamId: string,
  items: ClassifyItem[],
  requestedBy?: string | null,
): Promise<Array<ClassificationResult | null>> {
  const results: Array<ClassificationResult | null> = items.map(() => null)
  if (items.length === 0) return results
  const availability = await aiAvailability('activity_classify', requestedBy)
  if (!availability.ok) return results
  const provider = availability.provider

  const types = await classifyTypesForTeam(teamId)
  if (types.length === 0) return results
  const [team] = await db.select({ distinctions: teams.guideDistinctions }).from(teams).where(eq(teams.id, teamId)).limit(1)
  const reference = typeReference(types, team?.distinctions ?? null)

  const prepared = items.map((item) => {
    const bodyExcerpt = (item.body ?? '').slice(0, 500)
    return {
      subject: item.subject,
      bodyExcerpt,
      inputHash: hashInput({ providerId: provider.id, model: provider.model, reference, subject: item.subject, body: bodyExcerpt }),
    }
  })

  const hashes = [...new Set(prepared.map((p) => p.inputHash))]
  const cachedRows = await db
    .select()
    .from(aiClassificationCache)
    .where(and(eq(aiClassificationCache.teamId, teamId), inArray(aiClassificationCache.inputHash, hashes)))
  const cachedByHash = new Map(cachedRows.map((r) => [r.inputHash, r]))
  if (cachedRows.length > 0) {
    await db.update(aiClassificationCache)
      .set({ hitCount: sql`${aiClassificationCache.hitCount} + 1`, lastUsedAt: new Date() })
      .where(inArray(aiClassificationCache.id, cachedRows.map((r) => r.id)))
  }

  const toResult = (typeId: string | null, subtypeId: string | null, confidence: number): ClassificationResult | null => {
    const hit = typeId ? types.find((t) => t.id === typeId) : undefined
    if (!hit) return null
    const subtype = subtypeId ? hit.subtypes.find((x) => x.id === subtypeId) : undefined
    return {
      activityTypeId: hit.id, activityTypeName: hit.name, subtypeId: subtype?.id ?? null, subtypeName: subtype?.name ?? null,
      confidence, source: 'ai', action: 'suggest_type',
    }
  }

  // Events still to ask about, one entry per distinct text (two meetings with
  // the same subject and body share one answer).
  const pending = new Map<string, { subject: string; bodyExcerpt: string; indexes: number[] }>()
  prepared.forEach((p, i) => {
    const cached = cachedByHash.get(p.inputHash)
    if (cached) {
      results[i] = toResult(cached.activityTypeId, cached.activityTypeSubtypeId, Number(cached.confidence ?? 0.7))
      return
    }
    const entry = pending.get(p.inputHash)
    if (entry) entry.indexes.push(i)
    else pending.set(p.inputHash, { subject: p.subject, bodyExcerpt: p.bodyExcerpt, indexes: [i] })
  })

  const queue = [...pending.entries()]
  for (let start = 0; start < queue.length; start += CLASSIFY_BATCH_SIZE) {
    const batch = queue.slice(start, start + CLASSIFY_BATCH_SIZE)
    const answers = await classifyBatch(types, reference, batch.map(([, e]) => e), requestedBy ?? null)
    if (!answers) continue
    const rows: Array<typeof aiClassificationCache.$inferInsert> = []
    batch.forEach(([hash, entry], n) => {
      const answer = answers.get(n)
      if (!answer) return
      const name = answer.activityType?.toLowerCase() ?? null
      const match = name ? types.find((t) => t.name.toLowerCase() === name) : undefined
      const subtype = match ? matchSubtype(match, answer.subtype) : null
      const confidence = Math.min(1, Math.max(0, answer.confidence))
      rows.push({ teamId, inputHash: hash, providerId: provider.id, activityTypeId: match?.id ?? null, activityTypeSubtypeId: subtype?.id ?? null, confidence: confidence.toFixed(3) })
      for (const i of entry.indexes) results[i] = toResult(match?.id ?? null, subtype?.id ?? null, confidence)
    })
    if (rows.length > 0) await db.insert(aiClassificationCache).values(rows).onConflictDoNothing()
  }
  return results
}

// The team's active types (its own and those shared to it) with the Guide text
// that describes them, and their Subtypes while the team uses Subtypes.
async function classifyTypesForTeam(teamId: string): Promise<ClassifyType[]> {
  const rows = await activeTypeRowsForTeam(teamId)
  if (rows.length === 0) return []
  const [team] = await db.select({ subtypesEnabled: teams.subtypesEnabled }).from(teams).where(eq(teams.id, teamId)).limit(1)
  const subtypes = team?.subtypesEnabled
    ? await db.select({ id: teamActivityTypeSubtypes.id, name: teamActivityTypeSubtypes.name, typeId: teamActivityTypeSubtypes.teamActivityTypeId })
      .from(teamActivityTypeSubtypes)
      .where(inArray(teamActivityTypeSubtypes.teamActivityTypeId, rows.map((t) => t.id)))
      .orderBy(asc(teamActivityTypeSubtypes.sortOrder), asc(teamActivityTypeSubtypes.name))
    : []
  return rows.map((t) => ({
    id: t.id, name: t.name, useThisWhen: t.useThisWhen, examples: t.examples,
    subtypes: subtypes.filter((x) => x.typeId === t.id).map((x) => ({ id: x.id, name: x.name })),
  }))
}

// One AI request for up to CLASSIFY_BATCH_SIZE events. Returns each answer by
// its position in `events`, or null when the request failed. An event the
// answer leaves out is simply not cached, so the next sync asks again.
async function classifyBatch(
  types: ClassifyType[],
  reference: string,
  events: Array<{ subject: string; bodyExcerpt: string }>,
  requestedBy: string | null,
): Promise<Map<number, EventAnswer> | null> {
  const listing = events
    .map((e, n) => `Event ${n + 1}\nSubject: ${e.subject}${e.bodyExcerpt ? `\nBody: ${e.bodyExcerpt}` : ''}`)
    .join('\n\n')
  const withSubtypes = types.some((t) => t.subtypes.length > 0)
  const result = await runAi({
    feature: 'activity_classify',
    requestedBy,
    itemCount: events.length,
    effort: 'low',
    maxTokens: 2000 + events.length * 80,
    system: classifySystemPrompt(reference, withSubtypes),
    user: listing,
    json: { name: 'activity_classifications', schema: answerSchema(types, withSubtypes) },
  })
  if (!result.ok) return null
  return parseBatchAnswer(result.text, events.length)
}
