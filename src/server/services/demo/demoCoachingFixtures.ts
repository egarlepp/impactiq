import { and, desc, eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { demoAssessments, demos } from '../../../../drizzle/schema.js'
import { scoreDemoRubric, type DemoAnalysis, type DemoCriterionResult, type DemoRubricResult } from '../../../shared/demoAssessment.js'
import { cleanReviewPick } from '../../../shared/demoReview.js'
import { rubricsForDemo } from '../demos/assessment.js'

// Sample demo coaching for Demo Data (v1.497.0): the reviewed sample demos
// get the Coaching tab filled in, as if their presenter had run it on a
// transcript, scored against whatever AI Assessment is assigned to the demo
// team's Demo type. Nothing here calls the AI, and the demo team still
// refuses a real run (demo_data). The rows go with the demos on Remove.

export const DEMO_COACHING_MODEL = 'demo-data'

interface DemoCoachingFixture {
  analysis: DemoAnalysis
  /** Levels given to a rubric's criteria in turn; null = not observed. */
  levels: (number | null)[]
  leader: { score: number; note: string } | null
}

export const DEMO_COACHING_FIXTURES: Record<'landed_well' | 'mixed' | 'did_not_land', DemoCoachingFixture> = {
  landed_well: {
    analysis: {
      summary: 'You opened by repeating the problem they described and showed one request going from intake to an owner without leaving the screen. The operations lead followed along and asked how approvals work during leave, which you answered from the product. The call ended with a clear ask for a technical session.',
      strengths: [
        { text: 'You started from their problem, not from the product. It set up every step that followed.', quote: 'Last time you told me requests get lost between teams, so that is where I will start.' },
        { text: 'You let the operations lead drive one step, which made the result theirs.', quote: 'Go ahead and assign it yourself, I will stay quiet.' },
        { text: 'You confirmed the next step and who attends before closing.', quote: null },
      ],
      improvements: [
        { text: 'The reporting question came up twice. Answer it the first time, even briefly, and say when you will show it.', quote: 'Can these reports be scheduled?' },
        { text: 'You spent six minutes on setup screens nobody asked about. Skip them unless an administrator is on the call.', quote: null },
      ],
      missed: [
        { text: 'The finance contact said they export numbers by hand every month. That is a second use case worth a follow-up.', quote: 'We still pull all of this into a spreadsheet at month end.' },
      ],
    },
    levels: [5, 4, 4, 5],
    leader: { score: 4, note: 'Strong opening and a clean next step. Tighten the middle: answer the reporting question the first time it is asked.' },
  },
  mixed: {
    analysis: {
      summary: 'You showed the board to a mixed audience. Operations engaged from the start; finance waited for measures that never appeared and went quiet after the first third. Time ran out before the export step, and the call closed without a dated next step.',
      strengths: [
        { text: 'Your walk through the board was clear and easy to follow, and operations confirmed it matches how they work.', quote: 'Yes, that is exactly the view we build by hand today.' },
        { text: 'You checked for understanding after each section instead of saving questions for the end.', quote: null },
      ],
      improvements: [
        { text: 'Ask each group what they need to see in the first two minutes, then order the steps around the answers.', quote: null },
        { text: 'When finance asked for their own measures, park the question out loud and offer a follow-up session, instead of moving on.', quote: 'Do you have margin by region in here?' },
        { text: 'Watch the clock at the halfway point and cut a step, so the close is not rushed.', quote: null },
      ],
      missed: [
        { text: 'Finance asked about margin by region and it was not picked up again.', quote: 'Do you have margin by region in here?' },
        { text: 'The export step was planned and never shown.', quote: null },
      ],
    },
    levels: [3, 2, 3, null],
    leader: null,
  },
  did_not_land: {
    analysis: {
      summary: 'Early in the call the customer said they need hosting in their own region. You continued with the planned steps, and most of them did not apply to what they now wanted to know. They disengaged and the call ended early.',
      strengths: [
        { text: 'You stayed calm and kept the tone open when the requirement changed.', quote: null },
        { text: 'You were honest that you did not know the answer on regional hosting rather than guessing.', quote: 'I do not want to give you a wrong answer on that, let me confirm it.' },
      ],
      improvements: [
        { text: 'When a requirement changes what the customer wants to see, stop and re-plan the call with them before showing anything else.', quote: 'Before we go further, we would need this hosted in our own region.' },
        { text: 'Confirm hard requirements such as hosting and security by message before the demo, so the plan fits.', quote: null },
      ],
      missed: [
        { text: 'The hosting requirement was the real topic of the call. Asking what drives it (regulation, a customer contract, internal policy) would have told you what to show.', quote: null },
        { text: 'Their security lead offered to share the requirement in writing and nobody took it up.', quote: 'I can send you the policy if that helps.' },
      ],
    },
    levels: [2, 2, 3, 1],
    leader: { score: 2, note: 'The plan did not survive the hosting question. Next time pause and re-plan with the customer. Good honesty on what you did not know.' },
  },
}

const RATIONALE: Record<number, string> = {
  1: 'This barely came up in the demo.',
  2: 'You touched on this briefly, without following it through.',
  3: 'You covered this, with some gaps left open.',
  4: 'You covered this well, with one small gap.',
  5: 'You covered this fully and the customer confirmed it.',
}
const COACHING: Record<number, string> = {
  1: 'Plan one moment in the demo for this and say it out loud in the first five minutes.',
  2: 'Come back to it before the close and ask the customer whether it was answered.',
  3: 'Name the open gaps yourself and agree how you will close them.',
  4: 'Keep doing this. Close the small gap in your follow-up message.',
  5: 'Keep doing this. It is worth showing teammates how you did it.',
}
const NOT_SEEN = 'The transcript shows nothing either way for this one.'
const NOT_SEEN_COACHING = 'Make room for it next time, even for a minute, so it can be seen.'

/**
 * v1.621.0: Across Your Demos needs something that got better. In a presenter's older sample demos this
 * criterion was low; their newest ones keep the fixture's level, which is never that low.
 */
const GOT_BETTER = { criterionIndex: 2, newestDemos: 3, olderLevel: 2 }

/** Coaching that fits the review: a fit coached as having landed, a partial fit as mixed, anything else as not landing. */
const fixtureFor = (category: string | null): DemoCoachingFixture =>
  DEMO_COACHING_FIXTURES[category === 'fit' ? 'landed_well' : category === 'partial' ? 'mixed' : 'did_not_land']

/**
 * Writes sample coaching on the demo team's reviewed demos. Call after the
 * sample demos and the sample AI Assessments exist. Returns how many it wrote.
 */
export async function seedDemoCoaching(opts: { teamId: string; adminUserId: string }): Promise<number> {
  const rows = await db.select().from(demos).where(and(eq(demos.teamId, opts.teamId), eq(demos.status, 'completed')))
    // Newest first, so a presenter's older demos are the ones after the first few.
    .orderBy(desc(demos.scheduledStart), demos.id)
  const coachedBy = new Map<string, number>()
  let made = 0
  for (const demo of rows) {
    // A demo nobody showed up to, or one that was cancelled, has no transcript to coach from.
    if (demo.disposition !== 'completed') continue
    const fixture = fixtureFor(cleanReviewPick(demo.reviewAssessment)?.category ?? null)
    const newerDemos = coachedBy.get(demo.userId) ?? 0
    coachedBy.set(demo.userId, newerDemos + 1)
    const rubrics: DemoRubricResult[] = (await rubricsForDemo(demo)).map((rubric) => {
      const criteria: DemoCriterionResult[] = rubric.criteria.map((c, i) => {
        const wasLow = i === GOT_BETTER.criterionIndex && newerDemos >= GOT_BETTER.newestDemos
        const level = wasLow ? GOT_BETTER.olderLevel : fixture.levels[i % fixture.levels.length] ?? null
        return {
          criterionId: c.id, name: c.name, weight: c.weight, level,
          rationale: level === null ? NOT_SEEN : RATIONALE[level]!,
          coaching: level === null ? NOT_SEEN_COACHING : COACHING[level]!,
          quotes: [],
        }
      })
      return { assessmentId: rubric.id, name: rubric.name, version: rubric.version, ...scoreDemoRubric(criteria), criteria }
    })
    // Nobody scores their own demo, so the admin's own sample demos stay unscored.
    const leader = fixture.leader && demo.userId !== opts.adminUserId ? fixture.leader : null
    const runAt = demo.reviewedAt ?? new Date()
    await db.insert(demoAssessments).values({
      demoId: demo.id,
      teamId: opts.teamId,
      source: 'upload',
      sourceName: 'demo-recording.vtt',
      sourceChars: 48_000,
      analysis: fixture.analysis,
      rubrics,
      model: DEMO_COACHING_MODEL,
      runBy: demo.userId,
      runAt,
      leaderScore: leader?.score ?? null,
      leaderNote: leader?.note ?? '',
      leaderScoredBy: leader ? opts.adminUserId : null,
      leaderScoredAt: leader ? runAt : null,
    }).onConflictDoNothing()
    made += 1
  }
  return made
}
