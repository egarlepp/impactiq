import { eq, inArray, isNull } from 'drizzle-orm'
import { closeGaps } from '../demos/ordered.js'
import { DEMO_BASE_PERSONAS, type DemoPersonaFixture } from '../demos/basePersonas.js'
import { db } from '../../db/index.js'
import {
  demoCompetitorCards,
  demoDiscoveryQuestions,
  demoObjections,
  demoPainProducts,
  demoOutcomeProducts,
  demoOutcomes,
  demoPrepStepProducts,
  demoPrepSteps,
  demoReviewChoiceProducts,
  demoReviewChoices,
  demoPains,
  demoRescueAnswerProducts,
  demoRescueAnswers,
  demoRoles,
  demoSteps,
  products,
  systemSettings,
} from '../../../../drizzle/schema.js'
import type { StepRole } from '../../../shared/demoPlan.js'
import type { DemoDoStep } from '../../../shared/demoSteps.js'
import type { CompetitorPoint, DiscoveryOption } from '../../../shared/demoContent.js'
import { removeDemoDocSources, seedDemoDocSources } from './docSourceFixtures.js'
import { removeScriptLibraries, seedScriptLibraries } from './scriptLibraryFixtures.js'
import { removeDemoSharedUseCases, seedDemoUseCases } from './useCaseFixtures.js'

// Sample Demos content (v1.490.0): four of the demo products get a full demo
// (product fields, steps, discovery questions, objections, competitor cards),
// plus demo roles, pains and Rescue Me answers. Everything here is invented:
// the products are the generic demo catalog and the competitors are
// placeholder names. The other two demo products are left as drafts, so the
// Products page shows both states.
//
// Per-product rows go when the demo product is deleted (cascade). Roles, pains
// and Rescue Me answers are not tied to a team or (for the every-product ones)
// a product, so the ids this seed created are kept in system_settings and
// removeDemoContent() deletes exactly those. A row an admin already had with
// the same label is left alone and never recorded.

const DEMO_CONTENT_SEED_KEY = 'demo_content_seed'

interface DemoContentSeed {
  roleIds?: string[]
  painIds?: string[]
  outcomeIds?: string[]
  rescueIds?: string[]
  /** v1.541.0: the All products discovery questions and objections (no product to go with). */
  questionIds?: string[]
  objectionIds?: string[]
  /** v1.543.0: the script libraries (scriptLibraryFixtures.ts). */
  openQuestionIds?: string[]
  valueStatementIds?: string[]
  storyIds?: string[]
  /** v1.580.0: After The Demo choices (Playbooks → What Came of It, Follow-Ups). */
  reviewChoiceIds?: string[]
  /** v1.638.0: Before You Share steps. */
  prepStepIds?: string[]
  /** v1.585.0: the use cases kept for All products (no product to go with). */
  sharedUseCaseIds?: string[]
}

interface StepFixture {
  title: string
  minutes: number
  role?: StepRole
  optional?: boolean
  icon: string
  talk: string[]
  /** [action, where to find it, presenter tip] */
  doSteps: [string, string, string][]
  keyPoints: string[]
  why: string
  checkIn: string
}

interface QuestionFixture {
  question: string
  hint: string
  /** [label, impact type, what it means for the demo] */
  options: [string, DiscoveryOption['impactType'], string][]
}

export interface DemoProductContent {
  /** The demo product's name without the "[Demo] " prefix. */
  product: string
  tagline: string
  icon: string
  iconColor: string
  closingQuestion: string
  resonated: string[]
  steps: StepFixture[]
  questions: QuestionFixture[]
  /** [what the buyer says, the answer to give] */
  objections: [string, string][]
  competitors: { name: string; points: [string, string][] }[]
}

