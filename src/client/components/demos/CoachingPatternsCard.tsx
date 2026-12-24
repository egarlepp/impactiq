import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, Hourglass, Lightbulb, Repeat, TrendingUp } from 'lucide-react'
import { api } from '../../lib/api.js'
import { cn } from '../../lib/utils.js'
import { AI_ASSESSMENT_MAX_LEVEL } from '../../../shared/aiAssessments.js'
import { COACHING_PATTERN_MIN_DEMOS, type CoachingPatterns, type CoachingTheme } from '../../../shared/skillGaps.js'
import { CardBar } from '../ui/card-bar.js'
import { SkillContentPills } from '../skills/SkillContentPills.js'
import { CARD } from './demoUi.js'
import { SECTION_TITLE } from './DemoTabs.js'

// Across Your Demos (v1.621.0), on top of a demo's Coaching tab: what keeps
// coming up in the presenter's newest coached demos. The presenter reads how
// often and the tip; their leaders also read the levels, which the server
// sends to nobody else.

const MUTED = 'text-xs text-gray-500 dark:text-gray-400'

function Marks({ theme }: { theme: CoachingTheme }) {
  const { t } = useTranslation()
  if (theme.levels) {
    return (
      <div>
        <div className="flex flex-wrap gap-1">
          {theme.levels.map((level, i) => (
            <span
              key={i}
              title={level === null ? t('demos.coaching.not_observed') : t('demos.coaching.level', { level })}
              className={cn(
                'inline-flex h-6 w-6 items-center justify-center rounded border text-xs font-semibold tabular-nums',
                theme.cameUp[i]
                  ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                  : 'border-gray-200 bg-gray-50 text-gray-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300',
              )}
            >
              {level ?? '–'}
            </span>
          ))}
        </div>
        <p className={cn(MUTED, 'mt-1')}>
          {theme.avgLevel == null ? t('demos.patterns.average_none') : t('demos.patterns.average', { level: theme.avgLevel, max: AI_ASSESSMENT_MAX_LEVEL })}
        </p>
      </div>
    )
  }
  return (
    <div>
      <div className="flex flex-wrap gap-1.5" aria-hidden="true">
        {theme.cameUp.map((hit, i) => (
          <span key={i} className={cn('h-3 w-3 rounded-full border', hit ? 'border-amber-500 bg-amber-500 dark:border-amber-400 dark:bg-amber-400' : 'border-gray-300 bg-transparent dark:border-gray-600')} />
        ))}
      </div>
      <p className={cn(MUTED, 'mt-1')}>{t('demos.patterns.oldest_first')}</p>
    </div>
  )
}

function Message({ icon: Icon, title, text }: { icon: typeof Hourglass; title: string; text: string }) {
  return (
    <div className="flex flex-col items-center gap-1 py-3 text-center">
      <Icon className="h-6 w-6 text-gray-400 dark:text-gray-500" />
      <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</p>
      <p className="max-w-prose text-sm text-gray-500 dark:text-gray-400">{text}</p>
    </div>
  )
}

/** `runAt` is when this demo was last coached, so a new run reads the patterns again. */
export function CoachingPatternsCard({ demoId, ownerName, runAt }: { demoId: string; ownerName: string; runAt: string | null }) {
  const { t } = useTranslation()
  const [state, setState] = useState<{ demoId: string; data: CoachingPatterns } | null>(null)

  useEffect(() => {
    let stale = false
    // An extra on top of the tab: when it can't be read, the tab stands on its own.
    void api.get<CoachingPatterns>(`/api/demos/${demoId}/coaching-patterns`).then((res) => {
      if (!stale && res.data) setState({ demoId, data: res.data })
    })
    return () => { stale = true }
  }, [demoId, runAt])

  const data = state?.demoId === demoId ? state.data : null
  if (!data?.visible) return null
  const few = data.coached < COACHING_PATTERN_MIN_DEMOS
  return (
    <section className={CARD}>
      <CardBar>
        <h3 className={SECTION_TITLE}>
          <Repeat className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          {data.seesLevels ? t('demos.patterns.title_leader', { name: ownerName }) : t('demos.patterns.title')}
        </h3>
        {!few && <span className={MUTED}>{t('demos.patterns.last', { count: data.coached })}</span>}
      </CardBar>
      {few && (
        <Message
          icon={Hourglass}
          title={t('demos.patterns.few_title', { min: COACHING_PATTERN_MIN_DEMOS })}
          text={data.seesLevels ? t('demos.patterns.few_leader', { count: data.coached, name: ownerName }) : t('demos.patterns.few_hint', { count: data.coached })}
        />
      )}
      {!few && data.themes.length === 0 && <Message icon={CheckCircle2} title={t('demos.patterns.none_title')} text={t('demos.patterns.none_hint')} />}
      {data.themes.length > 0 && (
        <ul>
          {data.themes.map((theme) => {
            const counts = data.content?.[theme.key]
            return (
              <li key={theme.key} className="grid gap-x-5 gap-y-2 border-t border-gray-100 py-3 first:border-t-0 first:pt-0 last:pb-0 dark:border-gray-700 lg:grid-cols-[minmax(0,1fr)_11.5rem_minmax(0,1.6fr)]">
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold text-gray-900 dark:text-gray-100">{theme.name}</p>
                  <p className={MUTED}>{t('demos.patterns.came_up', { hits: theme.hits, of: theme.of })}</p>
                </div>
                <Marks theme={theme} />
                <div className="min-w-0">
                  {theme.tip && (
                    <p className="flex items-start gap-1.5 text-sm text-indigo-800 dark:text-indigo-200">
                      <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" /><span className="min-w-0 break-words">{theme.tip}</span>
                    </p>
                  )}
                  {counts && <div className="mt-2 flex flex-wrap gap-1.5"><SkillContentPills counts={counts} canOpenPlaybooks={data.canOpenPlaybooks} /></div>}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {data.improving.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1 border-t border-gray-100 pt-3 dark:border-gray-700">
          {data.improving.map((g) => (
            <li key={g.name} className="flex items-start gap-1.5 text-sm text-emerald-700 dark:text-emerald-300">
              <TrendingUp className="mt-0.5 h-4 w-4 shrink-0" /><span>{t('demos.patterns.improving', { name: g.name, before: g.before, since: g.since })}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
