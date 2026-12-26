import { describe, expect, it } from 'vitest'
import type { TFunction } from 'i18next'
import type { CurrentUser } from '../hooks/useCurrentUser.js'
import type { ActivityType, ActivityTypeSubtype } from '../store/team.js'
import en from '../i18n/locales/en/translation.json'
import { SECTION_PARTS } from './adminSections.js'
import { guideSearchItems } from './guideSearch.js'
import { visibleHowToUseGroups } from './howToUse.js'
import { findMatches } from './searchText.js'
import { SETTINGS_GROUP_ICONS, SETTINGS_SECTION_IDS, SETTINGS_SECTIONS, settingsSectionFromHash, settingsSectionHref } from './settingsSections.js'

function text(key: string): string | undefined {
  const found = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en)
  return typeof found === 'string' ? found : undefined
}
const t = ((key: string) => text(key) ?? key) as unknown as TFunction
const admin = { isAppAdmin: true, permissions: {} } as unknown as CurrentUser
const type = (id: string, name: string, over: Partial<ActivityType> = {}) =>
  ({ id, name, isActive: true, sortOrder: 1, useThisWhen: null, usuallyAttachTo: null, examples: null, ...over }) as ActivityType

const items = (demosEnabled: boolean) => guideSearchItems({
  t,
  demosEnabled,
  groups: visibleHowToUseGroups(admin, demosEnabled),
  activityTypes: [type('a', 'Discovery', { useThisWhen: 'You are learning about the environment.' }), type('b', 'Support', { isActive: false }), type('c', 'Meeting')],
  subtypesByTypeId: { a: [{ id: 's', name: 'Architecture Discovery' } as ActivityTypeSubtype] },
  distinctions: 'Discovery = "Tell me about your world."',
})

describe('the Guide search', () => {
  it('finds a section by its name first', () => {
    expect(findMatches(items(true), 'my notes')[0]).toMatchObject({ label: 'My Notes', href: '/guide#howto-notes', inText: false })
  })

  it("finds the team's own text", () => {
    expect(findMatches(items(true), 'tell me about your world').map((i) => i.href)).toEqual(['/guide#howto-distinctions'])
    expect(findMatches(items(true), 'architecture discovery').map((i) => i.href)).toContain('/guide#guide-type-a')
  })

  it('lists only the types that have a card', () => {
    expect(items(true).filter((i) => i.key.startsWith('type:')).map((i) => i.label)).toEqual(['Discovery'])
  })

  it('finds no demo section while Demos is off', () => {
    expect(findMatches(items(true), 'presenting a demo')).not.toEqual([])
    expect(findMatches(items(false), 'presenting a demo')).toEqual([])
  })
})

describe('what global search looks through', () => {
  it('has a name for everything listed on an Admin section', () => {
    expect(Object.values(SECTION_PARTS).flat().filter((key) => !text(key))).toEqual([])
  })

  it('has a name and text for every My Settings section, and reads it back from its link', () => {
    for (const id of SETTINGS_SECTION_IDS) {
      const { titleKey, descriptionKey, group } = SETTINGS_SECTIONS[id]
      expect([text(titleKey), text(descriptionKey), text(`settings.group.${group}`)], id).not.toContain(undefined)
      expect(settingsSectionFromHash(new URL(settingsSectionHref(id), 'https://x').hash)).toBe(id)
    }
    expect(new Set(SETTINGS_SECTION_IDS.map((id) => SETTINGS_SECTIONS[id].group))).toEqual(new Set(Object.keys(SETTINGS_GROUP_ICONS)))
  })
})
