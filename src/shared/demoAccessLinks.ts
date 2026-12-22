// Personal access links to the Demo Data leader account (v1.608.0).
// Server: services/demo/accessLinks.ts. Admin UI: admin/DemoAccessLinks.tsx.

/** How long a new link lasts, in days. */
export const ACCESS_LINK_DAY_CHOICES = [1, 7, 30] as const
export type AccessLinkDays = (typeof ACCESS_LINK_DAY_CHOICES)[number]
export const DEFAULT_ACCESS_LINK_DAYS: AccessLinkDays = 7

/** Longest name a link can carry. */
export const ACCESS_LINK_LABEL_MAX = 80

/** Most links that can be open (not expired, not revoked) at once. */
export const MAX_OPEN_ACCESS_LINKS = 25

/**
 * The link travels in the URL fragment of the sign-in page, which browsers
 * never send to the server, so it stays out of access logs and Referer headers.
 */
export const ACCESS_LINK_HASH_KEY = 'demo-access'

export type AccessLinkStatus = 'active' | 'expired' | 'revoked'

export interface DemoAccessLinkRow {
  id: string
  /** `link` was made in Admin; `website` is a reviewer who came in with a signed pass (shared/reviewerPass.ts). */
  source: 'link' | 'website'
  label: string
  createdAt: string
  createdByName: string | null
  expiresAt: string
  revokedAt: string | null
  lastUsedAt: string | null
  useCount: number
  status: AccessLinkStatus
  /** Sessions this link has signed in that are still open. */
  openSessions: number
}

/**
 * The sign-in URL for a token: the app's home with the token in the fragment.
 * Signed out, the sign-in page reads it and signs the person in. `origin` has
 * no trailing slash (window.location.origin).
 */
export function accessLinkUrl(origin: string, token: string): string {
  return `${origin}/#${ACCESS_LINK_HASH_KEY}=${encodeURIComponent(token)}`
}

/** The value of `key` in a location hash (`#demo-access=...`), or null. */
export function accessTokenFromHash(hash: string, key: string = ACCESS_LINK_HASH_KEY): string | null {
  const body = hash.startsWith('#') ? hash.slice(1) : hash
  for (const part of body.split('&')) {
    const eq = part.indexOf('=')
    if (eq <= 0) continue
    if (part.slice(0, eq) !== key) continue
    try {
      const value = decodeURIComponent(part.slice(eq + 1))
      return value.length > 0 ? value : null
    } catch {
      return null
    }
  }
  return null
}

/** Whether personal access links work at all (v1.610.0). Off until an App Admin turns them on. */
export interface AccessLinkSettings { enabled: boolean }

export const DEFAULT_ACCESS_LINK_SETTINGS: AccessLinkSettings = { enabled: false }