export const DEMO_PRODUCT_CONTENT: DemoProductContent[] = [
  {
    product: 'Core Platform',
    tagline: 'One place to run the work, with the rules built in.',
    icon: 'Layers',
    iconColor: '#2563EB',
    closingQuestion: 'If this ran your intake and approvals next quarter, what would you want to see working in the first 30 days?',
    resonated: ['Workflow builder', 'Role-based workspaces', 'Audit trail', 'Time to first workflow'],
    steps: [
      {
        title: 'Set the scene',
        minutes: 3,
        role: 'opening',
        icon: 'Flag',
        talk: [
          'Thanks for the time. Based on our last conversation, the main problem is requests arriving by email and chat with no single owner.',
          'I will show how a request moves from intake to done, then how you change the rules yourself. Stop me whenever something looks unlike your process.',
        ],
        doSteps: [['Open the home workspace signed in as the operations lead', 'Home', 'Keep the sample queue filtered to this week so the screen is not crowded.']],
        keyPoints: ['Confirm the problem in their words before showing anything', 'Agree what a good outcome of this call looks like'],
        why: 'A demo that starts from the buyer\'s own problem gets interrupted with better questions.',
        checkIn: 'Did I describe the problem the way you would?',
      },
      {
        title: 'A request from intake to done',
        minutes: 8,
        icon: 'Workflow',
        talk: [
          'Here a request comes in through the form. Watch the owner, due date and priority fill in from the rules, with nobody triaging by hand.',
          'The requester sees the same status the team sees, so the "any update?" messages stop.',
        ],
        doSteps: [
          ['Submit the sample access request', 'Home → New request', 'Use the prepared request so the routing rule fires.'],
          ['Open the request and show the owner and due date', 'Queue → request detail', ''],
          ['Approve it as the manager', 'Approvals', 'Point at the notification the requester receives.'],
        ],
        keyPoints: ['Routing is a rule, not a person', 'Requester and team see one status'],
        why: 'This is the daily path most of their people will use.',
        checkIn: 'How close is that to how a request moves through your team today?',
      },
      {
        title: 'Change a workflow without a developer',
        minutes: 7,
        icon: 'Wrench',
        talk: [
          'Now the part your admins care about. I will add an approval step for requests above a threshold and publish it.',
          'The change is versioned, so you can see who changed what and roll back.',
        ],
        doSteps: [
          ['Add an approval step with a threshold condition', 'Settings → Workflows → Access request', 'Type the condition slowly, this is the moment they judge ease of use.'],
          ['Publish and show the version history', 'Settings → Workflows → History', ''],
        ],
        keyPoints: ['Changes take minutes and are versioned', 'No code and no ticket to a central team'],
        why: 'Buyers worry that every change will need professional services.',
        checkIn: 'Who on your side would own changes like this?',
      },
      {
        title: 'Audit trail and permissions',
        minutes: 5,
        optional: true,
        icon: 'ScrollText',
        talk: ['Every action on a request is recorded with who and when, and you can export it for an audit.'],
        doSteps: [['Open the activity log of the approved request', 'Request detail → Activity', 'Skip this step unless security or compliance is on the call.']],
        keyPoints: ['Full history per request', 'Roles decide who sees and changes what'],
        why: 'Needed when a risk or compliance owner is in the room, a distraction otherwise.',
        checkIn: 'Is there an audit or review this would need to pass?',
      },
      {
        title: 'Recap and next step',
        minutes: 3,
        role: 'closing',
        icon: 'CheckCheck',
        talk: [
          'To recap: one intake, routing by rule, and changes your own admins make.',
          'The usual next step is a short evaluation on one of your real workflows.',
        ],
        doSteps: [['Return to the home workspace', 'Home', '']],
        keyPoints: ['Repeat the two things they reacted to most', 'Leave with a named next step and date'],
        why: 'A demo without an agreed next step rarely gets one later.',
        checkIn: 'Which workflow would you pick for a first evaluation?',
      },
    ],
    questions: [
      {
        question: 'How do requests reach the team today?',
        hint: 'Listen for the number of channels and whether anyone triages.',
        options: [
          ['Email and chat', 'ok', 'Lead with intake and routing, it replaces the daily triage.'],
          ['A ticketing tool', 'info', 'Show what changes compared with their tool: rules and self-service changes.'],
          ['A spreadsheet', 'warn', 'Expect questions about importing what they already track.'],
        ],
      },
      {
        question: 'Who changes the process when it needs to change?',
        hint: 'This decides how much time the workflow builder deserves.',
        options: [
          ['The team itself', 'ok', 'Spend time in the workflow builder.'],
          ['A central IT team', 'info', 'Show versioning and permissions, IT will ask about control.'],
          ['An outside consultant', 'warn', 'Stress that changes need no code, and ask who would own it in future.'],
        ],
      },
      {
        question: 'Does the process have to pass an audit?',
        hint: '',
        options: [
          ['Yes, regularly', 'ok', 'Keep the audit trail step in.'],
          ['Occasionally', 'info', 'Mention the audit trail, show it only if asked.'],
          ['No', 'info', 'Drop the audit trail step.'],
        ],
      },
    ],
    objections: [
      ['We already have a ticketing tool.', 'Many customers keep it for IT incidents. The question is whether it handles approvals and business requests without custom work. Ask which requests still go around it today.'],
      ['This looks like a long rollout.', 'A first workflow is normally live within weeks because it starts from a template. Offer an evaluation on one real workflow so they can measure it.'],
      ['Our process is too unusual for a product.', 'Ask for the unusual part and build that rule live if time allows. Conditions, parallel approvals and exceptions are all configuration.'],
    ],
    competitors: [
      {
        name: 'Globex',
        points: [
          ['Changes without a project', 'Globex workflow changes usually go through their services team. Here an admin publishes a change in minutes, with version history.'],
          ['One status for requester and team', 'Ask how requesters see progress in Globex. A separate portal with its own status is a common complaint.'],
        ],
      },
      {
        name: 'Initech',
        points: [
          ['Built for more than IT', 'Initech is strong for IT incidents. Business approvals and cross-team requests need add-ons there.'],
          ['Pricing by workflow, not by seat', 'Occasional approvers do not need a paid seat, which changes the cost for large approver groups.'],
        ],
      },
    ],
  },
  {
    product: 'Analytics',
    tagline: 'Answers from your operational data without waiting for a report.',
    icon: 'ChartColumn',
    iconColor: '#7C3AED',
    closingQuestion: 'Which question does your leadership ask every month that takes days to answer today?',
    resonated: ['Dashboards out of the box', 'Ask-a-question search', 'Scheduled reports', 'Drill-down to the record'],
    steps: [
      {
        title: 'The question behind the report',
        minutes: 3,
        role: 'opening',
        icon: 'Flag',
        talk: [
          'You told us the monthly review takes two people most of a week to prepare.',
          'I will start from a question a leader would ask, answer it on screen, and then show how the answer stays current.',
        ],
        doSteps: [['Open the operations overview dashboard', 'Analytics → Dashboards', 'Have the date range set to the last full quarter.']],
        keyPoints: ['Name the report they build by hand today', 'Agree which question matters most'],
        why: 'Analytics demos drift into feature tours unless a real question anchors them.',
        checkIn: 'Is the monthly review still the report that hurts most?',
      },
      {
        title: 'From a number to the reason',
        minutes: 8,
        icon: 'ZoomIn',
        talk: [
          'Cycle time went up last month. One click breaks it down by team, another by request type, and here are the records behind it.',
          'Nobody exported anything, and the numbers match the system of record because they come from it.',
        ],
        doSteps: [
          ['Click the cycle time tile and break it down by team', 'Operations overview → Cycle time', ''],
          ['Drill into the slowest request type and open one record', 'Breakdown → record list', 'Pick the record with the long approval wait, it tells the story.'],
        ],
        keyPoints: ['Every number drills down to records', 'No export and no second copy of the data'],
        why: 'The move from "what" to "why" is where hand-built reports fall short.',
        checkIn: 'Who would want to do this drill-down themselves instead of asking for it?',
      },
      {
        title: 'Build a view in a few minutes',
        minutes: 6,
        icon: 'LayoutDashboard',
        talk: ['Now a question nobody prepared for: approvals waiting more than five days, by approver. I will build it from scratch.'],
        doSteps: [
          ['Create a chart from the approvals data set with a filter and a grouping', 'Analytics → New chart', 'Narrate each click, this shows a business user can do it.'],
          ['Add it to a dashboard and share it with a team', 'Chart → Add to dashboard', ''],
        ],
        keyPoints: ['A business user can build a chart', 'Sharing follows existing permissions'],
        why: 'Shows they will not depend on a report writer.',
        checkIn: 'What is a question like this that came up for you recently?',
      },
      {
        title: 'Scheduled reports',
        minutes: 4,
        optional: true,
        icon: 'CalendarClock',
        talk: ['The same dashboard can go out by email every Monday, to people who never sign in.'],
        doSteps: [['Schedule the dashboard as a weekly email', 'Dashboard → Schedule', '']],
        keyPoints: ['Leaders get the numbers without signing in'],
        why: 'Useful when executives are the audience for the reports.',
        checkIn: 'Who should get this without having to ask?',
      },
      {
        title: 'Recap and next step',
        minutes: 3,
        role: 'closing',
        icon: 'CheckCheck',
        talk: ['You saw a leadership question answered, the reason behind it, and a new view built on the spot.', 'A good next step is rebuilding your monthly review on your own data.'],
        doSteps: [['Return to the operations overview', 'Analytics → Dashboards', '']],
        keyPoints: ['Tie the recap to the report they named', 'Agree who provides sample data'],
        why: 'The evaluation needs their data, so settle who provides it now.',
        checkIn: 'Could we use last month\'s review as the test?',
      },
    ],
    questions: [
      {
        question: 'How is the monthly report built today?',
        hint: 'Count the people and days involved.',
        options: [
          ['Exports and spreadsheets', 'ok', 'Lead with drill-down and "no export".'],
          ['A separate reporting tool', 'info', 'Ask what it cannot answer, then show that.'],
          ['Nobody builds one', 'warn', 'Find the question leadership wishes it could ask before showing dashboards.'],
        ],
      },
      {
        question: 'Who needs to build new views?',
        hint: '',
        options: [
          ['Analysts', 'info', 'Show the data sets and calculated fields.'],
          ['Team leads', 'ok', 'Do the build-a-view step slowly.'],
          ['Only executives read them', 'info', 'Keep the scheduled reports step in.'],
        ],
      },
      {
        question: 'Is the data already in the Core Platform?',
        hint: 'Decides whether integration questions will come up.',
        options: [
          ['Yes', 'ok', 'Nothing to connect, say so early.'],
          ['Partly', 'info', 'Mention the Integrations Hub for the rest.'],
          ['No, it lives elsewhere', 'warn', 'Plan a joint demo with the Integrations Hub.'],
        ],
      },
    ],
    objections: [
      ['We already own a reporting tool.', 'Keep it for company-wide reporting. This answers operational questions on live records without building a data pipeline first. Ask how long a new operational report takes in their tool.'],
      ['Our data is too messy.', 'Messy data is easier to fix once people can see it. Start with one process where the data is good enough, and use the drill-down to find the gaps.'],
      ['Will business users really build their own views?', 'Do the build-a-view step and offer to let one of their people drive during the evaluation.'],
    ],
    competitors: [
      {
        name: 'Umbrella',
        points: [
          ['Live records, no pipeline', 'Umbrella needs the data moved into its own store first. Here the charts read the records directly, so a number and its record never disagree.'],
          ['Built for team leads', 'Umbrella is a tool for analysts. Ask who would build reports in practice.'],
        ],
      },
      {
        name: 'Globex',
        points: [['Drill-down to the record', 'Globex reporting stops at the chart. Opening the records behind a number takes a separate search.']],
      },
    ],
  },
  {
    product: 'Integrations Hub',
    tagline: 'Connect the systems you already run, and see every sync.',
    icon: 'Cable',
    iconColor: '#059669',
    closingQuestion: 'Which two systems would you connect first, and what breaks today because they are not?',
    resonated: ['Prebuilt connectors', 'Field mapping', 'Error monitoring', 'Retry without re-keying'],
    steps: [
      {
        title: 'Where the re-keying happens',
        minutes: 3,
        role: 'opening',
        icon: 'Flag',
        talk: [
          'Today a new customer is typed into three systems, and they drift apart.',
          'I will connect two systems, map the fields, and show what happens when a sync fails, because that is the part that decides trust.',
        ],
        doSteps: [['Open the connections overview', 'Integrations → Connections', 'Have one healthy and one failing connection ready.']],
        keyPoints: ['Name the systems and the manual step between them'],
        why: 'Integration demos need a concrete pair of systems, not a list of logos.',
        checkIn: 'Are those the right systems to start with?',
      },
      {
        title: 'Connect and map',
        minutes: 8,
        icon: 'Link',
        talk: [
          'I pick the connector, sign in, and the fields of both sides appear. Matching names are mapped for me.',
          'For the ones that differ I choose the mapping, and I can transform a value on the way.',
        ],
        doSteps: [
          ['Add the sample CRM connector and authorize it', 'Integrations → Add connection', 'Use the sandbox account, never a real one.'],
          ['Map the customer fields and add one transformation', 'Connection → Field mapping', ''],
          ['Run a test sync on one record', 'Connection → Test', 'Show the before and after on both sides.'],
        ],
        keyPoints: ['Minutes to connect, not a project', 'Mapping is visible and editable'],
        why: 'Sets the expectation for how much work each further connection takes.',
        checkIn: 'Which fields would be hardest to map in your case?',
      },
      {
        title: 'When a sync fails',
        minutes: 6,
        icon: 'TriangleAlert',
        talk: [
          'Here is a record that failed because a required field was empty. The error says which record, which field and why.',
          'I fix the value and retry that one record. Nothing is re-keyed and nothing is lost.',
        ],
        doSteps: [
          ['Open the failed sync and read the error', 'Integrations → Sync history → Failed', ''],
          ['Fix the record and retry', 'Failed sync → Retry', 'Let the green status land before moving on.'],
        ],
        keyPoints: ['Errors name the record and the reason', 'Retry one record, not the whole batch'],
        why: 'Everyone has been burned by integrations that fail silently.',
        checkIn: 'How do you find out today when a sync has failed?',
      },
      {
        title: 'Build a custom connector',
        minutes: 6,
        optional: true,
        icon: 'Code',
        talk: ['For a system with no prebuilt connector, a developer describes its API once and it behaves like the others.'],
        doSteps: [['Open the custom connector template', 'Integrations → Custom connector', 'Only with a technical audience.']],
        keyPoints: ['Custom connectors get the same monitoring'],
        why: 'Answers "what about our in-house system" for technical buyers.',
        checkIn: 'Do you have an in-house system that would need this?',
      },
      {
        title: 'Recap and next step',
        minutes: 3,
        role: 'closing',
        icon: 'CheckCheck',
        talk: ['Two systems connected, fields mapped, and a failure found and fixed in one place.', 'Next would be connecting your sandbox systems together in a working session.'],
        doSteps: [['Return to the connections overview', 'Integrations → Connections', '']],
        keyPoints: ['Agree which two systems go first', 'Ask who can grant sandbox access'],
        why: 'Access to a sandbox is usually the slowest part, so start it now.',
        checkIn: 'Who can give us sandbox access to both systems?',
      },
    ],
    questions: [
      {
        question: 'How do the systems exchange data today?',
        hint: '',
        options: [
          ['By hand', 'ok', 'Lead with the time saved and the errors avoided.'],
          ['Scripts someone wrote', 'info', 'Ask who maintains them, then show monitoring and retry.'],
          ['Another integration tool', 'warn', 'Find out what it fails at before comparing.'],
        ],
      },
      {
        question: 'Is there a system with no public connector?',
        hint: 'Decides whether to show the custom connector step.',
        options: [
          ['Yes, an in-house system', 'info', 'Keep the custom connector step in and invite a developer.'],
          ['No', 'ok', 'Drop the custom connector step.'],
          ['Not sure', 'info', 'Ask for a list of systems before the next call.'],
        ],
      },
      {
        question: 'Who notices when a sync fails?',
        hint: '',
        options: [
          ['A customer or a colleague, later', 'ok', 'Spend the most time on the failed sync step.'],
          ['An operations team', 'info', 'Show alerts and the sync history filters.'],
          ['Nobody tracks it', 'warn', 'Expect more failures than they think once monitoring is on, and say so.'],
        ],
      },
    ],
    objections: [
      ['Our developers can write these integrations.', 'They can, and they will also own every change and every failure. Ask how many scripts exist today and who is on call for them.'],
      ['We cannot let a vendor hold our credentials.', 'Credentials are stored encrypted and connections use each system\'s own authorization, limited to the access it grants. Offer the security overview to their security team.'],
      ['What if you have no connector for a system we add later?', 'Show the custom connector step. It gets the same mapping, monitoring and retry as a prebuilt one.'],
    ],
    competitors: [
      {
        name: 'Initech',
        points: [
          ['Errors a business user can read', 'Initech reports failures as log lines for developers. Here the error names the record and field, and an operations person can retry it.'],
          ['Retry one record', 'Ask how a failed record is re-sent in Initech. Re-running a whole batch is the usual answer.'],
        ],
      },
      {
        name: 'Umbrella',
        points: [['Priced per connection', 'Umbrella charges by the number of records moved, which is hard to forecast. A per-connection price is easier to budget.']],
      },
    ],
  },
  {
    product: 'Security Add-on',
    tagline: 'Control who can do what, and prove it.',
    icon: 'ShieldCheck',
    iconColor: '#DC2626',
    closingQuestion: 'Which finding from your last security review would this have closed?',
    resonated: ['Single sign-on', 'Fine-grained roles', 'Access reviews', 'Exportable audit log'],
    steps: [
      {
        title: 'What the security review asks for',
        minutes: 3,
        role: 'opening',
        icon: 'Flag',
        talk: [
          'Your security team needs three things before this goes live: sign-in through your identity provider, least-privilege access, and evidence.',
          'I will show each of those and leave time for their questions.',
        ],
        doSteps: [['Open the security settings overview', 'Settings → Security', '']],
        keyPoints: ['List their requirements before showing anything', 'Confirm who signs off'],
        why: 'Security buyers judge against a checklist, so show the checklist first.',
        checkIn: 'Is anything missing from that list?',
      },
      {
        title: 'Sign-in and user lifecycle',
        minutes: 6,
        icon: 'KeyRound',
        talk: [
          'Users sign in through your identity provider, with the multi-factor rules you already enforce.',
          'When someone leaves and is disabled there, their access here ends too.',
        ],
        doSteps: [
          ['Show the identity provider connection', 'Settings → Security → Sign-in', 'Do not show the client secret field.'],
          ['Disable the sample user and show the ended sessions', 'Settings → Users', ''],
        ],
        keyPoints: ['No separate passwords', 'Leavers lose access at once'],
        why: 'Leaver access is the most common audit finding.',
        checkIn: 'How are leavers removed from your tools today?',
      },
      {
        title: 'Roles and access reviews',
        minutes: 7,
        icon: 'UserCog',
        talk: [
          'A role decides which records someone sees and what they can change. I will make a read-only auditor role.',
          'Every quarter, managers confirm their people\'s access here, and the result is recorded.',
        ],
        doSteps: [
          ['Create a read-only role limited to one team', 'Settings → Security → Roles', ''],
          ['Open the pending access review as a manager', 'Access reviews', 'Approve one and remove one so both outcomes show.'],
        ],
        keyPoints: ['Least privilege by configuration', 'Access reviews leave evidence'],
        why: 'Shows the control and the proof of the control together.',
        checkIn: 'Who reviews access today, and how is it recorded?',
      },
      {
        title: 'Audit log export',
        minutes: 4,
        optional: true,
        icon: 'FileDown',
        talk: ['The audit log can be filtered and exported, or streamed to the log tool your security team already uses.'],
        doSteps: [['Filter the audit log to permission changes and export it', 'Settings → Security → Audit log', '']],
        keyPoints: ['Evidence in the format auditors ask for'],
        why: 'Keep it when an auditor or a security analyst is on the call.',
        checkIn: 'Where do your other audit logs go?',
      },
      {
        title: 'Recap and next step',
        minutes: 3,
        role: 'closing',
        icon: 'CheckCheck',
        talk: ['Sign-in through your provider, least-privilege roles, and evidence for each.', 'The next step is usually your security questionnaire, which we can answer this week.'],
        doSteps: [['Return to the security settings overview', 'Settings → Security', '']],
        keyPoints: ['Offer the security documentation', 'Ask for the questionnaire'],
        why: 'The security sign-off often sets the deal\'s timeline.',
        checkIn: 'Can you send the questionnaire so we can start on it?',
      },
    ],
    questions: [
      {
        question: 'Which identity provider do you use?',
        hint: 'Any provider with standard single sign-on works. The answer tells you who to invite.',
        options: [
          ['One company-wide provider', 'ok', 'Show the sign-in step as is.'],
          ['Several, by region or business unit', 'info', 'Mention that more than one connection is supported.'],
          ['None yet', 'warn', 'Built-in sign-in with multi-factor is the fallback. Spend less time on single sign-on.'],
        ],
      },
      {
        question: 'Is there a formal access review today?',
        hint: '',
        options: [
          ['Yes, quarterly or more often', 'ok', 'Show how the review replaces their spreadsheet.'],
          ['Once a year', 'info', 'Show how little effort a quarterly review takes.'],
          ['No', 'warn', 'Explain why auditors ask for one before showing it.'],
        ],
      },
      {
        question: 'Who signs off on security?',
        hint: 'If they are not on the call, plan a second one.',
        options: [
          ['A security team', 'ok', 'Ask for their questionnaire early.'],
          ['IT', 'info', 'Keep it practical: sign-in and leavers.'],
          ['An outside auditor', 'info', 'Keep the audit log export step in.'],
        ],
      },
    ],
    objections: [
      ['Why is security an add-on and not included?', 'Sign-in, roles and the audit trail are in the Core Platform. The add-on is for access reviews, log streaming and fine-grained roles, which larger organizations need.'],
      ['We need our data in a specific region.', 'Ask which region and which regulation. Describe the hosting options without promising anything the contract does not cover, and bring in the security contact.'],
      ['Our auditors will want proof, not a demo.', 'Agree. Offer the security documentation and the audit log export from an evaluation environment.'],
    ],
    competitors: [
      {
        name: 'Globex',
        points: [
          ['Access reviews built in', 'With Globex, access reviews are a spreadsheet exported by an admin. Here managers review in the product and the result is evidence.'],
          ['Leavers lose access at once', 'Ask how quickly a disabled user loses access in Globex. A nightly sync leaves a gap.'],
        ],
      },
      {
        name: 'Umbrella',
        points: [['Roles down to the record', 'Umbrella roles work at module level. Limiting someone to one team\'s records needs a workaround.']],
      },
    ],
  },
]

