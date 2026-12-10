// A demo's call transcript (v1.583.0) against pglite: only the owner sees and
// changes it, a file or paste is cleaned and kept (replacing one kept before),
// the text never comes back to the browser, and removing it is audited.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import { eq } from 'drizzle-orm'
import type { TestDb } from '../db/testDb.js'
import type { DemoTranscriptView } from '../../shared/demoTranscript.js'
import { cleanTranscriptText } from '../../shared/demoAssessment.js'

vi.mock('../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../db/index.js')>('../db/index.js')
  const { createTestDb } = await import('../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let schema: typeof import('../../../drizzle/schema.js')
let testDb: TestDb
let base = ''
let currentUserId = ''

async function call<T>(as: string, method: string, path: string, body?: unknown) {
  currentUserId = as
  const res = await fetch(`${base}/api/demos${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json() as { data: T; error: string | null; meta: Record<string, unknown> } }
}

const LINE = 'Dana Lee: You said restores take a day, so I will start with the restore flow and show it end to end.'
const TRANSCRIPT = Array.from({ length: 4 }, () => LINE).join('\n')
const CAPTIONS = ['WEBVTT', '', ...Array.from({ length: 4 }, (_, i) => [`${i + 1}`, `00:00:0${i}.000 --> 00:00:0${i + 1}.000`, `<v Dana Lee>${LINE.slice('Dana Lee: '.length)}</v>`, '']).flat()].join('\n')

beforeAll(async () => {
  schema = await import('../../../drizzle/schema.js')
  testDb = (await import('../db/index.js')).db as unknown as TestDb
  const { setDemosSettings } = await import('../services/demos/settings.js')
  await setDemosSettings({ enabled: true })
  const { demosRouter } = await import('./demos.js')
  const app = express()
  app.use(express.json({ limit: '1mb' }))
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: currentUserId }; next() })
  app.use('/api/demos', demosRouter)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

async function seed() {
  const [team] = await testDb.insert(schema.teams).values({ name: 'T', slug: `t-${crypto.randomUUID()}` }).returning()
  const mkUser = async (name: string) => {
    const [u] = await testDb.insert(schema.users).values({ oktaId: `okta-${crypto.randomUUID()}`, email: `${crypto.randomUUID()}@example.com`, displayName: name }).returning()
    await testDb.insert(schema.teamMembers).values({ teamId: team!.id, userId: u!.id, role: 'contributor' })
    return u!
  }
  const owner = await mkUser('Owner')
  const peer = await mkUser('Peer')
  const [demo] = await testDb.insert(schema.demos).values({ userId: owner.id, teamId: team!.id, title: 'Hooli, operations' }).returning()
  return { owner, peer, demo: demo! }
}

describe("a demo's call transcript", () => {
  it('is shown to the owner only, empty until something is attached', async () => {
    const { owner, peer, demo } = await seed()
    expect((await call<DemoTranscriptView>(owner.id, 'GET', `/${demo.id}/transcript`)).json.data).toEqual({ visible: true, stored: null, calls: [], providerActivityId: null })
    expect((await call<DemoTranscriptView>(peer.id, 'GET', `/${demo.id}/transcript`)).json.data).toEqual({ visible: false, stored: null, calls: [], providerActivityId: null })
    expect((await call(peer.id, 'PUT', `/${demo.id}/transcript`, { kind: 'paste', text: TRANSCRIPT })).status).toBe(403)
    expect((await call(peer.id, 'DELETE', `/${demo.id}/transcript`)).status).toBe(403)
  })

  it('keeps an upload without its caption markup, replaces it with a paste, and never sends the text back', async () => {
    const { owner, demo } = await seed()
    const up = await call<DemoTranscriptView>(owner.id, 'PUT', `/${demo.id}/transcript`, { kind: 'upload', fileName: 'hooli.vtt', text: CAPTIONS })
    expect(up.status).toBe(200)
    expect(up.json.data.stored).toMatchObject({ kind: 'upload', fileName: 'hooli.vtt', chars: cleanTranscriptText(CAPTIONS).length })
    expect(JSON.stringify(up.json.data)).not.toContain('restore flow')
    const [kept] = await testDb.select().from(schema.demoTranscripts).where(eq(schema.demoTranscripts.demoId, demo.id))
    expect(kept!.body).toBe(cleanTranscriptText(CAPTIONS))
    expect(kept!.body).not.toContain('-->')
    expect(kept!.body).toContain('Dana Lee')
    expect(kept!.attachedBy).toBe(owner.id)

    // A paste replaces it, and a paste has no file name even when one is sent.
    const paste = await call<DemoTranscriptView>(owner.id, 'PUT', `/${demo.id}/transcript`, { kind: 'paste', fileName: 'ignored.txt', text: `${TRANSCRIPT}\nSam Roe: Thanks.` })
    expect(paste.json.data.stored).toMatchObject({ kind: 'paste', fileName: null })
    expect(await testDb.select().from(schema.demoTranscripts).where(eq(schema.demoTranscripts.demoId, demo.id))).toHaveLength(1)

    const audits = await testDb.select().from(schema.auditEvents).where(eq(schema.auditEvents.targetId, demo.id))
    expect(audits.map((a) => a.action)).toEqual(['demo.transcript.attach', 'demo.transcript.attach'])
    expect(JSON.stringify(audits)).not.toContain('restore flow')
  })

  it('refuses a bad kind, a too-short or too-long text, and removes once', async () => {
    const { owner, demo } = await seed()
    const put = (body: unknown) => call(owner.id, 'PUT', `/${demo.id}/transcript`, body)
    expect((await put({ kind: 'calls', text: TRANSCRIPT })).status).toBe(400)
    expect((await put({ kind: 'paste', text: 'Too short.' })).json.error).toBe('errors.demo_assessment.too_short')
    expect((await put({ kind: 'paste', text: 'x'.repeat(200_001) })).status).toBe(400)
    expect((await call(owner.id, 'DELETE', `/${demo.id}/transcript`)).status).toBe(404)

    await put({ kind: 'paste', text: TRANSCRIPT })
    const removed = await call<DemoTranscriptView>(owner.id, 'DELETE', `/${demo.id}/transcript`)
    expect(removed.json.data.stored).toBeNull()
    expect(await testDb.select().from(schema.demoTranscripts).where(eq(schema.demoTranscripts.demoId, demo.id))).toHaveLength(0)
    const [audit] = await testDb.select().from(schema.auditEvents).where(eq(schema.auditEvents.action, 'demo.transcript.remove'))
    expect(audit?.targetId).toBe(demo.id)
  })

  it('goes with its demo', async () => {
    const { owner, demo } = await seed()
    await call(owner.id, 'PUT', `/${demo.id}/transcript`, { kind: 'paste', text: TRANSCRIPT })
    await testDb.delete(schema.demos).where(eq(schema.demos.id, demo.id))
    expect(await testDb.select().from(schema.demoTranscripts).where(eq(schema.demoTranscripts.demoId, demo.id))).toHaveLength(0)
  })
})
