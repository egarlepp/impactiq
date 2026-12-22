// Reviewer passes (v1.609.0, docs/reviewer-access.md): a website that keeps a
// list of reviewers signs a short, single-use pass; ImpactIQ checks it with the
// website's public key and opens the demo leader account under that person's
// name. The website is the only place access is given or removed.
// Server: services/demo/reviewerPass.ts. Admin UI: admin/ReviewerAccessCard.tsx.

/** The `aud` a pass for ImpactIQ carries. A pass for another app is refused. */
export const REVIEWER_PASS_AUDIENCE = 'impactiq'

/** Longest a pass may be valid for, from `iat` to `exp`. */
export const REVIEWER_PASS_MAX_SECONDS = 120

/** Allowed difference between the website's clock and ours. */
export const REVIEWER_PASS_CLOCK_SKEW_SECONDS = 30

/** A reviewer's session ends after this long, however active, or at their end date if sooner. */
export const REVIEWER_SESSION_MAX_MS = 8 * 60 * 60 * 1000

/** Like an access link, the pass travels in the URL fragment, which never reaches a server log. */
export const REVIEWER_PASS_HASH_KEY = 'demo-pass'

export interface ReviewerAccessSettings {
  enabled: boolean
  /** The website's Ed25519 public key as PEM, or null when none is saved. Not a secret. */
  publicKey: string | null
}

export const DEFAULT_REVIEWER_ACCESS: ReviewerAccessSettings = { enabled: false, publicKey: null }