/** [label, heading] */
// The base library personas (v1.540.0) are on every install; Demo Data re-adds any
// that were deleted, and removes only the ones it added.
export const DEMO_ROLE_FIXTURES: DemoPersonaFixture[] = DEMO_BASE_PERSONAS

export const DEMO_PAIN_FIXTURES: { label: string; products: string[] | 'all' }[] = [
  { label: 'Too many tools that do not talk to each other', products: 'all' },
  { label: 'No clear owner for requests', products: ['Core Platform'] },
  { label: 'Every process change needs a developer', products: ['Core Platform'] },
  { label: 'Monthly reporting is built by hand', products: ['Analytics'] },
  { label: 'Leaders cannot see why a number moved', products: ['Analytics'] },
  { label: 'The same data is typed into several systems', products: ['Integrations Hub'] },
  { label: 'Sync failures are found by customers', products: ['Integrations Hub'] },
  { label: 'Leavers keep access for too long', products: ['Security Add-on'] },
  { label: 'Audit findings on access reviews', products: ['Security Add-on', 'Core Platform'] },
]

export const DEMO_RESCUE_FIXTURES: { question: string; answer: string; keywords: string[]; products: string[] | 'all' }[] = [
  {
    question: 'How is it priced?',
    answer: 'Pricing depends on the products and the number of users, so the account executive will send a quote. Do not quote numbers in a demo. Ask what budget cycle they are in.',
    keywords: ['price', 'pricing', 'cost', 'license', 'quote'],
    products: 'all',
  },
  {
    question: 'How long does implementation take?',
    answer: 'A first workflow or connection is normally live within weeks. The full timeline depends on scope, and services will size it after the evaluation. Offer a reference customer of similar size.',
    keywords: ['implementation', 'rollout', 'timeline', 'go live', 'onboarding'],
    products: 'all',
  },
  {
    question: 'Where is our data stored?',
    answer: 'Describe the hosting options at a high level and offer the security documentation. Hand questions about a specific region or regulation to the security contact instead of answering from memory.',
    keywords: ['hosting', 'region', 'data residency', 'cloud', 'storage'],
    products: 'all',
  },
  {
    question: 'Can we import what we track in spreadsheets today?',
    answer: 'Yes. Open records can be imported from a file with a column mapping, and history can be attached as a reference. Suggest importing only what is still open.',
    keywords: ['import', 'spreadsheet', 'migrate', 'migration', 'csv'],
    products: ['Core Platform'],
  },
  {
    question: 'Can charts use data from outside the platform?',
    answer: 'Yes, through the Integrations Hub: data that is synced in can be charted like any other record. Without the Hub, Analytics reads the platform\'s own records.',
    keywords: ['external data', 'outside data', 'data source', 'warehouse'],
    products: ['Analytics', 'Integrations Hub'],
  },
  {
    question: 'What happens when the other system is down?',
    answer: 'Syncs queue and retry automatically, and anything that still fails shows in sync history with the reason. Nothing is dropped silently.',
    keywords: ['outage', 'down', 'retry', 'queue', 'failure'],
    products: ['Integrations Hub'],
  },
  {
    question: 'Do you support our identity provider?',
    answer: 'Any provider with standard single sign-on works. If they name one you do not know, say you will confirm in writing after the call.',
    keywords: ['sso', 'single sign-on', 'identity provider', 'login', 'mfa'],
    products: ['Security Add-on'],
  },
]

