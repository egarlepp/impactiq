import { useTranslation } from 'react-i18next'
import { LifeBuoy } from 'lucide-react'
import { CardBar } from '../ui/card-bar.js'
import { DynamicIcon } from '../ui/icon-picker.js'
import { useTeam } from '../../hooks/useTeam.js'
import { guideCardTypes, guideTypeAnchor } from '../../lib/activityTypeGuide.js'
import { cn } from '../../lib/utils.js'
import { GuideEmpty } from './GuideEmpty.js'

// The team's activity types: when to use each one, what it usually attaches
// to and examples. Read only; an admin writes the text in Admin → Activity
// Types ("Classify Activity"). Every active type but Meeting gets a card, even
// before its text is written, so a new type shows up right away.

/** `target` is the element id of the card a link opened, which gets an outline. */
export function ActivityTypeCards({ target }: { target: string }) {
  const { t } = useTranslation()
  const { activityTypes, subtypesByTypeId } = useTeam()
  const cards = guideCardTypes(activityTypes)
  if (cards.length === 0) return <GuideEmpty icon={LifeBuoy} title={t('guide.empty_title')} body={t('guide.empty_body')} />
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
      {cards.map((at) => {
        const anchor = guideTypeAnchor(at.id)
        const texts = [
          { key: 'use_this_when', text: at.useThisWhen },
          { key: 'usually_attach_to', text: at.usuallyAttachTo },
          { key: 'examples', text: at.examples },
        ].filter((x) => x.text?.trim())
        const subtypes = subtypesByTypeId[at.id] ?? []
        return (
          <div key={at.id} id={anchor} className={cn('flex scroll-mt-4 flex-col gap-2 rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900', target === anchor && 'ring-2 ring-blue-500 dark:ring-blue-400')}>
            <CardBar className="mb-1 justify-start gap-2">
              {at.icon && (
                <DynamicIcon name={at.icon} className="card-bar-tile h-6 w-6 shrink-0" style={at.color ? { color: at.color } : undefined} />
              )}
              {!at.icon && at.color && <span className="inline-block h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: at.color }} />}
              <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{at.name}</h3>
            </CardBar>
            {texts.length === 0 && <p className="text-xs italic text-gray-500 dark:text-gray-400">{t('guide.no_details')}</p>}
            {texts.map(({ key, text }) => (
              <div key={key}>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{t(`guide.${key}`)}</p>
                <p className="text-xs text-gray-700 dark:text-gray-300">{text}</p>
              </div>
            ))}
            {subtypes.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1">
                {subtypes.map((s) => (
                  <span key={s.id} className="rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-[10px] text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300">
                    {s.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
