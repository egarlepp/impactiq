import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Minus, Plus } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { PLAYBOOK_SECTION_ICONS } from '../../lib/playbookSections.js'
import { SKILL_CONTENT_KINDS, SKILL_CONTENT_SECTION, totalSkillContent, type SkillContentCounts } from '../../../shared/skillGaps.js'
import { INFO_PILL, MUTED_PILL, WARN_PILL } from '../demos/demoUi.js'

/**
 * The Playbooks content that fits one skill, a pill per kind (v1.621.0). The
 * pills are links only for someone who can open Playbooks.
 */
export function SkillContentPills({ counts, canOpenPlaybooks }: { counts: SkillContentCounts; canOpenPlaybooks: boolean }) {
  const { t } = useTranslation()
  if (totalSkillContent(counts) === 0) {
    return canOpenPlaybooks
      ? <Link to={`/playbooks?section=${SKILL_CONTENT_SECTION.open_question}`} className={cn(WARN_PILL, 'hover:underline')}><Plus className="h-3 w-3" />{t('skills.content_none_add')}</Link>
      : <span className={MUTED_PILL}><Minus className="h-3 w-3" />{t('skills.content_none')}</span>
  }
  return (
    <>
      {SKILL_CONTENT_KINDS.filter((k) => counts[k] > 0).map((kind) => {
        const section = SKILL_CONTENT_SECTION[kind]
        const Icon = PLAYBOOK_SECTION_ICONS[section]
        const body = <><Icon className="h-3 w-3" />{t(`skills.content.${kind}`, { count: counts[kind] })}</>
        return canOpenPlaybooks
          ? <Link key={kind} to={`/playbooks?section=${section}`} className={cn(INFO_PILL, 'hover:underline')}>{body}</Link>
          : <span key={kind} className={INFO_PILL}>{body}</span>
      })}
    </>
  )
}
