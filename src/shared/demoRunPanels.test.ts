import { describe, it, expect } from 'vitest'
import { DEFAULT_PINNED_PANELS, readPinnedPanels, RUN_PINNED_MAX, togglePinnedPanel } from './demoRunPanels.js'

describe('demoRunPanels (v1.569.0)', () => {
  it('starts with nothing pinned, and reads what the browser stored', () => {
    expect(DEFAULT_PINNED_PANELS).toEqual([])
    expect(readPinnedPanels(null)).toEqual([])
    // Unpinning everything is a choice that stays.
    expect(readPinnedPanels('[]')).toEqual([])
    expect(readPinnedPanels('["value","nope",7,"value","stories"]')).toEqual(['value', 'stories'])
    expect(readPinnedPanels('{"rescue":true}')).toEqual([])
    expect(readPinnedPanels('not json')).toEqual([])
    expect(readPinnedPanels('["rescue","objections","competitors","discovery","value","stories"]')).toHaveLength(RUN_PINNED_MAX)
  })

  it('pins and unpins a panel, dropping the one pinned longest past the limit', () => {
    expect(togglePinnedPanel(['rescue', 'discovery'], 'rescue')).toEqual(['discovery'])
    expect(togglePinnedPanel([], 'value')).toEqual(['value'])
    expect(togglePinnedPanel(['rescue', 'objections', 'competitors', 'discovery'], 'value')).toEqual(['objections', 'competitors', 'discovery', 'value'])
  })
})