function doStep([action, nav, tip]: [string, string, string]): DemoDoStep {
  return { action, nav, tip }
}

// v1.541.0: content kept for All products. Open questions to ask aloud after
// showing something, under their headings, and one objection any product meets.
export const DEMO_ALL_PRODUCTS_QUESTIONS: { group: string; question: string }[] = [
  { group: 'Compare / Contrast', question: "How does this compare to what you're doing today?" },
  { group: 'Compare / Contrast', question: 'What would you stop doing if this worked as shown?' },
  { group: 'Value / Impact', question: 'Who benefits first, and by how much?' },
  { group: 'Value / Impact', question: "What's the most valuable part so far?" },
  { group: 'Decision / Process', question: 'What meetings or gates sit between a pilot and an order?' },
  { group: 'Decision / Process', question: "Who signs, and what's their one hot button?" },
]
export const DEMO_ALL_PRODUCTS_OBJECTIONS: [string, string][] = [
  ['We do not have the time to roll out something new this quarter.', 'Agree that timing matters, then ask what the current way costs each week. Offer a small first step with one team, so the decision is about a pilot and not a rollout.'],
]

function option([label, impactType, impactText]: QuestionFixture['options'][number]): DiscoveryOption {
  return { label, impactType, impactText }
}

function point([headline, detail]: [string, string]): CompetitorPoint {
  return { headline, detail }
}

