import { legacyTagsByWhen, readMigrationFiles } from './migrationFiles.js'
import type postgres from 'postgres'

// v1.412.1: replaces drizzle-orm's postgres-js `migrate()`, which applies every
// pending migration inside ONE transaction. Postgres refuses to use an enum
// value added by `ALTER TYPE ... ADD VALUE` until that statement's transaction
// commits (error 55P04), and migration 0006 adds 'team_admin' to the `role`
// enum while later migrations insert rows using it. So a database migrating
// from empty (a fresh install, or the Setup wizard) always failed; databases
// that had migrated a few files at a time never noticed. pglite tests replay
// each file separately, which is why the test suite never caught it.
//
// This applies each migration file in its own transaction instead, and writes
// the exact same bookkeeping rows drizzle does (`drizzle.__drizzle_migrations`:
// hash = sha256 of the file, created_at = the journal's `when`), so it picks up
// cleanly on a database drizzle's own migrator already ran against, and the
// other way round. Still all-or-nothing per file: a failing migration rolls
// back alone and stops the run, leaving every earlier one committed.
//
// v1.560.0: applied migrations are tracked by file name (the `tag` column),
// not by "every journal `when` up to the newest applied one", and files are
// read from the folder rather than the journal (see migrationFiles.ts). A
// migration merged after a later-numbered one now runs instead of being
// skipped. Rows written before the `tag` column existed are named once from the
// frozen journal by their created_at; new rows record the time they ran.
//
// A session-level advisory lock keeps two app processes booting at once from
// applying the same migration twice. `client` must be a single-connection
// pool (max: 1) so the lock, the reads and the transactions share a session.

const MIGRATIONS_LOCK_KEY = 727_445_301

export async function applyMigrations(
  client: ReturnType<typeof postgres>,
  migrationsFolder: string,
): Promise<{ applied: number }> {
  await client`SELECT pg_advisory_lock(${MIGRATIONS_LOCK_KEY})`
  try {
    await client.unsafe('CREATE SCHEMA IF NOT EXISTS "drizzle"')
    await client.unsafe(`
      CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
        id SERIAL PRIMARY KEY,
        hash text NOT NULL,
        created_at bigint
      )
    `)
    await client.unsafe('ALTER TABLE "drizzle"."__drizzle_migrations" ADD COLUMN IF NOT EXISTS tag text')

    const rows = await client<{ id: number; created_at: string | number | null; tag: string | null }[]>`
      SELECT id, created_at, tag FROM "drizzle"."__drizzle_migrations"
    `
    const legacy = legacyTagsByWhen(migrationsFolder)
    const done = new Set<string>()
    for (const row of rows) {
      if (row.tag) {
        done.add(row.tag)
        continue
      }
      // bigint comes back as a string from postgres.js — compare as a number.
      const tag = row.created_at != null ? legacy.get(Number(row.created_at)) : undefined
      if (!tag) continue
      await client`UPDATE "drizzle"."__drizzle_migrations" SET tag = ${tag} WHERE id = ${row.id}`
      done.add(tag)
    }

    let applied = 0
    for (const migration of readMigrationFiles(migrationsFolder)) {
      if (done.has(migration.tag)) continue
      await client.begin(async (tx) => {
        for (const stmt of migration.statements) {
          if (stmt.trim()) await tx.unsafe(stmt)
        }
        await tx`
          INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at", "tag")
          VALUES (${migration.hash}, ${Date.now()}, ${migration.tag})
        `
      })
      applied++
    }
    return { applied }
  } finally {
    await client`SELECT pg_advisory_unlock(${MIGRATIONS_LOCK_KEY})`.catch(() => {})
  }
}
