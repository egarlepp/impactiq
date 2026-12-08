import type { ReactNode } from 'react'

// The description at the top of a Playbooks page (v1.562.0). The page's name
// is already in the header bar, so there is no title here, and the text runs
// the full width of the content column, like the cards under it.
export function PlaybookIntro({ children }: { children: ReactNode }) {
  return <p className="mb-4 text-sm text-gray-500 dark:text-gray-400">{children}</p>
}
