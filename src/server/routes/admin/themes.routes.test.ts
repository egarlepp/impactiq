// Admin → Themes, against pglite: the demo phase color set and the card title bar
// look are kept with the theme's colors, and an unknown one is refused.
import { describe, it, expect, beforeAll, vi } from 'vitest'
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { TestDb } from '../../db/testDb.js'

vi.mock('../../db/index.js', async () => {
  const actual = await vi.importActual<typeof import('../../db/index.js')>('../../db/index.js')
  const { createTestDb } = await import('../../db/testDb.js')
  return { ...actual, db: await createTestDb() }
})

let base = ''
const REQUIRED = [
  'primaryLight', 'primaryDark', 'surfaceLight', 'surfaceDark', 'linkLight', 'linkDark', 'pageBgLight', 'pageBgDark', 'borderLight', 'borderDark',
  'headerLightFrom', 'headerLightTo', 'headerDarkFrom', 'headerDarkTo', 'sidebarBgLight', 'sidebarBgDark', 'sidebarHighlightLight', 'sidebarHighlightDark',
  'sidebarTextLight', 'sidebarTextDark', 'sidebarActiveTextLight', 'sidebarActiveTextDark',
]
const colors = Object.fromEntries(REQUIRED.map((k) => [k, '#2563eb']))

async function call(method: string, path: string, body: unknown) {
  const res = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return { status: res.status, json: await res.json() as { data: { id: string; colors: Record<string, string> } } }
}

beforeAll(async () => {
  const { users } = await import('../../../../drizzle/schema.js')
  const db = (await import('../../db/index.js')).db as unknown as TestDb
  const [admin] = await db.insert(users).values({ oktaId: 'okta-admin', email: 'admin@example.com', displayName: 'A', isAppAdmin: true }).returning()
  const { themesAdminRoutes } = await import('./themes.js')
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => { (req as unknown as { user: { id: string } }).user = { id: admin!.id }; next() })
  app.use(themesAdminRoutes)
  const server = app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

describe('theme demo phase colors', () => {
  it('saves the chosen set on create, change and clone', async () => {
    const made = await call('POST', '/themes', { name: 'A', colors: { ...colors, demoPhaseColors: 'ocean' } })
    expect(made.json.data.colors['demoPhaseColors']).toBe('ocean')
    const changed = await call('PATCH', `/themes/${made.json.data.id}`, { colors: { ...colors, demoPhaseColors: 'theme' } })
    expect(changed.json.data.colors['demoPhaseColors']).toBe('theme')
    const copy = await call('POST', `/themes/${made.json.data.id}/clone`, {})
    expect(copy.json.data.colors['demoPhaseColors']).toBe('theme')
  })

  it('refuses a set that does not exist', async () => {
    const res = await call('POST', '/themes', { name: 'B', colors: { ...colors, demoPhaseColors: 'neon' } })
    expect(res.status).toBe(400)
  })
})

describe('theme card title bar look', () => {
  it('saves the chosen look on create, change and clone', async () => {
    const made = await call('POST', '/themes', { name: 'C', colors: { ...colors, cardBarLook: 'solid' } })
    expect(made.json.data.colors['cardBarLook']).toBe('solid')
    const changed = await call('PATCH', `/themes/${made.json.data.id}`, { colors: { ...colors, cardBarLook: 'plain' } })
    expect(changed.json.data.colors['cardBarLook']).toBe('plain')
    const copy = await call('POST', `/themes/${made.json.data.id}/clone`, {})
    expect(copy.json.data.colors['cardBarLook']).toBe('plain')
  })

  it('refuses a look that does not exist', async () => {
    const res = await call('POST', '/themes', { name: 'D', colors: { ...colors, cardBarLook: 'neon' } })
    expect(res.status).toBe(400)
  })
})
