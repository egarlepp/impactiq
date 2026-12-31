// drizzle/schema.ts and the migrations are both written by hand, so they can drift apart. This builds
// one database from each and compares them: columns, defaults, indexes, checks, foreign keys and enums.
// A line under "only in migrations" is missing from schema.ts; the other way round, a migration is missing.
// Names are left out, because older keys kept the names they were created with.
import { describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as schema from '../../../drizzle/schema.js'
import { readMigrationFiles } from './migrationFiles.js'

const folder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../drizzle/migrations')

const CATALOG = `
  SELECT 'column ' || table_name || '.' || column_name || ' ' || udt_name
    || CASE WHEN data_type = 'numeric' THEN '(' || numeric_precision || ',' || numeric_scale || ')' ELSE '' END
    || CASE is_nullable WHEN 'NO' THEN ' not null' ELSE '' END || coalesce(' default ' || column_default, '') AS line
    FROM information_schema.columns WHERE table_schema = 'public'
  UNION ALL
  SELECT 'index ' || regexp_replace(pg_get_indexdef(x.indexrelid), ' INDEX \\S+ ON ', ' INDEX ON ')
    FROM pg_index x JOIN pg_class c ON c.oid = x.indrelid WHERE c.relnamespace = 'public'::regnamespace
  UNION ALL
  SELECT 'constraint ' || conrelid::regclass || ' ' || pg_get_constraintdef(oid)
    FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND contype IN ('p', 'u', 'f', 'c') AND conrelid <> 0
  UNION ALL
  SELECT 'enum ' || t.typname || ' ' || string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder)
    FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid GROUP BY t.typname`

async function catalog(pg: PGlite): Promise<string[]> {
  const { rows } = await pg.query<{ line: string }>(CATALOG)
  // Two ways Postgres prints the same one-item text array default.
  return rows.map((r) => r.line.replace("'{rest:full}'::text[]", "ARRAY['rest:full'::text]")).sort()
}

/** The lines of `a` that `b` lacks, counting repeats, so a doubled index shows too. */
function missing(a: string[], b: string[]): string[] {
  const left = [...b]
  return a.filter((line) => {
    const at = left.indexOf(line)
    if (at >= 0) left.splice(at, 1)
    return at < 0
  })
}

describe('drizzle/schema.ts', () => {
  it('describes exactly the database the migrations build', async () => {
    const migrated = new PGlite()
    for (const m of readMigrationFiles(folder)) await migrated.exec(m.sql)

    const declared = new PGlite()
    const statements = await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))
    for (const s of statements) await declared.exec(s).catch((e) => { throw new Error(s + e.message) })

    const [a, b] = [await catalog(migrated), await catalog(declared)]
    expect(a.length).toBeGreaterThan(1000)
    expect({ onlyInMigrations: missing(a, b), onlyInSchema: missing(b, a) }).toEqual({ onlyInMigrations: [], onlyInSchema: [] })
  }, 60_000)
})
