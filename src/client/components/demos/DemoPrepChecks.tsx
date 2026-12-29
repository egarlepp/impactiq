import { useTranslation } from 'react-i18next'
import { prepStepText, type DemoRunCheck } from '../../../shared/demoPrepSteps.js'

// The "Before you share your screen" checklist (Playbooks → Before You Share), drawn on the dark
// stage: in the Green room, and as the preview on the Playbooks page. A tick is never saved.

export function DemoPrepChecks({ checks }: { checks: readonly DemoRunCheck[] }) {
  const { t } = useTranslation()
  if (checks.length === 0) return <p className="py-3 text-sm text-[#d7e0f5]">{t('demos.green_room.no_checks')}</p>
  return (
    <ul className="divide-y divide-white/15">
      {checks.map((c) => (
        <li key={c.id}>
          <label className="flex cursor-pointer items-center gap-3 py-3 text-[15px] leading-snug">
            <input type="checkbox" className="peer h-[18px] w-[18px] shrink-0 accent-white" />
            <span className="min-w-0 break-words peer-checked:text-white/60 peer-checked:line-through">
              {prepStepText(c, t)}
              {c.products.length > 0 && <span className="block text-[13px] text-[#9db8ff]">{c.products.join(', ')}</span>}
            </span>
          </label>
        </li>
      ))}
    </ul>
  )
}
