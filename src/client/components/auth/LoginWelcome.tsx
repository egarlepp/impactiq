import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { BarChart3, CalendarCheck, MonitorPlay } from 'lucide-react'

// Left side of the split sign-in page (AuthShell's `aside`, wide screens
// only): what ImpactIQ does, written for someone who hasn't signed in yet.
// It sits on AuthShell's always-dark backdrop in both themes, so it uses
// white text rather than dark: variants.
function Feature({ icon, iconClass, title, body }: { icon: ReactNode; iconClass: string; title: string; body: string }) {
  return (
    <div className="flex items-start gap-4">
      <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-white/20 bg-white/10 ${iconClass}`}>
        {icon}
      </div>
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-bold text-white">{title}</h2>
        <p className="text-sm leading-relaxed text-blue-100">{body}</p>
      </div>
    </div>
  )
}

export function LoginWelcome() {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-7">
      {/* The product's own mark; the company logo sits above the card. */}
      <div className="flex items-center gap-4">
        <img src="/logo-9-iq-spark-arcs.svg" alt="" className="h-14 w-14 rounded-xl shadow-2xl" />
        <span className="text-5xl font-extrabold tracking-tight text-white">
          Impact<span className="text-blue-400">IQ</span>
        </span>
      </div>
      <div className="flex flex-col gap-3.5">
        <span className="self-start rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-blue-100">
          {t('login.welcome.badge')}
        </span>
        <p className="text-4xl font-extrabold leading-tight tracking-tight text-white xl:text-5xl">{t('login.welcome.headline')}</p>
        <p className="max-w-xl text-base leading-relaxed text-blue-100 xl:text-lg">{t('login.welcome.tagline')}</p>
      </div>
      <div className="flex max-w-xl flex-col gap-5">
        <Feature
          icon={<CalendarCheck className="h-5 w-5" />}
          iconClass="text-blue-300"
          title={t('login.welcome.log_title')}
          body={t('login.welcome.log_body')}
        />
        <Feature
          icon={<BarChart3 className="h-5 w-5" />}
          iconClass="text-emerald-300"
          title={t('login.welcome.capacity_title')}
          body={t('login.welcome.capacity_body')}
        />
        <Feature
          icon={<MonitorPlay className="h-5 w-5" />}
          iconClass="text-violet-300"
          title={t('login.welcome.demos_title')}
          body={t('login.welcome.demos_body')}
        />
      </div>
    </div>
  )
}
