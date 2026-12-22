const CONTROLS = [
  'button',
  'input',
  'select',
  'textarea',
  "[contenteditable='true']",
  "[role='switch']",
  "[role='checkbox']",
  "[role='combobox']",
].join(',')

/**
 * Controls that only change what is on screen stay live: tabs, expanders
 * (a combobox also has aria-expanded, but it holds a value), table headers
 * and anything inside `data-view-control` (filters, paging).
 */
const VIEW_CONTROLS = [
  "[role='tab']",
  "[aria-expanded]:not([aria-haspopup]):not([role='combobox'])",
  'th *',
  '[data-view-control]',
  '[data-view-control] *',
].join(',')

/** Marks every control in `root` that changes something as inert. */
export function lockControls(root: ParentNode): void {
  for (const el of root.querySelectorAll<HTMLElement>(CONTROLS)) {
    const locked = !el.matches(VIEW_CONTROLS)
    if (el.hasAttribute('inert') !== locked) el.toggleAttribute('inert', locked)
  }
}
