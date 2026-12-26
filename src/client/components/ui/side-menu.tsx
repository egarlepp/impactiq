import { useEffect, useId, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { useIsMobile } from '../../hooks/useIsMobile.js'
import { cn } from '../../lib/utils.js'

// The second-tier menu of a page with many sections (Admin, Playbooks). From
// the md breakpoint up it is a column beside the page. On a phone it folds
// into one bar that names the open section; tapping the bar drops the whole
// menu over the page, and picking a section closes it again. Not a second
// hamburger: the header's one already opens the app's own menu.
//
// The parent must be `relative flex min-h-0 flex-1 flex-col md:flex-row`, with
// this first and the page's scroll area after it: the open menu fills it.

interface SideMenuProps {
  /** Names the menu for screen readers, e.g. "Admin". */
  label: string
  /** The open section, shown on the phone bar. */
  current: { icon: ComponentType<{ className?: string }>; name: string; group?: string }
  /** Phone only: a control kept in reach under the bar, such as the team picker. */
  below?: ReactNode
  /** The menu itself. Call `close` when a section is picked. */
  children: (close: () => void) => ReactNode
}

export function SideMenu({ label, current, below, children }: SideMenuProps) {
  const isMobile = useIsMobile()
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const barRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLElement>(null)
  const close = () => setOpen(false)

  // Widening the window past the phone layout must not leave it open for later.
  useEffect(() => { if (!isMobile) setOpen(false) }, [isMobile])

  useEffect(() => {
    if (!open) return
    menuRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'center' })
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      barRef.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  if (!isMobile) {
    return (
      <div className="flex w-60 shrink-0 flex-col border-r border-gray-200 bg-white print:hidden dark:border-gray-700 dark:bg-gray-900">
        <nav aria-label={label} className="flex flex-col gap-0.5 overflow-y-auto p-2">{children(close)}</nav>
      </div>
    )
  }

  const Icon = current.icon
  return (
    <>
      <div className="relative z-20 shrink-0 border-b border-gray-200 bg-white print:hidden dark:border-gray-700 dark:bg-gray-900">
        <button
          ref={barRef}
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          aria-label={`${label}: ${current.name}`}
          className="flex h-12 w-full items-center gap-2.5 px-4 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-800"
        >
          <Icon className="theme-icon h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
          <span className="min-w-0 truncate font-medium text-gray-900 dark:text-gray-100">{current.name}</span>
          {current.group && <span className="ml-auto min-w-0 shrink-[2] truncate text-xs text-gray-500 dark:text-gray-400">{current.group}</span>}
          <ChevronDown className={cn('h-4 w-4 shrink-0 text-gray-500 transition-transform dark:text-gray-400', !current.group && 'ml-auto', open && 'rotate-180')} />
        </button>
        {below && !open && <div className="px-4 pb-2">{below}</div>}
      </div>
      {open && (
        <div className="absolute inset-x-0 bottom-0 top-12 z-30 flex flex-col bg-black/40 print:hidden" onClick={close}>
          <nav
            ref={menuRef}
            id={menuId}
            aria-label={label}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-full flex-col gap-0.5 overflow-y-auto overscroll-contain border-b border-t border-gray-200 bg-white p-2 shadow-lg dark:border-gray-700 dark:bg-gray-900"
          >
            {children(close)}
          </nav>
        </div>
      )}
    </>
  )
}
