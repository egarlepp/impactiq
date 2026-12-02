// The browser side of the presenter view's extra windows; the rest is in src/shared/demoRunWindow.ts.
export * from '../../shared/demoRunWindow.js'

interface DocumentPictureInPicture {
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>
}

/** The browser's floating-window API, where it has one. */
export function floatingWindowApi(host: Window = window): DocumentPictureInPicture | null {
  const pip = (host as Window & { documentPictureInPicture?: DocumentPictureInPicture }).documentPictureInPicture
  return pip && typeof pip.requestWindow === 'function' ? pip : null
}

/** Gives a new window the page's styles, theme and language, so the same components look the same in it. */
export function copyPageLook(from: Document, to: Document): void {
  to.documentElement.className = from.documentElement.className
  to.documentElement.lang = from.documentElement.lang
  to.documentElement.dir = from.documentElement.dir
  to.documentElement.style.cssText = from.documentElement.style.cssText
  for (const sheet of Array.from(from.styleSheets)) {
    try {
      const style = to.createElement('style')
      style.textContent = Array.from(sheet.cssRules).map((rule) => rule.cssText).join('\n')
      to.head.appendChild(style)
    } catch {
      // A stylesheet from another origin can't be read, only linked.
      if (!sheet.href) continue
      const link = to.createElement('link')
      link.rel = 'stylesheet'
      link.href = sheet.href
      to.head.appendChild(link)
    }
  }
}