async function readSeed(): Promise<DemoContentSeed> {
  const [row] = await db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, DEMO_CONTENT_SEED_KEY)).limit(1)
  const v = row?.value
  return v && typeof v === 'object' ? (v as DemoContentSeed) : {}
}

function ids(list: unknown): string[] {
  return Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string') : []
}

// Content the sample contributors added (v1.535.0, src/shared/demoApproval.ts):
// stored unapproved, with one of them as its creator.
export const DEMO_USER_CREATED: { product: string; question: QuestionFixture; objection: [string, string]; pain: string }[] = [
  {
    product: 'Core Platform',
    question: {
      question: 'Who signs off on a new platform after the evaluation?',
      hint: 'Ask early: it decides who needs to be in the room for the closing step.',
      options: [
        ['One person', 'ok', 'Aim the closing step at that person.'],
        ['A committee', 'warn', 'Plan a follow-up session for the people who were not on the call.'],
        ['Not decided yet', 'info', 'Offer to help map the decision before the next meeting.'],
      ],
    },
    objection: ['We tried a platform like this before and people did not use it.', 'Ask what stopped them. Then show the first-week checklist and how usage is tracked, so adoption is visible from day one.'],
    pain: 'Teams rebuild the same reports by hand every month',
  },
  {
    product: 'Analytics',
    question: {
      question: 'How do people get their numbers today?',
      hint: 'Listen for spreadsheets passed around by email.',
      options: [
        ['Spreadsheets', 'ok', 'Open with the import step: it replaces the manual work they just described.'],
        ['Another reporting tool', 'warn', 'Have the comparison points ready and ask what is missing today.'],
      ],
    },
    objection: ['Our data is too messy for dashboards.', 'Show the data health view first. Messy data is the normal starting point, and the checks point at what to fix.'],
    pain: 'Nobody trusts the numbers in the weekly review',
  },
]
// Outcomes added in Playbooks → Outcomes (v1.537.0), beside the built-in list. The
// first two are approved; the last is a contributor's, waiting for approval.
export const DEMO_OUTCOME_FIXTURES: { label: string; products: string[] | 'all' }[] = [
  { label: 'Agreement on success criteria', products: 'all' },
  { label: 'A workshop with the reporting team', products: ['Analytics'] },
]
export const DEMO_USER_CREATED_OUTCOME: { label: string; product: string } = { label: 'An introduction to the budget owner', product: 'Core Platform' }
// After The Demo choices (v1.580.0), added beside the base lists every install has. The
// approved ones first; the user-created ones wait for approval.
export interface DemoReviewChoiceFixture {
  kind: 'assessment' | 'sentiment' | 'next_step' | 'follow_up'
  label: string
  icon: string
  iconColor: string | null
  category: string | null
  products: string[] | 'all'
}
export const DEMO_REVIEW_CHOICE_FIXTURES: DemoReviewChoiceFixture[] = [
  { kind: 'next_step', label: 'Intro to partner', icon: 'Handshake', iconColor: null, category: null, products: 'all' },
  { kind: 'follow_up', label: 'Book a workshop', icon: 'CalendarPlus', iconColor: null, category: null, products: ['Analytics'] },
]
export const DEMO_USER_CREATED_REVIEW_CHOICES: DemoReviewChoiceFixture[] = [
  { kind: 'assessment', label: 'Needs Integration', icon: 'Wrench', iconColor: '#d97706', category: 'partial', products: ['Core Platform'] },
  { kind: 'follow_up', label: 'Send the API guide', icon: 'BookOpen', iconColor: null, category: null, products: 'all' },
]
// Before You Share (v1.638.0), after the three base steps every install has. The last one waits for approval.
export interface DemoPrepStepFixture { label: string; products: string[] | 'all' }
export const DEMO_PREP_STEP_FIXTURES: DemoPrepStepFixture[] = [
  { label: 'Check that the demo tenant has fresh data', products: ['Core Platform'] },
  { label: 'Load the dashboard you will build from', products: ['Analytics'] },
]
export const DEMO_USER_CREATED_PREP_STEP: DemoPrepStepFixture = { label: 'Open a private browser window', products: 'all' }
export const DEMO_USER_CREATED_ROLE: DemoPersonaFixture = {
  label: 'Procurement Lead', groupLabel: 'Business',
  goals: 'Compare vendors on the same terms and get the purchase approved this quarter.',
  context: 'Added by a presenter for a deal where procurement joined the second demo.',
  frustrations: 'Quotes that cannot be compared line by line.',
}

