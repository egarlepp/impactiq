import { createPublicKey, verify, type KeyObject } from 'node:crypto'
import { z } from 'zod'
import { eq, lt, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoAccessLinks, demoAccessUsedPasses, systemSettings } from '../../../../drizzle/schema.js'
import { ACCESS_LINK_LABEL_MAX } from '../../../shared/demoAccessLinks.js'
import {
  DEFAULT_REVIEWER_ACCESS, REVIEWER_PASS_AUDIENCE, REVIEWER_PASS_CLOCK_SKEW_SECONDS, REVIEWER_PASS_MAX_SECONDS,
  REVIEWER_SESSION_MAX_MS, type ReviewerAccessSettings,
} from '../../../shared/reviewerPass.js'
import { endVisitorSessions, findDemoLeader } from './accessLinks.js'

// Reviewer passes (v1.609.0, docs/reviewer-access.md). A pass is a compact JWT
// signed with Ed25519 ({ alg: 'EdDSA' }) by the website that keeps the reviewer
// list. ImpactIQ holds only the public key, so nothing here can make a pass.
// The algorithm is fixed: the header never chooses how the pass is checked.

/**
 * Whether this install offers reviewer access at all (v1.610.0). Few installs have
 * a website that signs passes, so unless the server sets DEMO_REVIEWER_ACCESS=on the
 * card is hidden, its settings can't be changed and every pass is refused.
 */
export function reviewerAccessOffered(): boolean {
  return process.env['DEMO_REVIEWER_ACCESS']?.trim().toLowerCase() === 'on'
}

/** At startup: an install that no longer offers reviewer access keeps no reviewer signed in. */
export async function endReviewerSessionsIfNotOffered(): Promise<number> {
  return reviewerAccessOffered() ? 0 : endVisitorSessions('website')
}

const SETTINGS_KEY = 'reviewer_access'

const settingsSchema = z.object({ enabled: z.boolean(), publicKey: z.string().nullable() })

/** Read fresh every time: it is asked for only at a sign-in or on the admin card, and Off must mean off at once. */
export async function getReviewerAccess(): Promise<ReviewerAccessSettings> {
  const [row] = await db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, SETTINGS_KEY)).limit(1)
  const parsed = settingsSchema.safeParse(row?.value)
  return parsed.success ? parsed.data : DEFAULT_REVIEWER_ACCESS
}

/** Save the settings. Turning it off, or changing the key, signs out everyone who came in with a pass. */
export async function saveReviewerAccess(next: ReviewerAccessSettings): Promise<{ sessionsEnded: number }> {
  const before = await getReviewerAccess()
  await db.insert(systemSettings).values({ key: SETTINGS_KEY, value: next })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value: next, updatedAt: new Date() } })
  if (next.enabled && next.publicKey === before.publicKey) return { sessionsEnded: 0 }
  return { sessionsEnded: await endVisitorSessions('website') }
}

function ed25519PublicKey(pem: string): KeyObject | null {
  try {
    const key = createPublicKey(pem)
    return key.asymmetricKeyType === 'ed25519' ? key : null
  } catch {
    return null
  }
}

/**
 * The key an admin pasted, as PEM. Takes PEM or the bare base64 of it. A private
 * key is refused by name: it must stay on the website, and createPublicKey()
 * would otherwise accept it and quietly work.
 */
export function readPublicKey(input: string): { ok: true; pem: string } | { ok: false; code: string } {
  const text = input.trim()
  if (/PRIVATE KEY/i.test(text)) return { ok: false, code: 'errors.reviewer_access.private_key' }
  const pem = text.includes('BEGIN') ? text : `-----BEGIN PUBLIC KEY-----\n${text.replace(/\s+/g, '')}\n-----END PUBLIC KEY-----`
  const key = ed25519PublicKey(pem)
  if (!key) return { ok: false, code: 'errors.reviewer_access.key_invalid' }
  return { ok: true, pem: key.export({ type: 'spki', format: 'pem' }).toString().trim() }
}

