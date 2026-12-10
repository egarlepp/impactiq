import { describe, expect, it } from 'vitest'
import { demoTranscriptHealth } from './overview.js'

const MB = 1024 * 1024
const facts = { count: 12, bytes: 3 * MB, newCount: 2, newBytes: MB / 2, largestBytes: 200_000, links: 40 }

describe('App Health: demo transcripts', () => {
  it('reports the kept transcripts and linked calls, healthy under the warning size', () => {
    expect(demoTranscriptHealth(facts, 1024)).toEqual([{
      key: 'demo_transcripts', status: 'ok',
      params: { count: 12, bytes: 3 * MB, newCount: 2, newBytes: MB / 2, largestBytes: 200_000, limitBytes: 1024 * MB, links: 40 },
    }])
  })

  it('warns once they take more than the size set in Demo Settings', () => {
    const [line] = demoTranscriptHealth(facts, 2)
    expect(line).toMatchObject({ key: 'demo_transcripts_over', status: 'warning', params: { limitBytes: 2 * MB } })
  })
})
