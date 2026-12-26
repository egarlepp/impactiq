import type { LucideIcon } from 'lucide-react'

/** What a part of the Guide shows while it has nothing to list. */
export function GuideEmpty({ icon: Icon, title, body }: { icon: LucideIcon; title: string; body: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-gray-300 bg-white px-4 py-10 text-center dark:border-gray-700 dark:bg-gray-900">
      <Icon className="h-8 w-8 text-gray-400 dark:text-gray-600" />
      <p className="font-medium text-gray-700 dark:text-gray-200">{title}</p>
      <p className="max-w-md text-sm text-gray-500 dark:text-gray-400">{body}</p>
    </div>
  )
}
