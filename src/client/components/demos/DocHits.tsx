import { useTranslation } from 'react-i18next'
import { ExternalLink } from 'lucide-react'
import { splitDocSnippet, type DocSearchHit } from '../../../shared/docSources.js'

// Passages of the copied documentation (Playbooks → Documentation Sources) as
// a search returns them, drawn the same way wherever they show: Rescue Me in
// the presenter view and the Demo Library.

/** A documentation passage with the matched words marked. */
export function DocSnippet({ text }: { text: string }) {
  return (
    <>
      {splitDocSnippet(text).map((part, i) => (part.match
        ? <mark key={i} className="rounded bg-amber-100 px-0.5 text-gray-900 dark:bg-amber-500/30 dark:text-amber-100">{part.text}</mark>
        : <span key={i}>{part.text}</span>))}
    </>
  )
}

/** One passage: its heading, the text, where it is from and a link to the page. */
export function DocHitCard({ hit }: { hit: DocSearchHit }) {
  const { t } = useTranslation()
  return (
    <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-3 dark:border-sky-900 dark:bg-sky-950/30">
      <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{hit.heading || hit.title}</p>
      <p className="mt-1 text-sm text-gray-700 dark:text-gray-300"><DocSnippet text={hit.snippet} /></p>
      <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
        <span>{hit.heading ? `${hit.title} · ${hit.sourceName}` : hit.sourceName}</span>
        <a href={hit.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-indigo-700 hover:underline dark:text-indigo-300">
          <ExternalLink className="h-3 w-3" />{t('demos.run.rescue_docs_open')}
        </a>
      </p>
    </div>
  )
}