export interface DemoContentCounts {
  products: number
  steps: number
  questions: number
  objections: number
  competitorCards: number
  roles: number
  pains: number
  rescueAnswers: number
  docSources: number
  docPages: number
}

/**
 * Fills the demo products with sample Demos content. `productIdByName` maps a
 * demo product's name without its prefix ("Core Platform") to its id.
 */
export async function seedDemoContent(opts: { adminUserId: string; productIdByName: ReadonlyMap<string, string>; now?: Date; contributorIds?: readonly string[] }): Promise<DemoContentCounts> {
  const { adminUserId, productIdByName } = opts
  const now = opts.now ?? new Date()
  const counts: DemoContentCounts = { products: 0, steps: 0, questions: 0, objections: 0, competitorCards: 0, roles: 0, pains: 0, rescueAnswers: 0, docSources: 0, docPages: 0 }
  // A seed left by a run that was not removed cleanly.
  await removeDemoContent()

  for (const c of DEMO_PRODUCT_CONTENT) {
    const productId = productIdByName.get(c.product)
    if (!productId) continue
    counts.products += 1
    await db.update(products).set({
      tagline: c.tagline,
      icon: c.icon,
      iconColor: c.iconColor,
      closingQuestion: c.closingQuestion,
      resonatedOptions: c.resonated,
      demoStatus: 'published',
      demoReviewedAt: now,
      demoReviewedBy: adminUserId,
    }).where(eq(products.id, productId))

    await db.insert(demoSteps).values(c.steps.map((s, i) => ({
      productId,
      position: i,
      title: s.title,
      durationMinutes: s.minutes,
      optional: s.optional ?? false,
      role: s.role ?? 'core',
      talkTrack: s.talk,
      doSteps: s.doSteps.map(doStep),
      keyPoints: s.keyPoints,
      why: s.why,
      checkIn: s.checkIn,
      icon: s.icon,
      iconColor: c.iconColor,
      updatedBy: adminUserId,
    })))
    counts.steps += c.steps.length

    await db.insert(demoDiscoveryQuestions).values(c.questions.map((q, i) => ({
      productId,
      position: i,
      question: q.question,
      hint: q.hint,
      options: q.options.map(option),
      updatedBy: adminUserId,
    })))
    counts.questions += c.questions.length

    await db.insert(demoObjections).values(c.objections.map(([question, answer], i) => ({ productId, position: i, question, answer, updatedBy: adminUserId })))
    counts.objections += c.objections.length

    await db.insert(demoCompetitorCards).values(c.competitors.map((k, i) => ({
      productId,
      position: i,
      competitor: k.name,
      points: k.points.map(point),
      updatedBy: adminUserId,
    })))
    counts.competitorCards += c.competitors.length
  }

  // Which products a pain or answer is for. Null = one of its products is not
  // among the demo products, so the row is skipped instead of being widened.
  const scope = (names: string[] | 'all'): string[] | null => {
    if (names === 'all') return []
    const out = names.map((n) => productIdByName.get(n)).filter((id): id is string => !!id)
    return out.length === names.length ? out : null
  }
  const key = (s: string) => s.trim().toLowerCase()
  const seed: Required<DemoContentSeed> = { roleIds: [], painIds: [], outcomeIds: [], rescueIds: [], questionIds: [], objectionIds: [], openQuestionIds: [], valueStatementIds: [], storyIds: [], reviewChoiceIds: [], prepStepIds: [], sharedUseCaseIds: [] }

  // All products content (v1.541.0): added after what is already there, never twice.
  const allQuestions = await db.select({ question: demoDiscoveryQuestions.question }).from(demoDiscoveryQuestions).where(isNull(demoDiscoveryQuestions.productId))
  const haveQuestions = new Set(allQuestions.map((q) => key(q.question)))
  const newQuestions = DEMO_ALL_PRODUCTS_QUESTIONS.filter((q) => !haveQuestions.has(key(q.question)))
  if (newQuestions.length > 0) {
    const rows = await db.insert(demoDiscoveryQuestions).values(newQuestions.map((q, i) => ({
      productId: null, position: allQuestions.length + i, kind: 'open' as const, groupLabel: q.group, question: q.question, options: [], updatedBy: adminUserId,
    }))).returning({ id: demoDiscoveryQuestions.id })
    seed.questionIds.push(...rows.map((row) => row.id))
  }
  const allObjections = await db.select({ question: demoObjections.question }).from(demoObjections).where(isNull(demoObjections.productId))
  const haveObjections = new Set(allObjections.map((o) => key(o.question)))
  const newObjections = DEMO_ALL_PRODUCTS_OBJECTIONS.filter(([question]) => !haveObjections.has(key(question)))
  if (newObjections.length > 0) {
    const rows = await db.insert(demoObjections).values(newObjections.map(([question, answer], i) => ({
      productId: null, position: allObjections.length + i, question, answer, updatedBy: adminUserId,
    }))).returning({ id: demoObjections.id })
    seed.objectionIds.push(...rows.map((row) => row.id))
  }

  const haveRoles = new Set((await db.select({ label: demoRoles.label }).from(demoRoles)).map((r) => key(r.label)))
  for (const persona of DEMO_ROLE_FIXTURES) {
    if (haveRoles.has(key(persona.label))) continue
    const [row] = await db.insert(demoRoles).values({ ...persona, updatedBy: adminUserId }).returning({ id: demoRoles.id })
    if (row) seed.roleIds.push(row.id)
  }

  const havePains = new Set((await db.select({ label: demoPains.label }).from(demoPains)).map((r) => key(r.label)))
  for (const p of DEMO_PAIN_FIXTURES) {
    const productIds = scope(p.products)
    if (!productIds || havePains.has(key(p.label))) continue
    const [row] = await db.insert(demoPains).values({ label: p.label, allProducts: p.products === 'all', updatedBy: adminUserId }).returning({ id: demoPains.id })
    if (!row) continue
    seed.painIds.push(row.id)
    if (productIds.length > 0) await db.insert(demoPainProducts).values(productIds.map((productId) => ({ painId: row.id, productId })))
  }

  const haveOutcomes = new Set((await db.select({ label: demoOutcomes.label }).from(demoOutcomes)).map((r) => key(r.label)))
  for (const o of DEMO_OUTCOME_FIXTURES) {
    const productIds = scope(o.products)
    if (!productIds || haveOutcomes.has(key(o.label))) continue
    const [row] = await db.insert(demoOutcomes).values({ label: o.label, allProducts: o.products === 'all', updatedBy: adminUserId }).returning({ id: demoOutcomes.id })
    if (!row) continue
    seed.outcomeIds.push(row.id)
    if (productIds.length > 0) await db.insert(demoOutcomeProducts).values(productIds.map((productId) => ({ outcomeId: row.id, productId })))
  }

  const haveChoices = new Set((await db.select({ kind: demoReviewChoices.kind, label: demoReviewChoices.label }).from(demoReviewChoices))
    .map((r) => `${r.kind}:${key(r.label ?? '')}`))
  const nextPosition = new Map<string, number>()
  for (const r of await db.select({ kind: demoReviewChoices.kind, position: demoReviewChoices.position }).from(demoReviewChoices)) {
    nextPosition.set(r.kind, Math.max(nextPosition.get(r.kind) ?? 0, r.position + 1))
  }
  const addReviewChoice = async (c: DemoReviewChoiceFixture, who: string | null, approval: { approvedAt: null; approvedBy: null } | Record<string, never>) => {
    const productIds = scope(c.products)
    if (!productIds || haveChoices.has(`${c.kind}:${key(c.label)}`)) return
    const position = nextPosition.get(c.kind) ?? 0
    nextPosition.set(c.kind, position + 1)
    const [row] = await db.insert(demoReviewChoices).values({
      kind: c.kind, label: c.label, icon: c.icon, iconColor: c.iconColor, category: c.category, position,
      allProducts: c.products === 'all', updatedBy: who, createdBy: who, ...approval,
    }).returning({ id: demoReviewChoices.id })
    if (!row) return
    seed.reviewChoiceIds.push(row.id)
    if (productIds.length > 0) await db.insert(demoReviewChoiceProducts).values(productIds.map((productId) => ({ choiceId: row.id, productId })))
  }
  for (const c of DEMO_REVIEW_CHOICE_FIXTURES) await addReviewChoice(c, adminUserId, {})

  const prepRows = await db.select({ label: demoPrepSteps.label, position: demoPrepSteps.position }).from(demoPrepSteps)
  const havePrep = new Set(prepRows.map((r) => key(r.label ?? '')))
  let nextPrep = prepRows.reduce((n, r) => Math.max(n, r.position + 1), 0)
  const addPrepStep = async (s: DemoPrepStepFixture, who: string | null, approval: { approvedAt: null; approvedBy: null } | Record<string, never>) => {
    const productIds = scope(s.products)
    if (!productIds || havePrep.has(key(s.label))) return
    const [row] = await db.insert(demoPrepSteps).values({
      label: s.label, position: nextPrep++, allProducts: s.products === 'all', updatedBy: who, createdBy: who, ...approval,
    }).returning({ id: demoPrepSteps.id })
    if (!row) return
    seed.prepStepIds.push(row.id)
    if (productIds.length > 0) await db.insert(demoPrepStepProducts).values(productIds.map((productId) => ({ stepId: row.id, productId })))
  }
  for (const s of DEMO_PREP_STEP_FIXTURES) await addPrepStep(s, adminUserId, {})

  const haveAnswers = new Set((await db.select({ question: demoRescueAnswers.question }).from(demoRescueAnswers)).map((r) => key(r.question)))
  for (const a of DEMO_RESCUE_FIXTURES) {
    const productIds = scope(a.products)
    if (!productIds || haveAnswers.has(key(a.question))) continue
    const [row] = await db.insert(demoRescueAnswers).values({
      question: a.question,
      answer: a.answer,
      keywords: a.keywords,
      allProducts: a.products === 'all',
      updatedBy: adminUserId,
    }).returning({ id: demoRescueAnswers.id })
    if (!row) continue
    seed.rescueIds.push(row.id)
    if (productIds.length > 0) await db.insert(demoRescueAnswerProducts).values(productIds.map((productId) => ({ answerId: row.id, productId })))
  }

  // What sample contributors added themselves (v1.535.0): unapproved, so each
  // page has a User Created group to open and approve from. Not counted above.
  const authors = opts.contributorIds ?? []
  const author = (i: number): string | null => authors.length === 0 ? null : authors[i % authors.length]!
  if (authors.length > 0) {
    const waiting = { approvedAt: null, approvedBy: null }
    for (const [n, u] of DEMO_USER_CREATED.entries()) {
      const productId = productIdByName.get(u.product)
      if (!productId) continue
      const createdBy = author(n)
      const { questions, objections } = DEMO_PRODUCT_CONTENT.find((c) => c.product === u.product) ?? { questions: [], objections: [] }
      await db.insert(demoDiscoveryQuestions).values({
        productId, position: questions.length, question: u.question.question, hint: u.question.hint,
        options: u.question.options.map(option), updatedBy: createdBy, createdBy, ...waiting,
      })
      await db.insert(demoObjections).values({
        productId, position: objections.length, question: u.objection[0], answer: u.objection[1], updatedBy: createdBy, createdBy, ...waiting,
      })
      if (!havePains.has(key(u.pain))) {
        const [pain] = await db.insert(demoPains).values({ label: u.pain, allProducts: false, updatedBy: createdBy, createdBy, ...waiting }).returning({ id: demoPains.id })
        if (pain) {
          seed.painIds.push(pain.id)
          await db.insert(demoPainProducts).values({ painId: pain.id, productId })
        }
      }
    }
    const outcomeProduct = productIdByName.get(DEMO_USER_CREATED_OUTCOME.product)
    if (outcomeProduct && !haveOutcomes.has(key(DEMO_USER_CREATED_OUTCOME.label))) {
      const [outcome] = await db.insert(demoOutcomes).values({
        label: DEMO_USER_CREATED_OUTCOME.label, allProducts: false, updatedBy: author(1), createdBy: author(1), ...waiting,
      }).returning({ id: demoOutcomes.id })
      if (outcome) {
        seed.outcomeIds.push(outcome.id)
        await db.insert(demoOutcomeProducts).values({ outcomeId: outcome.id, productId: outcomeProduct })
      }
    }
    for (const [n, c] of DEMO_USER_CREATED_REVIEW_CHOICES.entries()) await addReviewChoice(c, author(n), waiting)
    await addPrepStep(DEMO_USER_CREATED_PREP_STEP, author(0), waiting)
    if (!haveRoles.has(key(DEMO_USER_CREATED_ROLE.label))) {
      const [role] = await db.insert(demoRoles).values({
        ...DEMO_USER_CREATED_ROLE, updatedBy: author(0), createdBy: author(0), ...waiting,
      }).returning({ id: demoRoles.id })
      if (role) seed.roleIds.push(role.id)
    }
  }

  // Open-Ended Questions, Value Statements and Stories (v1.543.0), after the pains and outcomes they are tied to.
  Object.assign(seed, await seedScriptLibraries({ adminUserId, productIdByName, scope, contributorId: author(2) }))
  // Use Cases (v1.547.0), after the steps and the libraries they tie together. They go with the demo products.
  Object.assign(seed, { sharedUseCaseIds: (await seedDemoUseCases({ adminUserId, productIdByName, contributorId: author(3), now })).sharedUseCaseIds })

  counts.roles = seed.roleIds.length
  counts.pains = seed.painIds.length
  counts.rescueAnswers = seed.rescueIds.length
  // Sample Documentation Sources (v1.509.0), marked is_sample and removed by that flag.
  const docs = await seedDemoDocSources({ adminUserId, productIdByName, now })
  counts.docSources = docs.sources
  counts.docPages = docs.pages
  await db.insert(systemSettings).values({ key: DEMO_CONTENT_SEED_KEY, value: seed })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value: seed } })
  return counts
}

