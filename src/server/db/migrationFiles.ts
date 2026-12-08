// v1.560.0: the migration files on disk, read without `meta/_journal.json`.
//
// Before this, every migration needed a journal entry whose `when` was later
// than main's newest, and the runner skipped any file whose `when` was not
// after the newest one already applied. Two PRs adding a migration each always
// conflicted on the journal, and one merged "out of order" was silently never
// run on a database that had already applied the other. Now a migration is
// just a new file, `NNNN_name.sql`, applied in file-name order and tracked by
// its name (the `tag` column, see migrator.ts), so independent PRs merge in any
// order. The journal is frozen at FROZEN_JOURNAL_LAST: it is only read to name
// the rows drizzle or the old runner wrote, which had no tag.
//
// Pure file-system code with no database import, so testDb.ts can share it.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

// The journal's last entry. Never add another: migrationFiles.test.ts fails if
// the journal changes.
export const FROZEN_JOURNAL_LAST = '0227_demo_run_auto_ended'

export const MIGRATION_FILE_RX = /^(\d{4}_[a-z0-9_]+)\.sql$/

export interface MigrationFile {
  tag: string          // file name without .sql, e.g. '0228_add_widgets'
  statements: string[] // split on drizzle's `--> statement-breakpoint` marker
  sql: string          // the whole file, as authored
  hash: string         // sha256 of the file, the same value drizzle records
}

// Tags of every migration file, in the order they apply (file name order).
export function listMigrationTags(migrationsFolder: string): string[] {
  return fs.readdirSync(migrationsFolder)
    .flatMap((name) => MIGRATION_FILE_RX.exec(name)?.[1] ?? [])
    .sort()
}

export function readMigrationFile(migrationsFolder: string, tag: string): MigrationFile {
  const text = fs.readFileSync(path.join(migrationsFolder, `${tag}.sql`), 'utf8')
  return {
    tag,
    statements: text.split('--> statement-breakpoint'),
    sql: text,
    hash: crypto.createHash('sha256').update(text).digest('hex'),
  }
}

export function readMigrationFiles(migrationsFolder: string): MigrationFile[] {
  return listMigrationTags(migrationsFolder).map((tag) => readMigrationFile(migrationsFolder, tag))
}

// The frozen journal's `when` → tag. Rows written before tags existed carry
// that `when` as their created_at, which is how they are named. Empty when the
// journal is missing.
export function legacyTagsByWhen(migrationsFolder: string): Map<number, string> {
  const out = new Map<number, string>()
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(migrationsFolder, 'meta', '_journal.json'), 'utf8')) as {
      entries?: Array<{ tag?: unknown; when?: unknown }>
    }
    for (const entry of raw.entries ?? []) {
      if (typeof entry.tag === 'string' && typeof entry.when === 'number') out.set(entry.when, entry.tag)
    }
  } catch {
    // no journal: every applied row already has its tag
  }
  return out
}
