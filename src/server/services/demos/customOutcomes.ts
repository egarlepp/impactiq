import { inArray } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoOutcomes } from '../../../../drizzle/schema.js'
import { resolveCustomOutcomes, type DemoCustomOutcome } from '../../../shared/demoContent.js'

/**
 * The added outcomes (Playbooks → Outcomes, v1.537.0) a demo or a Demo Template
 * stores for the ids a save picked: current wording for the ones that exist,
 * the wording kept before for the ones deleted since, nothing for unknown ids.
 */
export async function customOutcomesFor(ids: readonly string[], before: readonly DemoCustomOutcome[]): Promise<DemoCustomOutcome[]> {
  if (ids.length === 0) return []
  const rows = await db.select({ id: demoOutcomes.id, label: demoOutcomes.label }).from(demoOutcomes).where(inArray(demoOutcomes.id, [...ids]))
  return resolveCustomOutcomes(ids, new Map(rows.map((r) => [r.id, r.label])), before)
}
