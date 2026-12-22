import { useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Eye } from 'lucide-react'
import { lockControls } from '../../lib/readOnlyControls.js'

/**
 * Shows a settings page without letting the viewer change it: every control
 * is grayed out and can't be clicked or focused, apart from the ones that only
 * change what is on screen (lib/readOnlyControls.ts), and a note says why. It
 * works on the rendered page rather than through a prop on each control, so a
 * new control is covered without anyone remembering to. It is only the look:
 * the server refuses the change too (server/middleware/adminVisitor.ts).
 */
export function ReadOnlyArea({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const rootRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    lockControls(root)
    const observer = new MutationObserver(() => lockControls(root))
    observer.observe(root, { childList: true, subtree: true, attributeFilter: ['role', 'aria-haspopup', 'aria-expanded', 'data-view-control'] })
    return () => observer.disconnect()
  }, [])

  // A label still activates its control when the control itself is inert.
  const keepLabelsQuiet = (event: MouseEvent<HTMLDivElement>) => {
    const label = event.target instanceof Element ? event.target.closest('label') : null
    if (label?.control?.closest('[inert]')) event.preventDefault()
  }

  return (
    <div className="flex flex-col gap-4">
      <p role="note" className="flex items-start gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200">
        <Eye className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {t('admin.demo_access.admin_read_only')}
      </p>
      <div
        ref={rootRef}
        onClickCapture={keepLabelsQuiet}
        onDragStartCapture={(event) => event.preventDefault()}
        className="[&_[inert]]:cursor-not-allowed [&_[inert]:not(:disabled)]:opacity-40 [&_[inert]]:grayscale"
      >
        {children}
      </div>
    </div>
  )
}