const claimsSchema = z.object({
  aud: z.literal(REVIEWER_PASS_AUDIENCE),
  /** The reviewer's id on the website. */
  sub: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(200),
  iat: z.number().int(),
  exp: z.number().int(),
  /** Unique per pass, so it works once. */
  jti: z.string().min(16).max(100),
  /** When the reviewer's access ends, in seconds. */
  access_ends: z.number().int(),
})
export type ReviewerClaims = z.infer<typeof claimsSchema>

function decodePart(part: string): unknown {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
}

/** The claims of a genuine, current pass for this app, or null. Doesn't look at whether it was used. */
export function verifyReviewerPass(pass: string, publicKeyPem: string, now: Date): ReviewerClaims | null {
  const parts = pass.split('.')
  if (parts.length !== 3) return null
  const [header, payload, signature] = parts as [string, string, string]
  const key = ed25519PublicKey(publicKeyPem)
  if (!key) return null
  try {
    if (!verify(null, Buffer.from(`${header}.${payload}`), key, Buffer.from(signature, 'base64url'))) return null
    if (!z.object({ alg: z.literal('EdDSA') }).safeParse(decodePart(header)).success) return null
    const parsed = claimsSchema.safeParse(decodePart(payload))
    if (!parsed.success) return null
    const claims = parsed.data
    const t = now.getTime() / 1000
    if (claims.exp <= claims.iat || claims.exp - claims.iat > REVIEWER_PASS_MAX_SECONDS) return null
    if (claims.iat > t + REVIEWER_PASS_CLOCK_SKEW_SECONDS || claims.exp <= t - REVIEWER_PASS_CLOCK_SKEW_SECONDS) return null
    if (claims.access_ends <= t) return null
    return claims
  } catch {
    return null
  }
}

/**
 * Check a pass for sign-in and use it up. Returns the demo leader to sign in as,
 * the reviewer's row and when their session must end, or an error code.
 */
export async function redeemReviewerPass(pass: string, now = new Date()): Promise<
  { ok: true; userId: string; linkId: string; label: string; sessionEndsAt: Date } | { ok: false; code: string }
> {
  const invalid = { ok: false, code: 'errors.reviewer_access.invalid' } as const
  if (!reviewerAccessOffered()) return invalid
  const settings = await getReviewerAccess()
  if (!settings.enabled || !settings.publicKey) return invalid
  const claims = verifyReviewerPass(pass, settings.publicKey, now)
  if (!claims) return invalid
  const leader = await findDemoLeader()
  if (!leader) return { ok: false, code: 'errors.demo_access.no_leader' }
  if (leader.disabledAt) return { ok: false, code: 'errors.auth.account_disabled' }

  // Single use: the insert itself decides, so two requests with one pass can't
  // both win. Kept past the clock allowance, after which the pass is refused anyway.
  await db.delete(demoAccessUsedPasses).where(lt(demoAccessUsedPasses.expiresAt, now))
  const used = await db.insert(demoAccessUsedPasses)
    .values({ passId: claims.jti, expiresAt: new Date((claims.exp + REVIEWER_PASS_CLOCK_SKEW_SECONDS + 1) * 1000) })
    .onConflictDoNothing().returning({ passId: demoAccessUsedPasses.passId })
  if (used.length === 0) return invalid

  const label = claims.name.slice(0, ACCESS_LINK_LABEL_MAX)
  const accessEnds = new Date(claims.access_ends * 1000)
  const [row] = await db.insert(demoAccessLinks)
    .values({ reviewerId: claims.sub, label, createdAt: now, expiresAt: accessEnds, lastUsedAt: now, useCount: 1 })
    .onConflictDoUpdate({
      target: demoAccessLinks.reviewerId,
      set: { label, expiresAt: accessEnds, lastUsedAt: now, useCount: sql`${demoAccessLinks.useCount} + 1` },
    })
    .returning({ id: demoAccessLinks.id })
  const sessionEndsAt = new Date(Math.min(now.getTime() + REVIEWER_SESSION_MAX_MS, accessEnds.getTime()))
  return { ok: true, userId: leader.id, linkId: row!.id, label, sessionEndsAt }
}
