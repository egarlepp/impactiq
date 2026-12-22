import { createHash, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { and, desc, eq, gt, inArray, isNotNull, isNull, like, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoAccessLinks, sessions, systemSettings, users } from '../../../../drizzle/schema.js'
import { DEMO_LEADER_EMAIL, DEMO_OKTA_PREFIX } from './generator.js'
import {
  ACCESS_LINK_DAY_CHOICES,
  ACCESS_LINK_LABEL_MAX,
  DEFAULT_ACCESS_LINK_SETTINGS,
  MAX_OPEN_ACCESS_LINKS,
  type AccessLinkDays,
  type AccessLinkSettings,
  type DemoAccessLinkRow,
} from '../../../shared/demoAccessLinks.js'

// Personal access links to the Demo Data leader account (v1.608.0).
//
// Several people share the one demo leader login. Instead of a shared
// password plus one person's authenticator app, an App Admin makes a link per
// person: it names who it is for, signs them in as the demo leader with no
// password or MFA, expires on its own and can be revoked, which also ends the
// sessions it opened. Login History shows the name on every sign-in.
//
// Only the demo leader can be reached this way. The account is found by its
// demo identity (the demo email AND the demo okta id prefix, never a setting a
// user can change), so a link can never sign anyone in as a real account.
// Only the SHA-256 of a token is stored; the token is shown once, at creation.

const TOKEN_BYTES = 32

export function hashAccessToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex')
}

/** The Demo Data leader account, or null when Demo Data has none. */
export async function findDemoLeader(): Promise<{ id: string; disabledAt: Date | null } | null> {
  const [row] = await db
    .select({ id: users.id, disabledAt: users.disabledAt })
    .from(users)
    .where(and(eq(users.email, DEMO_LEADER_EMAIL), like(users.oktaId, `${DEMO_OKTA_PREFIX}%`)))
    .limit(1)
  return row ?? null
}

const SETTINGS_KEY = 'demo_access_links'

const settingsSchema = z.object({ enabled: z.boolean() })

/** Read fresh every time, like the reviewer settings: Off must mean off at once. */
export async function getAccessLinkSettings(): Promise<AccessLinkSettings> {
  const [row] = await db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, SETTINGS_KEY)).limit(1)
  const parsed = settingsSchema.safeParse(row?.value)
  return parsed.success ? parsed.data : DEFAULT_ACCESS_LINK_SETTINGS
}

/** End the open sessions of everyone who came in with a personal link, or of every website reviewer. */
export async function endVisitorSessions(source: DemoAccessLinkRow['source'], now = new Date()): Promise<number> {
  const visitors = db.select({ id: demoAccessLinks.id }).from(demoAccessLinks)
    .where(source === 'website' ? isNotNull(demoAccessLinks.reviewerId) : isNull(demoAccessLinks.reviewerId))
  const ended = await db.update(sessions).set({ revokedAt: now })
    .where(and(inArray(sessions.demoAccessLinkId, visitors), isNull(sessions.revokedAt)))
    .returning({ id: sessions.id })
  return ended.length
}

/** Turn personal links on or off. Off signs out everyone who used one; the links stay and work again once it is on. */
export async function saveAccessLinkSettings(next: AccessLinkSettings): Promise<{ sessionsEnded: number }> {
  await db.insert(systemSettings).values({ key: SETTINGS_KEY, value: next })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value: next, updatedAt: new Date() } })
  return { sessionsEnded: next.enabled ? 0 : await endVisitorSessions('link') }
}

export class AccessLinkError extends Error {
  constructor(readonly code: string, readonly status: number) {
    super(code)
  }
}

function isOpen(row: { revokedAt: Date | null; expiresAt: Date }, now: Date): boolean {
  return !row.revokedAt && row.expiresAt.getTime() > now.getTime()
}

/** Every link, newest first, with its live state and how many sessions it has open. */
export async function listAccessLinks(now = new Date()): Promise<DemoAccessLinkRow[]> {
  const rows = await db
    .select({
      id: demoAccessLinks.id,
      reviewerId: demoAccessLinks.reviewerId,
      label: demoAccessLinks.label,
      createdAt: demoAccessLinks.createdAt,
      createdByName: users.displayName,
      expiresAt: demoAccessLinks.expiresAt,
      revokedAt: demoAccessLinks.revokedAt,
      lastUsedAt: demoAccessLinks.lastUsedAt,
      useCount: demoAccessLinks.useCount,
    })
    .from(demoAccessLinks)
    .leftJoin(users, eq(users.id, demoAccessLinks.createdBy))
    .orderBy(desc(demoAccessLinks.createdAt))
  const open = await db
    .select({ linkId: sessions.demoAccessLinkId, n: sql<string>`count(*)` })
    .from(sessions)
    .where(and(isNull(sessions.revokedAt), gt(sessions.expiresAt, now), sql`${sessions.demoAccessLinkId} IS NOT NULL`))
    .groupBy(sessions.demoAccessLinkId)
  const openBy = new Map(open.map((r) => [r.linkId, Number(r.n)]))
  return rows.map((r) => ({
    id: r.id,
    source: r.reviewerId === null ? 'link' : 'website',
    label: r.label,
    createdAt: r.createdAt.toISOString(),
    createdByName: r.createdByName ?? null,
    expiresAt: r.expiresAt.toISOString(),
    revokedAt: r.revokedAt ? r.revokedAt.toISOString() : null,
    lastUsedAt: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
    useCount: r.useCount,
    status: r.revokedAt ? 'revoked' : r.expiresAt.getTime() > now.getTime() ? 'active' : 'expired',
    openSessions: openBy.get(r.id) ?? 0,
  }))
}

