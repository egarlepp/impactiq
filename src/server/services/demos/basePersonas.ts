// Playbooks → Demo Personas: the base library (v1.540.0). Every install starts with these
// personas, approved and editable like any other. One an admin deletes stays deleted (Demo
// Data adds it back while its sample data is loaded, and takes it away again on removal).
// Demo Data (services/demo/demoContentFixtures.ts) uses the same list.

/** A Demo Persona of the base library (the table is still demo_roles). */
export interface DemoPersonaFixture {
  label: string
  groupLabel: string
  goals: string
  context: string
  frustrations: string
}

// Generic, invented personas. Migration 0219 adds them to every install (and fills this
// text into rows with these names that had no profile). basePersonas.test.ts keeps the
// migration and this list in step: change both together.
export const DEMO_BASE_PERSONAS: DemoPersonaFixture[] = [
  {
    label: 'Chief Information Officer', groupLabel: 'Executive',
    goals: 'Fewer tools to run and pay for, a platform the business can build on, and clear evidence that IT spend moves business results.',
    context: 'Reports to the CEO and owns the technology budget and roadmap. Joins for the first and last few minutes and judges the vendor as much as the product.',
    frustrations: 'Projects that overrun, tools bought by one team that nobody else can use, and dashboards that cannot answer a board question.',
  },
  {
    label: 'Chief Operating Officer', groupLabel: 'Executive',
    goals: 'Processes that run the same way every time, faster cycle times and a view of where work is stuck before customers notice.',
    context: 'Runs the day-to-day business across several departments. Thinks in throughput, cost per transaction and service levels, not features.',
    frustrations: 'Work handed between teams by email and spreadsheet, and numbers that arrive a month late and disagree with each other.',
  },
  {
    label: 'VP Operations', groupLabel: 'Executive',
    goals: 'Meet service levels with the team they have, scale without adding headcount and spot problems early.',
    context: 'Owns several operations teams and their targets. Usually the economic sponsor when the change is about process.',
    frustrations: 'Every change to a process waits in the IT queue, and managers spend hours each week building status reports by hand.',
  },
  {
    label: 'IT Director', groupLabel: 'IT',
    goals: 'A platform that is secure, supportable and fits the current architecture, with a rollout the team can deliver on time.',
    context: 'Manages the infrastructure and application teams. Will own the product after go-live and weighs every new tool against support load.',
    frustrations: 'Shadow IT, vendors that promise easy integration and then need custom code, and tools that leave IT holding the support burden.',
  },
  {
    label: 'System Administrator', groupLabel: 'IT',
    goals: 'Simple setup, single sign-on, clear permissions and fewer support tickets.',
    context: 'Hands-on with the systems every day. Will configure and maintain the product, and asks the detailed "how does it really work" questions.',
    frustrations: 'Manual user provisioning, settings hidden in several places and logs that do not say what went wrong.',
  },
  {
    label: 'Integration Developer', groupLabel: 'IT',
    goals: 'Documented, stable APIs, events to react to, and a way to test without touching production.',
    context: 'Connects the product to the systems the company already runs. Judges the product by its API, its limits and its error messages.',
    frustrations: 'Undocumented rate limits, breaking changes without notice and sync jobs that fail quietly.',
  },
  {
    label: 'Security Lead', groupLabel: 'Security',
    goals: 'Least-privilege access, a full audit trail and evidence ready for the next audit.',
    context: 'Reviews every new vendor and has to sign off before purchase. Brings a questionnaire and asks about data storage and access.',
    frustrations: 'Vendors who answer security questions vaguely, access nobody reviews and leavers who keep their accounts.',
  },
  {
    label: 'Compliance Officer', groupLabel: 'Security',
    goals: 'Show auditors who did what and when, keep policies enforced and spend less time collecting evidence.',
    context: 'Owns audits and regulatory reporting. Cares about retention, approvals and exportable records more than about speed.',
    frustrations: 'Evidence spread across email and spreadsheets, and controls that depend on people remembering a manual step.',
  },
  {
    label: 'Operations Manager', groupLabel: 'Business',
    goals: 'Know who owns each request, hit targets and give the team less repetitive admin.',
    context: 'Runs a team that will use the product every day. Their adoption decides whether the rollout succeeds.',
    frustrations: 'Requests that fall between people, chasing status updates, and tools that add clicks instead of removing them.',
  },
  {
    label: 'Business Analyst', groupLabel: 'Business',
    goals: 'Turn process requirements into working workflows and reports without waiting for developers.',
    context: 'Maps today\'s processes and writes the requirements. Likely to become the main builder or admin after rollout.',
    frustrations: 'Long change requests for small tweaks, and reports that cannot be changed without a ticket.',
  },
  {
    label: 'Procurement', groupLabel: '',
    goals: 'A fair price, clear terms and a purchase that follows company policy.',
    context: 'Joins late in the cycle to compare vendors and negotiate. Needs pricing, contract terms and the security review to be complete.',
    frustrations: 'Surprise costs after signing, unclear licensing and vendors who go around the buying process.',
  },
]
