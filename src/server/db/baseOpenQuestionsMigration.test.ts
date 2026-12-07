// Migration 0225_base_open_questions.sql: every install gets the starter Open-Ended Questions.
// createTestDb() replays the real migration history, so the statements are read from the file
// itself and run again over an install that already had some of the questions.
import { describe, it, expect } from 'vitest'
import { eq, sql } from 'drizzle-orm'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createTestDb } from './testDb.js'
import { demoOpenQuestions, systemSettings } from '../../../drizzle/schema.js'
import { DEMO_BASE_OPEN_QUESTIONS } from '../services/demos/baseOpenQuestions.js'

function statements(): string[] {
  const dir = path.dirname(fileURLToPath(import.meta.url))
  const file = fs.readFileSync(path.resolve(dir, '../../../drizzle/migrations/0225_base_open_questions.sql'), 'utf8')
  return file.split('--> statement-breakpoint').map((s) => s.trim()).filter(Boolean)
}

describe('migration 0225: base open-ended questions', () => {
  it('adds the set to a fresh install, approved and for every product', async () => {
    const db = await createTestDb()
    const rows = await db.select().from(demoOpenQuestions).orderBy(demoOpenQuestions.createdAt)
    expect(rows.map((r) => ({ groupLabel: r.groupLabel, question: r.question }))).toEqual(DEMO_BASE_OPEN_QUESTIONS)
    expect(rows.every((r) => r.allProducts && r.approvedAt !== null)).toBe(true)
  })

  it('skips a question already there, keeps Demo Data from removing it, and is safe to run twice', async () => {
    const db = await createTestDb()
    await db.delete(demoOpenQuestions)
    // An install where Demo Data had added one of the questions (other case) and one of its own.
    const [same] = await db.insert(demoOpenQuestions).values({ question: 'WHAT STANDS OUT THE MOST SO FAR?', groupLabel: 'Mine' }).returning()
    const [sample] = await db.insert(demoOpenQuestions).values({ question: 'Which of your systems would you connect first?' }).returning()
    await db.insert(systemSettings).values({ key: 'demo_content_seed', value: { openQuestionIds: [same!.id, sample!.id], roleIds: ['keep'] } })
      .onConflictDoUpdate({ target: systemSettings.key, set: { value: { openQuestionIds: [same!.id, sample!.id], roleIds: ['keep'] } } })

    // One transaction per run, as the migrator does (the temp table is dropped on commit).
    for (let run = 0; run < 2; run++) {
      await db.transaction(async (tx) => { for (const statement of statements()) await tx.execute(sql.raw(statement)) })
    }

    const rows = await db.select().from(demoOpenQuestions)
    expect(rows).toHaveLength(DEMO_BASE_OPEN_QUESTIONS.length + 1)
    expect(rows.find((r) => r.id === same!.id)!.groupLabel).toBe('Mine')
    const [seed] = await db.select().from(systemSettings).where(eq(systemSettings.key, 'demo_content_seed'))
    expect(seed!.value).toEqual({ openQuestionIds: [sample!.id], roleIds: ['keep'] })
  })
})
