import { describe, it, expect } from 'vitest'
import { chunkPlainText, parseDemoAssessmentAnswer } from './assessmentPrompt.js'
import { cleanTranscriptText, presentDemoRubrics } from '../../../shared/demoAssessment.js'
import type { PromptRubric } from '../aiAssessments/prompt.js'

const rubric: PromptRubric = {
  id: 'r1', name: 'Demo Effectiveness', description: null, version: 3,
  criteria: [
    { id: 'c1', name: 'Tied to the pain', lookFor: null, weight: 3, anchors: {} },
    { id: 'c2', name: 'Next step', lookFor: null, weight: 1, anchors: {} },
  ],
}

describe('cleanTranscriptText', () => {
  it('drops caption numbering and timing, and keeps the words and speakers', () => {
    const vtt = 'WEBVTT\r\n\r\n1\r\n00:00:01.000 --> 00:00:04.000\r\n<v Dana Lee>Thanks for joining.</v>\r\n\r\n\r\n2\r\n00:00:04.500 --> 00:00:09.000\r\nSam Roe: Happy to be here.\r\n'
    expect(cleanTranscriptText(vtt)).toBe('Dana Lee: Thanks for joining.\n\nSam Roe: Happy to be here.')
    expect(cleanTranscriptText('1\n00:01,000 --> 00:02,000\nHello\n')).toBe('Hello')
  })
})

describe('chunkPlainText', () => {
  it('splits on whole lines, cuts an oversized line, and reports what it dropped', () => {
    expect(chunkPlainText('aaaa\nbbbb\ncccc', 10, 5)).toEqual({ chunks: ['aaaa\nbbbb', 'cccc'], truncated: false })
    expect(chunkPlainText('x'.repeat(25), 10, 5).chunks.map((c) => c.length)).toEqual([10, 10, 5])
    expect(chunkPlainText('aaaa\nbbbb\ncccc\ndddd\neeee', 6, 2)).toEqual({ chunks: ['aaaa', 'bbbb'], truncated: true })
  })
})

describe('parseDemoAssessmentAnswer', () => {
  it('reads coaching and levels, and treats a missing or bad level as not observed', () => {
    const parsed = parseDemoAssessmentAnswer('```json\n' + JSON.stringify({
      summary: ' You showed one flow. ',
      strengths: [{ text: 'Clear opening', quote: ' as you said ' }, { text: '   ', quote: null }],
      improvements: ['Slow down'],
      missed: [],
      criteria: [{ criterion: 'a1.k1', level: '4', rationale: 'Good', coaching: 'Keep it', quotes: ['q', 'q', ''] }, { criterion: 'A1.K2', level: 9 }],
    }) + '\n```', [rubric])!
    expect(parsed.analysis).toEqual({ summary: 'You showed one flow.', strengths: [{ text: 'Clear opening', quote: 'as you said' }], improvements: [{ text: 'Slow down', quote: null }], missed: [] })
    expect(parsed.rubrics[0]).toMatchObject({ assessmentId: 'r1', version: 3, zeroed: 60, observed: 80, notObservedCount: 1, criteriaCount: 2 })
    expect(parsed.rubrics[0]!.criteria[0]).toEqual({ criterionId: 'c1', name: 'Tied to the pain', weight: 3, level: 4, rationale: 'Good', coaching: 'Keep it', quotes: ['q'] })
    expect(parsed.rubrics[0]!.criteria[1]).toMatchObject({ level: null, rationale: null, coaching: null, quotes: [] })
  })

  it('answers null for anything that is not a usable answer', () => {
    expect(parseDemoAssessmentAnswer('not json', [rubric])).toBeNull()
    expect(parseDemoAssessmentAnswer('{"summary":""}', [])).toBeNull()
    expect(parseDemoAssessmentAnswer('{"criteria":"x"}', [rubric])).toBeNull()
  })
})

describe('presentDemoRubrics', () => {
  it('leaves levels, weights and scores out for anyone but a leader', () => {
    const stored = parseDemoAssessmentAnswer(JSON.stringify({ summary: 's', criteria: [{ criterion: 'A1.K1', level: 2, rationale: 'r', coaching: 'c', quotes: [] }] }), [rubric])!.rubrics
    const presenter = presentDemoRubrics(stored, false)
    expect(presenter[0]!.scores).toBeUndefined()
    expect(presenter[0]!.criteria[0]).toEqual({ name: 'Tied to the pain', observed: true, rationale: 'r', coaching: 'c', quotes: [] })
    expect(presenter[0]!.criteria[1]!.observed).toBe(false)
    const leader = presentDemoRubrics(stored, true)
    expect(leader[0]!.scores).toEqual({ zeroed: 30, observed: 40, notObservedCount: 1, criteriaCount: 2 })
    expect(leader[0]!.criteria[0]).toMatchObject({ level: 2, weight: 3 })
  })
})
