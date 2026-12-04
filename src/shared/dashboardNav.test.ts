import { describe, expect, it } from 'vitest'
import {
  dashboardNavPrefsSchema, pushRecentDashboard, togglePinnedDashboard, toggleFavoriteDashboard,
  MAX_PINNED_DASHBOARDS, MAX_RECENT_DASHBOARDS,
} from './dashboardNav.js'

describe('dashboardNavPrefsSchema', () => {
  it('accepts keys and removes duplicates', () => {
    const r = dashboardNavPrefsSchema.parse({ pinned: ['heatmap', 'heatmap'], favorites: ['sales_team_breakdown'], recent: [] })
    expect(r.pinned).toEqual(['heatmap'])
    expect(r.favorites).toEqual(['sales_team_breakdown'])
  })
  it('refuses more than five pins and odd keys', () => {
    expect(dashboardNavPrefsSchema.safeParse({ pinned: ['a', 'b', 'c', 'd', 'e', 'f'], favorites: [], recent: [] }).success).toBe(false)
    expect(dashboardNavPrefsSchema.safeParse({ pinned: ['../x'], favorites: [], recent: [] }).success).toBe(false)
  })
})

describe('list helpers', () => {
  it('keeps recent newest first and capped', () => {
    let recent: string[] = []
    for (const k of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'b']) recent = pushRecentDashboard(recent, k)
    expect(recent[0]).toBe('b')
    expect(recent).toHaveLength(MAX_RECENT_DASHBOARDS)
    expect(new Set(recent).size).toBe(recent.length)
  })
  it('stops pinning at the limit and unpins', () => {
    const full = ['a', 'b', 'c', 'd', 'e']
    expect(full).toHaveLength(MAX_PINNED_DASHBOARDS)
    expect(togglePinnedDashboard(full, 'f')).toBeNull()
    expect(togglePinnedDashboard(full, 'c')).toEqual(['a', 'b', 'd', 'e'])
    expect(togglePinnedDashboard([], 'a')).toEqual(['a'])
  })
  it('toggles favorites', () => {
    expect(toggleFavoriteDashboard(['a'], 'b')).toEqual(['a', 'b'])
    expect(toggleFavoriteDashboard(['a', 'b'], 'a')).toEqual(['b'])
  })
})
