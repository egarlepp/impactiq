import { describe, it, expect } from 'vitest'
import { sharePct, summarizeProductFit } from './productFit.js'

const products = [{ id: 'p1', name: 'Vault' }, { id: 'p2', name: 'Ledger' }, { id: 'p3', name: 'Idle' }]

describe('summarizeProductFit', () => {
  it('counts a shared deal under each product and once in the totals', () => {
    const d = summarizeProductFit(products, [
      { productIds: ['p1', 'p2'], hours: 2, deal: { key: 'a', outcome: 'won', acv: 1000 } },
      // The same deal again with a smaller amount: one deal, the larger amount.
      { productIds: ['p1'], hours: 1.5, deal: { key: 'a', outcome: 'won', acv: 400 } },
      { productIds: ['p2'], hours: 1, deal: { key: 'b', outcome: 'pipeline', acv: 300 } },
      { productIds: ['p2'], hours: 1, deal: { key: 'c', outcome: 'cancelled', acv: 9999 } },
      { productIds: ['p1'], hours: 4, deal: null },
      // A product outside the scope: not counted anywhere.
      { productIds: ['other'], hours: 50, deal: { key: 'z', outcome: 'won', acv: 5 } },
    ], null)
    expect(d.demos).toBe(false)
    expect(d.totals).toEqual({ hours: 9.5, activities: 5, demosHeld: 0, deals: { open: 1, won: 1, lost: 0 }, acv: { pipeline: 300, won: 1000, lost: 0 } })
    expect(d.products.map((p) => p.id)).toEqual(['p1', 'p2'])
    expect(d.products[0]).toMatchObject({ hours: 7.5, activities: 3, deals: { open: 0, won: 1, lost: 0 }, acv: { pipeline: 0, won: 1000, lost: 0 } })
    expect(d.products[1]).toMatchObject({ hours: 4, activities: 3, deals: { open: 1, won: 1, lost: 0 }, acv: { pipeline: 300, won: 1000, lost: 0 } })
  })

  it('reads fit, gap and the top competitor from held demos', () => {
    const d = summarizeProductFit(products, [], [
      { productIds: ['p1'], assessmentCategory: 'fit', competitors: ['Rival', 'rival'] },
      { productIds: ['p1', 'p2'], assessmentCategory: 'gap', competitors: ['Rival', 'Other'] },
      { productIds: ['p2'], assessmentCategory: 'gap', competitors: [] },
      { productIds: ['p2'], assessmentCategory: null, competitors: ['Other'] },
      { productIds: ['p3'], assessmentCategory: 'gap', competitors: [] },
    ])
    expect(d.totals.demosHeld).toBe(5)
    expect(d.products.find((p) => p.id === 'p1')).toMatchObject({ demos: 2, assessed: 2, fit: 1, gap: 1, topCompetitor: { name: 'Rival', demos: 2 } })
    expect(d.products.find((p) => p.id === 'p2')).toMatchObject({ demos: 3, assessed: 2, fit: 0, gap: 2, topCompetitor: { name: 'Other', demos: 2 } })
    // One assessed demo is too few to name a product for its gaps.
    expect(d.mostGaps).toEqual({ name: 'Ledger', gap: 2, assessed: 2 })
  })

  it('works out a share', () => {
    expect(sharePct(1, 3)).toBe(33)
    expect(sharePct(0, 0)).toBeNull()
  })
})
