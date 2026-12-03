// The Kaia export index against pglite, with the storage replaced by one zip
// held in memory: a new zip becomes a call, the transcript is read out of
// the same zip on demand, a zip that can't be read is not tried again, and
// nothing runs unless Kaia is the active provider. No storage is called.
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { deflateRawSync } from 'node:zlib'
import { eq } from 'drizzle-orm'
import type { TestDb } from '../../db/testDb.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

const store = new Map<string, { data: Buffer; lastModified: Date }>()
const reads: string[] = []

vi.mock('./storage.js', async () => {
  const actual = await vi.importActual<typeof import('./storage.js')>('./storage.js')
  return {
    ...actual,
    listKaiaObjects: async () => ({ objects: [...store].map(([key, v]) => ({ key, size: v.data.length, lastModified: v.lastModified })), cursor: null }),
    readKaiaRange: async (key: string, start: number, end: number) => {
      reads.push(key)
      const obj = store.get(key)
      if (!obj) throw new actual.KaiaError('errors.kaia.not_found', 404)
      return obj.data.subarray(start, end + 1)
    },
  }
})

function zipOf(files: { name: string; text: string }[]): Buffer {
  const parts: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const f of files) {
    const name = Buffer.from(f.name)
    const data = Buffer.from(f.text)
    const packed = deflateRawSync(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(packed.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    parts.push(local, name, packed)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0)
    c.writeUInt16LE(8, 10)
    c.writeUInt32LE(packed.length, 20)
    c.writeUInt32LE(data.length, 24)
    c.writeUInt16LE(name.length, 28)
    c.writeUInt32LE(offset, 42)
    central.push(c, name)
    offset += 30 + name.length + packed.length
  }
  const dir = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(dir.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, dir, end])
}

let schema: typeof import('../../../../drizzle/schema.js')
let recordings: typeof import('./recordings.js')
let provider: typeof import('../transcripts/provider.js')
let testDb: TestDb
const NOW = Date.parse('2026-12-02T12:00:00Z')
const KEY = 'exports/KAIA-2026-12-01T15:04:05Z+abc123.zip'

beforeAll(async () => {
  schema = await import('../../../../drizzle/schema.js')
  recordings = await import('./recordings.js')
  provider = await import('../transcripts/provider.js')
  testDb = (await import('../../db/index.js')).db as unknown as TestDb
  await (await import('./config.js')).saveKaiaSettings({
    storage: { kind: 's3', bucket: 'acme-kaia', region: 'us-east-1', prefix: 'exports/', accessKeyId: 'AKIAABCDEFGHIJKLMNOP' },
    secret: 'secret-access-key-0001',
  })
})

beforeEach(async () => {
  store.clear()
  reads.length = 0
  await recordings.clearKaiaIndex()
  await provider.setActiveTranscriptProvider('kaia')
  store.set(KEY, {
    lastModified: new Date('2026-12-02T09:00:00Z'),
    data: zipOf([
      { name: 'KAIA-abc123.txt', text: '00:00:02 - (1)Dana Lee:\nWelcome to the Acme demo.\n00:00:09 - (2)Sam Roe:\nThanks.\n' },
      { name: 'KAIA-abc123.json', text: JSON.stringify({ title: 'Acme demo', instance_id: 'abc123', startTime: '2026-12-01T15:00:00Z', durationInSeconds: 1800, participants: [{ name: 'Dana Lee', email: 'dana@example.com' }] }) },
    ]),
  })
})

describe('kaia export index', () => {
  it('indexes a new zip once and reads its transcript on demand', async () => {
    const first = await recordings.indexKaiaExport(NOW)
    expect(first).toMatchObject({ listed: 1, recordings: 1, skipped: 0, more: false })
    const id = recordings.kaiaCallId(KEY)
    const [row] = await testDb.select().from(schema.gongCalls).where(eq(schema.gongCalls.id, id))
    expect(row).toMatchObject({ title: 'Acme demo', durationS: 1800, partyEmails: ['dana@example.com'], url: 'https://web.outreach.io/kaia/record/abc123' })
    expect(row!.startedAt.toISOString()).toBe('2026-12-01T15:00:00.000Z')

    reads.length = 0
    expect(await recordings.indexKaiaExport(NOW)).toMatchObject({ listed: 1, recordings: 0 })
    expect(reads).toEqual([])

    const transcript = await recordings.fetchKaiaTranscript(id)
    expect(transcript?.map((m) => m.speakerId)).toEqual(['Dana Lee', 'Sam Roe'])
    expect(transcript?.[0]?.sentences[0]).toEqual({ start: 2000, text: 'Welcome to the Acme demo.' })
    expect(await recordings.fetchKaiaTranscript('kaia-00000000000000000000000000000000')).toBeNull()
    expect((await recordings.getKaiaIndexStatus()).indexedRecordings).toBe(1)
  })

  it('remembers a zip it could not read, and skips one older than a year', async () => {
    store.set('exports/KAIA-2026-12-01T16:00:00Z+broken.zip', { lastModified: new Date('2026-12-02T09:00:00Z'), data: Buffer.alloc(400, 3) })
    store.set('exports/KAIA-2024-01-01T16:00:00Z+old.zip', { lastModified: new Date('2024-01-02T09:00:00Z'), data: Buffer.alloc(400, 3) })
    expect(await recordings.indexKaiaExport(NOW)).toMatchObject({ listed: 2, recordings: 1, skipped: 1 })
    reads.length = 0
    expect(await recordings.indexKaiaExport(NOW)).toMatchObject({ recordings: 0, skipped: 0 })
    expect(reads).toEqual([])
  })

  it('does nothing while another provider is the active one', async () => {
    await provider.setActiveTranscriptProvider('gong')
    expect(await recordings.runKaiaExportIndex()).toBeNull()
    expect(reads).toEqual([])
  })
})
