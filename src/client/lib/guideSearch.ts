import { ListChecks, type LucideIcon } from 'lucide-react'
import type { TFunction } from 'i18next'
import type { ActivityType, ActivityTypeSubtype } from '../store/team.js'
import { guideCardTypes, guideTypeHref } from './activityTypeGuide.js'
import { howToUseHref, howToUseText, type HowToUseGroup } from './howToUse.js'
import type { Searchable } from './searchText.js'

export interface GuideSearchItem extends Searchable {
  key: string
  icon: LucideIcon
  href: string
}

/** What both searches look through in the Guide: each section this person sees, and each of the team's activity types. */
export function guideSearchItems({ t, groups, demosEnabled, activityTypes, subtypesByTypeId, distinctions }: {
  t: TFunction
  groups: readonly HowToUseGroup[]
  demosEnabled: boolean
  activityTypes: ActivityType[]
  subtypesByTypeId: Record<string, ActivityTypeSubtype[]>
  distinctions: string | null
}): GuideSearchItem[] {
  return groups.flatMap((g) => g.sections.flatMap(({ id, icon }): GuideSearchItem[] => {
    const section: GuideSearchItem = {
      key: `section:${id}`,
      label: t(`how_to_use.toc.${id}`),
      detail: t(`how_to_use.groups.${g.key}`),
      texts: [howToUseText(t(`how_to_use.${id}_body`), demosEnabled), id === 'distinctions' ? distinctions : null],
      icon,
      href: howToUseHref(id),
    }
    if (id !== 'activity_types') return [section]
    return [section, ...guideCardTypes(activityTypes).map((at): GuideSearchItem => ({
      key: `type:${at.id}`,
      label: at.name,
      detail: section.label,
      texts: [at.useThisWhen, at.usuallyAttachTo, at.examples, (subtypesByTypeId[at.id] ?? []).map((s) => s.name).join(', ')],
      icon: ListChecks,
      href: guideTypeHref(at.id),
    }))]
  }))
}
