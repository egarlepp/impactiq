import { Flag, Lock, Sparkles, Sprout, ThumbsUp, type LucideIcon } from 'lucide-react'
import type { SetupTier } from '../../../../shared/playbookSetup.js'

/** Each Setup Guide tier's icon: on the guide's section cards and on every page's "Used in" strip. */
export const TIER_ICONS: Record<SetupTier, LucideIcon> = { admin: Lock, required: Flag, recommended: ThumbsUp, optional: Sparkles, starter: Sprout }
