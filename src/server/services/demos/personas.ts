import type { demoRoles } from '../../../../drizzle/schema.js'
import type { DemoRole } from '../../../shared/demoContent.js'

/** A demo_roles row as the API sends it: a Demo Persona with its profile (v1.540.0). */
export function shapeDemoRole(r: typeof demoRoles.$inferSelect): DemoRole {
  return {
    id: r.id, label: r.label, groupLabel: r.groupLabel,
    goals: r.goals, context: r.context, frustrations: r.frustrations,
    updatedAt: r.updatedAt.toISOString(),
  }
}
