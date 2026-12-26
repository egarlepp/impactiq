import { Bell, Bookmark, Briefcase, CalendarClock, CalendarOff, Clock, Database, DollarSign, Globe2, History, KeyRound, Languages, Lock, Monitor, Palette, PlaneTakeoff, Plug, Settings2, Shield, Sparkles, Users, type LucideIcon } from 'lucide-react'

// My Settings' groups and sections, shared by the page and the header's global
// search. A section opens by its hash (/settings#<id>), which also opens its
// group. The page draws each one's card; a new section adds a line here.

export type SettingsGroupKey = 'connections' | 'preferences' | 'data' | 'security' | 'workplace'

export const SETTINGS_GROUP_ICONS: Record<SettingsGroupKey, LucideIcon> = {
  connections: Plug,
  preferences: Settings2,
  data: Database,
  security: Shield,
  workplace: Briefcase,
}

export interface SettingsSectionDef { group: SettingsGroupKey; titleKey: string; descriptionKey: string; icon: LucideIcon }

export const SETTINGS_SECTIONS = {
  connections: { group: 'connections', titleKey: 'settings.connections.title', descriptionKey: 'settings.connections.description', icon: Plug },
  appearance: { group: 'preferences', titleKey: 'settings.appearance.section_title', descriptionKey: 'settings.appearance.description', icon: Palette },
  timezone: { group: 'preferences', titleKey: 'settings.timezone.section_title', descriptionKey: 'settings.timezone.description', icon: Globe2 },
  'work-week': { group: 'preferences', titleKey: 'settings.work_week.section_title', descriptionKey: 'settings.work_week.description', icon: Clock },
  holidays: { group: 'preferences', titleKey: 'settings.holidays.section_title', descriptionKey: 'settings.holidays.description', icon: CalendarClock },
  language: { group: 'preferences', titleKey: 'settings.language.section_title', descriptionKey: 'settings.language.section_description', icon: Languages },
  'flight-deck': { group: 'preferences', titleKey: 'settings.flight_deck.section_title', descriptionKey: 'settings.flight_deck.section_description', icon: PlaneTakeoff },
  templates: { group: 'data', titleKey: 'settings.templates.section_title', descriptionKey: 'settings.templates.description', icon: Bookmark },
  'non-activity-keywords': { group: 'data', titleKey: 'settings.non_activity_keywords.section_title', descriptionKey: 'settings.non_activity_keywords.description', icon: CalendarOff },
  'ai-notes': { group: 'data', titleKey: 'settings.ai_notes.section_title', descriptionKey: 'settings.ai_notes.description', icon: Sparkles },
  'private-meetings': { group: 'data', titleKey: 'settings.private_meetings.section_title', descriptionKey: 'settings.private_meetings.description', icon: Lock },
  sessions: { group: 'security', titleKey: 'settings.sessions.section_title', descriptionKey: 'settings.sessions.description', icon: Monitor },
  'recent-logins': { group: 'security', titleKey: 'settings.recent_logins.section_title', descriptionKey: 'settings.recent_logins.description', icon: History },
  'api-keys': { group: 'security', titleKey: 'settings.api_keys.section_title', descriptionKey: 'settings.api_keys.description', icon: KeyRound },
  team: { group: 'workplace', titleKey: 'settings.teams.section_title', descriptionKey: 'settings.teams.description', icon: Users },
  'hourly-cost-rate': { group: 'workplace', titleKey: 'settings.hourly_cost_rate.section_title', descriptionKey: 'settings.hourly_cost_rate.description', icon: DollarSign },
  notifications: { group: 'workplace', titleKey: 'settings.notifications.section_title', descriptionKey: 'settings.notifications.section_description', icon: Bell },
} as const satisfies Record<string, SettingsSectionDef>

export type SettingsSectionId = keyof typeof SETTINGS_SECTIONS
export const SETTINGS_SECTION_IDS = Object.keys(SETTINGS_SECTIONS) as SettingsSectionId[]

export function settingsSectionHref(id: SettingsSectionId): string {
  return `/settings#${id}`
}

export function settingsSectionFromHash(hash: string): SettingsSectionId | null {
  return SETTINGS_SECTION_IDS.find((id) => `#${id}` === hash) ?? null
}
