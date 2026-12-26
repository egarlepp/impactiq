import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlertCircle, CheckCircle2, GraduationCap, Hourglass, Info, Lightbulb, ThumbsUp, TrendingUp, UserRoundCheck, type LucideIcon } from 'lucide-react'
import { api } from '../../lib/api.js'
import { hasPermission, useCurrentUser } from '../../hooks/useCurrentUser.js'
import { ONE_TO_ONE_MIN_WORK, type OneToOnePrep, type OneToOneSkill } from '../../../shared/skillGaps.js'
import { SkillLevelBoxes } from '../skills/SkillLevelBoxes.js'
import { CardBar } from '../ui/card-bar.js'
import { Dialog } from '../ui/dialog.js'
import { Spinner } from '../ui/spinner.js'

// 1:1 Prep (v1.622.0), opened from a name in By Person: what to start with and
// what to work on, from the person's newest scored calls and coached demos.
// The server answers only a leader of the person's own team or an App Admin.

const CARD = 'rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800'
const MUTED = 'text-xs text-gray-500 dark:text-gray-400'

export function Skill({ skill, children }: { skill: OneToOneSkill; children?: React.ReactNode }) {
  return (
    <li className="border-t border-gray-100 py-3 first:border-t-0 first:pt-0 last:pb-0 dark:border-gray-700">
      <p className="mb-1.5 break-words text-sm font-semibold text-gray-900 dark:text-gray-100">{skill.name}</p>
      <SkillLevelBoxes levels={skill.levels} />
      {children}
    </li>
  )
}

function Part({ icon: Icon, title, empty, children }: { icon: LucideIcon; title: string; empty: string | null; children: React.ReactNode }) {
  return (
    <section className={CARD}>
      <CardBar>
        <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
          <Icon className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{title}
        </h3>
      </CardBar>
      {empty ? <p className="text-sm text-gray-500 dark:text-gray-400">{empty}</p> : <ul>{children}</ul>}
    </section>
  )
}

export function OneToOnePrepDrawer({ teamId, person, onClose }: { teamId: string; person: { userId: string; name: string }; onClose: () => void }) {
  const { t } = useTranslation()
  const { user } = useCurrentUser()
  const [prep, setPrep] = useState<OneToOnePrep | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let stale = false
    setPrep(null)
    setError(null)
    const qs = new URLSearchParams({ teamId, userId: person.userId })
    void api.get<OneToOnePrep>(`/api/dashboards/one-to-one-prep?${qs.toString()}`).then((res) => {
      if (stale) return
      setPrep(res.data ?? null)
      setError(res.data ? null : res.error ?? 'errors.network')
    })
    return () => { stale = true }
  }, [teamId, person.userId])

  const sources = prep && [
    prep.calls > 0 ? t('skills.calls', { count: prep.calls }) : null,
    prep.demos > 0 ? t('skills.demos', { count: prep.demos }) : null,
  ].filter(Boolean).join(', ')

  return (
    <Dialog open onClose={onClose} title={t('leader.one_to_one.title', { name: person.name })} titleIcon={UserRoundCheck}>
      {!prep && !error && <div className="flex justify-center py-10"><Spinner className="h-5 w-5" /></div>}
      {error && <p className="flex items-center gap-1.5 text-sm text-red-700 dark:text-red-300"><AlertCircle className="h-4 w-4 shrink-0" />{t(error, { defaultValue: error })}</p>}
      {prep && (
        <div className="flex flex-col gap-4">
          <p className="flex items-start gap-2 rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm text-indigo-900 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />{t('leader.one_to_one.note')}
          </p>
          {!prep.enough && (
            <div className="flex flex-col items-center gap-1 py-6 text-center">
              <Hourglass className="h-6 w-6 text-gray-400 dark:text-gray-500" />
              <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t('leader.one_to_one.few_title')}</p>
              <p className="max-w-prose text-sm text-gray-500 dark:text-gray-400">{t('leader.one_to_one.few_hint', { sources, min: ONE_TO_ONE_MIN_WORK })}</p>
            </div>
          )}
          {prep.enough && (
            <>
              <p className={MUTED}>{t('leader.one_to_one.from', { sources })}</p>
              <Part icon={ThumbsUp} title={t('leader.one_to_one.praise')} empty={prep.praise.length === 0 ? t('leader.one_to_one.praise_none') : null}>
                {prep.praise.map((s) => (
                  <Skill key={s.key} skill={s}>
                    <p className="mt-1.5 flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-300">
                      {s.improving ? <TrendingUp className="h-3.5 w-3.5 shrink-0" /> : <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
                      {t(s.improving ? 'leader.one_to_one.improving' : 'leader.one_to_one.steady')}
                    </p>
                  </Skill>
                ))}
              </Part>
              <Part icon={Lightbulb} title={t('leader.one_to_one.work_on')} empty={prep.workOn.length === 0 ? t('leader.one_to_one.work_on_none') : null}>
                {prep.workOn.map((s) => (
                  <Skill key={s.key} skill={s}>
                    {s.tip
                      ? <p className="mt-1.5 flex items-start gap-1.5 text-sm text-indigo-800 dark:text-indigo-200"><Lightbulb className="mt-0.5 h-4 w-4 shrink-0" /><span className="min-w-0 break-words">{s.tip}</span></p>
                      : s.why && <p className="mt-1.5 break-words text-sm text-gray-600 dark:text-gray-300">{t('leader.one_to_one.why', { why: s.why })}</p>}
                  </Skill>
                ))}
              </Part>
              <p className={MUTED}>{t('leader.one_to_one.legend')}</p>
            </>
          )}
          {prep.latestDemoId && hasPermission(user, 'demos') && (
            <Link to={`/demos/${prep.latestDemoId}?tab=coaching`} className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-blue-600 hover:underline dark:text-blue-400">
              <GraduationCap className="h-4 w-4" />{t('leader.one_to_one.open_demo')}
            </Link>
          )}
        </div>
      )}
    </Dialog>
  )
}
