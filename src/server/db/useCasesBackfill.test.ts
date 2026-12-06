// Migration 0224_demo_use_cases.sql: every product that already had demo steps gets one
// "Main demo" use case holding them. createTestDb() replays the real migration history, so the
// backfill statements are read from the file itself and run again over rows added afterwards.
import { describe, it, expect } from 'vitest'
import { sql } from 'drizzle-orm'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createTestDb } from './testDb.js'
import { demoSteps, demoUseCases, products } from '../../../drizzle/schema.js'

function backfillStatements(): string[] {
  const dir = path.dirname(fileURLToPath(import.meta.url))
  const file = fs.readFileSync(path.resolve(dir, '../../../drizzle/migrations/0224_demo_use_cases.sql'), 'utf8')
  return file.split('--> statement-breakpoint').map((s) => s.trim()).filter((s) => /^(INSERT INTO "demo_use_cases"|UPDATE "demo_steps")/.test(s))
}

describe('migration 0224: use cases', () => {
  it('puts existing steps into one Main demo use case per product, keeps their order, and is safe to run twice', async () => {
    const db = await createTestDb()
    const statements = backfillStatements()
    expect(statements).toHaveLength(2)
    const [withSteps] = await db.insert(products).values({ name: 'Acme Vault' }).returning()
    const [split] = await db.insert(products).values({ name: 'Acme Shield' }).returning()
    await db.insert(products).values({ name: 'Acme Empty' })
    await db.insert(demoSteps).values([0, 1, 2].map((position) => ({ productId: withSteps!.id, position, title: `Step ${position}`, durationMinutes: 5 })))
    // A product someone already split up: its use case and its loose step are left alone.
    const [own] = await db.insert(demoUseCases).values({ productId: split!.id, position: 1, title: 'Their own' }).returning()
    await db.insert(demoSteps).values({ productId: split!.id, position: 0, title: 'Loose', durationMinutes: 5 })

    for (let run = 0; run < 2; run++) for (const statement of statements) await db.execute(sql.raw(statement))

    const useCases = await db.select().from(demoUseCases)
    expect(useCases.map((u) => [u.productId, u.title, u.position]).sort()).toEqual([[withSteps!.id, 'Main demo', 0], [split!.id, 'Their own', 1]].sort())
    const main = useCases.find((u) => u.title === 'Main demo')!
    expect(main.approvedAt).not.toBeNull()
    const steps = await db.select().from(demoSteps)
    expect(steps.filter((s) => s.productId === withSteps!.id).sort((a, b) => a.position - b.position).map((s) => [s.title, s.useCaseId]))
      .toEqual([['Step 0', main.id], ['Step 1', main.id], ['Step 2', main.id]])
    expect(steps.find((s) => s.title === 'Loose')!.useCaseId).toBeNull()
    expect(own!.id).toBe(useCases.find((u) => u.title === 'Their own')!.id)
  })
})
