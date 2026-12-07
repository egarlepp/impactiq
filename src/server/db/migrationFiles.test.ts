import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  FROZEN_JOURNAL_LAST, MIGRATION_FILE_RX, legacyTagsByWhen, listMigrationTags, readMigrationFiles,
} from './migrationFiles.js'

const folder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../drizzle/migrations')

interface Journal { entries: { idx: number; tag: string; when: number }[] }
const journal = JSON.parse(fs.readFileSync(path.join(folder, 'meta', '_journal.json'), 'utf8')) as Journal

describe('migration files', () => {
  it('names every .sql file NNNN_lower_snake.sql', () => {
    const sqlFiles = fs.readdirSync(folder).filter((f) => f.endsWith('.sql'))
    for (const f of sqlFiles) expect(f, `${f} must be named like 0228_add_widgets.sql`).toMatch(MIGRATION_FILE_RX)
    expect(listMigrationTags(folder)).toHaveLength(sqlFiles.length)
  })

  it('lists tags in file-name order', () => {
    const tags = listMigrationTags(folder)
    expect(tags).toEqual([...tags].sort())
    expect(tags[0]).toBe('0000_' + tags[0]!.slice(5))
  })

  it('keeps the journal frozen: no entry after FROZEN_JOURNAL_LAST', () => {
    // A new migration is only a new .sql file. Never add a journal entry
    // (drizzle-kit generate does: delete it) or edit an existing one.
    expect(journal.entries[journal.entries.length - 1]?.tag).toBe(FROZEN_JOURNAL_LAST)
    expect(journal.entries).toHaveLength(228)
  })

  it('has a file for every journal entry, and the journal names every legacy row', () => {
    const tags = new Set(listMigrationTags(folder))
    for (const e of journal.entries) expect(tags.has(e.tag), e.tag).toBe(true)
    const legacy = legacyTagsByWhen(folder)
    expect(legacy.size).toBe(journal.entries.length)
    for (const e of journal.entries) expect(legacy.get(e.when)).toBe(e.tag)
  })

  it('splits statements and hashes the file like drizzle', () => {
    const [first] = readMigrationFiles(folder)
    expect(first!.statements.join('--> statement-breakpoint')).toBe(first!.sql)
    expect(first!.hash).toMatch(/^[0-9a-f]{64}$/)
  })

  it('ignores other files and works with no journal', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-'))
    fs.writeFileSync(path.join(dir, '0002_b.sql'), 'SELECT 2;')
    fs.writeFileSync(path.join(dir, '0001_a.sql'), 'SELECT 1;')
    fs.writeFileSync(path.join(dir, 'README.md'), 'x')
    fs.writeFileSync(path.join(dir, '0003_Bad-Name.sql'), 'x')
    expect(listMigrationTags(dir)).toEqual(['0001_a', '0002_b'])
    expect(legacyTagsByWhen(dir).size).toBe(0)
    fs.rmSync(dir, { recursive: true })
  })
})