/**
 * Removes the roles, pains, outcomes, Rescue Me answers and All products questions and objections the seed created (by the ids
 * it recorded, so an admin's own rows are never touched). The per-product
 * content goes with the demo products.
 */
export async function removeDemoContent(): Promise<void> {
  const seed = await readSeed()
  const roleIds = ids(seed.roleIds)
  const painIds = ids(seed.painIds)
  const rescueIds = ids(seed.rescueIds)
  const outcomeIds = ids(seed.outcomeIds)
  if (roleIds.length > 0) await db.delete(demoRoles).where(inArray(demoRoles.id, roleIds))
  if (painIds.length > 0) await db.delete(demoPains).where(inArray(demoPains.id, painIds))
  if (outcomeIds.length > 0) await db.delete(demoOutcomes).where(inArray(demoOutcomes.id, outcomeIds))
  const reviewChoiceIds = ids(seed.reviewChoiceIds)
  if (reviewChoiceIds.length > 0) await db.delete(demoReviewChoices).where(inArray(demoReviewChoices.id, reviewChoiceIds))
  const prepStepIds = ids(seed.prepStepIds)
  if (prepStepIds.length > 0) await db.delete(demoPrepSteps).where(inArray(demoPrepSteps.id, prepStepIds))
  if (rescueIds.length > 0) await db.delete(demoRescueAnswers).where(inArray(demoRescueAnswers.id, rescueIds))
  // Before the libraries: its steps and its picks go with it.
  await removeDemoSharedUseCases(ids(seed.sharedUseCaseIds))
  await removeScriptLibraries(seed)
  // The All products questions and objections the seed added; what is left is renumbered.
  const questionIds = ids(seed.questionIds)
  const objectionIds = ids(seed.objectionIds)
  if (questionIds.length > 0) {
    await db.transaction(async (tx) => {
      await tx.delete(demoDiscoveryQuestions).where(inArray(demoDiscoveryQuestions.id, questionIds))
      await closeGaps(tx, demoDiscoveryQuestions, null)
    })
  }
  if (objectionIds.length > 0) {
    await db.transaction(async (tx) => {
      await tx.delete(demoObjections).where(inArray(demoObjections.id, objectionIds))
      await closeGaps(tx, demoObjections, null)
    })
  }
  await db.delete(systemSettings).where(eq(systemSettings.key, DEMO_CONTENT_SEED_KEY))
  await removeDemoDocSources()
}
