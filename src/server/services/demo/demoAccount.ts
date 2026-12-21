import { eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { users } from '../../../../drizzle/schema.js'

// Demo Data accounts (v1.608.0). Every user Demo Data creates, the shared demo
// leader included, has an okta id starting with this prefix (DEMO_OKTA_PREFIX
// in ./generator.ts; demoAccount.test.ts keeps the two equal). Kept apart from
// the generator so the AI gateway can check it without loading Demo Data.
export const DEMO_ACCOUNT_OKTA_PREFIX = 'demo:'

/** True when the user is a Demo Data account (never a real one). */
export async function isDemoAccount(userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false
  const [row] = await db.select({ oktaId: users.oktaId }).from(users).where(eq(users.id, userId)).limit(1)
  return typeof row?.oktaId === 'string' && row.oktaId.startsWith(DEMO_ACCOUNT_OKTA_PREFIX)
}
