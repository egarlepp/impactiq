import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { BookOpenText } from 'lucide-react'
import { Input } from '../ui/input.js'
import { Textarea } from '../ui/textarea.js'
import { FieldLabel } from './FormSection.js'
import { ScopedLibraryPage, type ScopedLibraryConfig } from './demoContent/ScopedLibraryPage.js'
import { DEMO_LABEL_MAX } from '../../../shared/demoContent.js'
import { SCRIPT_LIBRARY_MAX, STORY_FIELDS, STORY_PROFILE_MAX, STORY_TEXT_MAX, type DemoStory, type StoryField } from '../../../shared/demoScriptLibrary.js'

// Playbooks → Build The Script → Stories (v1.543.0, docs/demos.md): a customer
// story told to prove a point. Never names the customer: who they are, the
// situation, what they did and the result.

type Form = Pick<DemoStory, 'title' | StoryField>

const BLANK: Form = { title: '', customerProfile: '', situation: '', approach: '', result: '' }
const LONG_FIELDS = STORY_FIELDS.filter((f) => f !== 'customerProfile')

export function DemoStoriesConfig() {
  const { t } = useTranslation()
  const config = useMemo((): ScopedLibraryConfig<DemoStory, Form> => ({
    endpoint: '/api/playbooks/demo-stories',
    kind: 'stories',
    section: 'demo_stories',
    icon: BookOpenText,
    i18n: 'admin.demo_stories',
    max: SCRIPT_LIBRARY_MAX,
    blank: BLANK,
    toForm: (item) => ({ title: item.title, customerProfile: item.customerProfile, situation: item.situation, approach: item.approach, result: item.result }),
    missing: (form) => [
      ...(form.title.trim() ? [] : [t('admin.demo_stories.field_title')]),
      ...(form.situation.trim() || form.result.trim() ? [] : [t('admin.demo_stories.need_body')]),
    ],
    body: (form) => ({ title: form.title.trim(), customerProfile: form.customerProfile.trim(), situation: form.situation.trim(), approach: form.approach.trim(), result: form.result.trim() }),
    label: (item) => item.title,
    sort: (a, b) => a.title.toLowerCase().localeCompare(b.title.toLowerCase()),
    renderRow: (item) => (
      <details className="group">
        <summary className="cursor-pointer list-none text-sm font-medium text-gray-900 marker:hidden dark:text-gray-100">
          {item.title}
          {item.customerProfile && <span className="ml-2 text-xs font-normal text-gray-500 dark:text-gray-400">{item.customerProfile}</span>}
          {item.result && <span className="mt-0.5 block text-xs font-normal text-gray-600 group-open:hidden dark:text-gray-300">{item.result}</span>}
        </summary>
        <dl className="mt-2 flex flex-col gap-1.5">
          {LONG_FIELDS.filter((f) => item[f].trim() !== '').map((f) => (
            <div key={f}>
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{t(`demos.story.${f}`)}</dt>
              <dd className="whitespace-pre-wrap text-sm text-gray-700 dark:text-gray-300">{item[f]}</dd>
            </div>
          ))}
        </dl>
      </details>
    ),
    renderFields: (form, set) => (
      <>
        <div className="flex flex-col gap-1">
          <FieldLabel required htmlFor="demo-story-title">{t('admin.demo_stories.field_title')}</FieldLabel>
          <Input id="demo-story-title" value={form.title} maxLength={DEMO_LABEL_MAX} onChange={(e) => set({ title: e.target.value })} placeholder={t('admin.demo_stories.field_title_placeholder')} />
        </div>
        <div className="flex flex-col gap-1">
          <FieldLabel htmlFor="demo-story-customerProfile">{t('demos.story.customerProfile')}</FieldLabel>
          <Input id="demo-story-customerProfile" value={form.customerProfile} maxLength={STORY_PROFILE_MAX} onChange={(e) => set({ customerProfile: e.target.value })} placeholder={t('admin.demo_stories.profile_placeholder')} />
          <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('admin.demo_stories.profile_hint')}</p>
        </div>
        {LONG_FIELDS.map((f) => (
          <div key={f} className="flex flex-col gap-1">
            <FieldLabel htmlFor={`demo-story-${f}`}>{t(`demos.story.${f}`)}</FieldLabel>
            <Textarea id={`demo-story-${f}`} rows={3} value={form[f]} maxLength={STORY_TEXT_MAX} onChange={(e) => set({ [f]: e.target.value })} placeholder={t(`admin.demo_stories.placeholder_${f}`)} />
          </div>
        ))}
      </>
    ),
    dialogClassName: 'max-w-2xl',
  }), [t])

  return <ScopedLibraryPage config={config} />
}
