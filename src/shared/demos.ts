// Demos: guided demo planning and running, built into ImpactIQ. Every install
// has the feature; an App Admin can turn it off (Playbooks → Demo Content → Demo
// Settings), which hides every Demos screen and the demo fields on Products.
// It ships off while the Demos pages are still being built.
export interface DemosSettings {
  enabled: boolean
  /** v1.583.0: App Health warns once kept demo transcripts take more than this many MB. */
  transcriptWarnMb: number
}

export const DEFAULT_DEMOS_SETTINGS: DemosSettings = { enabled: false, transcriptWarnMb: 1024 }
export const DEMOS_TRANSCRIPT_WARN_MB_MAX = 1_048_576

export function normalizeDemosSettings(raw: unknown): DemosSettings {
  const v = (raw && typeof raw === 'object') ? raw as Record<string, unknown> : {}
  const mb = v['transcriptWarnMb']
  return {
    enabled: typeof v['enabled'] === 'boolean' ? v['enabled'] : DEFAULT_DEMOS_SETTINGS.enabled,
    transcriptWarnMb: typeof mb === 'number' && Number.isInteger(mb) && mb >= 1 && mb <= DEMOS_TRANSCRIPT_WARN_MB_MAX ? mb : DEFAULT_DEMOS_SETTINGS.transcriptWarnMb,
  }
}

// Whether a product can be used in a demo. Separate from products.is_active,
// which decides whether the product can be picked on an activity: a product
// people log time against may have no demo content yet.
//  - draft: being written, not offered when planning a demo
//  - published: offered when planning a demo
//  - retired: no longer offered; demos already planned with it keep it
export const PRODUCT_DEMO_STATUSES = ['draft', 'published', 'retired'] as const
export type ProductDemoStatus = (typeof PRODUCT_DEMO_STATUSES)[number]

export function isProductDemoStatus(v: unknown): v is ProductDemoStatus {
  return typeof v === 'string' && (PRODUCT_DEMO_STATUSES as readonly string[]).includes(v)
}

// Demo content not reviewed for this long is flagged for another look.
export const DEMO_REVIEW_STALE_DAYS = 180

export function isDemoReviewStale(reviewedAt: string | Date | null | undefined, now: Date = new Date()): boolean {
  if (!reviewedAt) return true
  const at = reviewedAt instanceof Date ? reviewedAt : new Date(reviewedAt)
  if (Number.isNaN(at.getTime())) return true
  return now.getTime() - at.getTime() > DEMO_REVIEW_STALE_DAYS * 86_400_000
}

export const PRODUCT_TAGLINE_MAX = 300
export const PRODUCT_FAMILY_MAX = 200
export const PRODUCT_CLOSING_QUESTION_MAX = 2000
export const PRODUCT_RESONATED_MAX_ITEMS = 50
export const PRODUCT_RESONATED_ITEM_MAX = 200

/** Trims the "What resonated most?" options and drops blanks and repeats (case-insensitive). */
export function cleanResonatedOptions(list: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of list) {
    const s = raw.trim()
    const key = s.toLowerCase()
    if (!s || seen.has(key)) continue
    seen.add(key)
    out.push(s)
  }
  return out
}