/** Make a link for one person. Returns the row and the raw token, which is never stored. */
export async function createAccessLink(args: { label: string; days: number; createdBy: string; now?: Date }): Promise<{ id: string; token: string; expiresAt: Date }> {
  const now = args.now ?? new Date()
  const label = args.label.trim()
  if (label.length === 0 || label.length > ACCESS_LINK_LABEL_MAX) throw new AccessLinkError('errors.demo_access.label_invalid', 400)
  if (!(ACCESS_LINK_DAY_CHOICES as readonly number[]).includes(args.days)) throw new AccessLinkError('errors.demo_access.days_invalid', 400)
  if (!(await getAccessLinkSettings()).enabled) throw new AccessLinkError('errors.demo_access.off', 409)
  const leader = await findDemoLeader()
  if (!leader) throw new AccessLinkError('errors.demo_access.no_leader', 409)

  const existing = await db.select({ revokedAt: demoAccessLinks.revokedAt, expiresAt: demoAccessLinks.expiresAt }).from(demoAccessLinks)
    .where(isNull(demoAccessLinks.reviewerId))
  if (existing.filter((r) => isOpen(r, now)).length >= MAX_OPEN_ACCESS_LINKS) {
    throw new AccessLinkError('errors.demo_access.too_many', 409)
  }

  const token = randomBytes(TOKEN_BYTES).toString('base64url')
  const expiresAt = new Date(now.getTime() + (args.days as AccessLinkDays) * 24 * 60 * 60 * 1000)
  const [row] = await db.insert(demoAccessLinks).values({
    label,
    tokenHash: hashAccessToken(token),
    createdBy: args.createdBy,
    createdAt: now,
    expiresAt,
  }).returning({ id: demoAccessLinks.id })
  if (!row) throw new AccessLinkError('errors.server', 500)
  return { id: row.id, token, expiresAt }
}

/**
 * Revoke a link and end every session it opened. Null when there is no such open link.
 * A website reviewer (v1.609.0) is only signed out: the website decides who has access,
 * so removing them there is what stops them coming back.
 */
export async function revokeAccessLink(id: string, now = new Date()): Promise<{ label: string; sessionsEnded: number } | null> {
  const [row] = await db
    .update(demoAccessLinks)
    .set({ revokedAt: sql`CASE WHEN ${demoAccessLinks.reviewerId} IS NULL THEN ${now.toISOString()}::timestamptz END` })
    .where(and(eq(demoAccessLinks.id, id), isNull(demoAccessLinks.revokedAt)))
    .returning({ label: demoAccessLinks.label })
  if (!row) return null
  const ended = await db
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.demoAccessLinkId, id), isNull(sessions.revokedAt)))
    .returning({ id: sessions.id })
  return { label: row.label, sessionsEnded: ended.length }
}

/** Remove every link (Demo Data → Remove, or a Reseed without a leader). Their sessions go with them. */
export async function deleteAllAccessLinks(): Promise<number> {
  const rows = await db.delete(demoAccessLinks).returning({ id: demoAccessLinks.id })
  return rows.length
}

/**
 * Check a link's token for sign-in. Returns the demo leader to sign in as and
 * the link, or an error code. Counts the use only when it succeeds.
 */
export async function redeemAccessLink(token: string, now = new Date()): Promise<
  { ok: true; userId: string; linkId: string; label: string; sessionEndsAt: Date } | { ok: false; code: string }
> {
  if (typeof token !== 'string' || token.length < 20 || token.length > 200) return { ok: false, code: 'errors.demo_access.invalid' }
  const [link] = await db
    .select({ id: demoAccessLinks.id, label: demoAccessLinks.label, revokedAt: demoAccessLinks.revokedAt, expiresAt: demoAccessLinks.expiresAt })
    .from(demoAccessLinks)
    .where(eq(demoAccessLinks.tokenHash, hashAccessToken(token)))
    .limit(1)
  if (!link || !isOpen(link, now)) return { ok: false, code: 'errors.demo_access.invalid' }
  if (!(await getAccessLinkSettings()).enabled) return { ok: false, code: 'errors.demo_access.off' }
  const leader = await findDemoLeader()
  if (!leader) return { ok: false, code: 'errors.demo_access.no_leader' }
  if (leader.disabledAt) return { ok: false, code: 'errors.auth.account_disabled' }
  await db
    .update(demoAccessLinks)
    .set({ lastUsedAt: now, useCount: sql`${demoAccessLinks.useCount} + 1` })
    .where(eq(demoAccessLinks.id, link.id))
  return { ok: true, userId: leader.id, linkId: link.id, label: link.label, sessionEndsAt: link.expiresAt }
}
