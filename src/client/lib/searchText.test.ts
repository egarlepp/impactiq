import { describe, expect, it } from 'vitest'
import { findMatches } from './searchText.js'

const items = [
  { label: 'Linking to the CRM', detail: 'Log Your Week', texts: ['Connect **Outlook** first.\n\nThen approve the activity and pick a deal.'] },
  { label: 'My Settings', detail: 'Get Started', texts: ['Outlook can be connected here.', null] },
  { label: 'Approve an activity', detail: 'Log Your Week', texts: ['See [My Settings](/settings).'] },
]
const labels = (q: string) => findMatches(items, q).map((i) => i.label)

describe('findMatches', () => {
  it('puts a name before text, and keeps the order of equal matches', () => {
    expect(labels('settings')).toEqual(['My Settings', 'Approve an activity'])
    expect(labels('outlook')).toEqual(['Linking to the CRM', 'My Settings'])
  })

  it('finds words in any order, and only where all of them are', () => {
    expect(labels('activity approve')).toEqual(['Approve an activity', 'Linking to the CRM'])
    expect(labels('outlook banana')).toEqual([])
    expect(labels('settings started')).toEqual(['My Settings'])
  })

  it('shows the words around a text match, without Markdown', () => {
    expect(findMatches(items, 'connect outlook')[0]).toMatchObject({ detail: 'Connect Outlook first. Then approve the activity and pi…', inText: true })
    expect(findMatches(items, 'my settings')[0]).toMatchObject({ detail: 'Get Started', inText: false })
  })

  it('finds nothing for an empty search', () => {
    expect(labels('   ')).toEqual([])
  })
})
