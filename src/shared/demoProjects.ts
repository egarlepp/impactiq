// The Projects tab of a demo (docs/demos.md, v1.515.0). A demo never links a
// Project itself: Projects sit on other activities (the evaluation type, with
// CriteriaIQ or the CRM as the Project source). The tab lists the Projects
// those activities link on the demo's Opportunity, and the earlier ones on the
// rest of its Account. The Opportunity and Account come only from the activity
// the demo was planned from, so a demo planned on its own has none.

export interface DemoProjectItem {
  /** Stable within one answer; not shown. */
  key: string
  name: string
  /** Where the Project lives: CriteriaIQ, or the CRM's own Project object. */
  source: 'criteriaiq' | 'crm'
  status: string | null
  stage: string | null
  type: string | null
  startDate: string | null
  endDate: string | null
  primaryEngineer: string | null
  /** The Opportunity the Project's latest activity is on, for the Account list. */
  opportunityName: string | null
  /** Activities the caller may read that link this Project, and their hours. */
  activities: number
  hours: number
  lastActivity: string
  /** The Project's page in CriteriaIQ, when it is a CriteriaIQ project. */
  url: string | null
  /** The source says the Project is gone. */
  missing: boolean
}

export interface DemoProjects {
  opportunity: { name: string } | null
  account: { name: string } | null
  onOpportunity: DemoProjectItem[]
  onAccount: DemoProjectItem[]
}

export const EMPTY_DEMO_PROJECTS: DemoProjects = { opportunity: null, account: null, onOpportunity: [], onAccount: [] }

/** The most activities one Projects request reads (newest first). */
export const DEMO_PROJECTS_MAX = 1000

/** One activity that links a Project, as the grouping reads it. Newest first. */
export interface DemoProjectRow {
  relatedType: string | null
  relatedId: string
  relatedName: string | null
  status: string | null
  stage: string | null
  type: string | null
  startDate: string | null
  endDate: string | null
  primaryEngineer: string | null
  deleted: boolean
  /** The activity is on the demo's own Opportunity, or is the demo's own activity. */
  onOpportunity: boolean
  opportunityName: string | null
  effortHours: number
  start: string
}

/**
 * Rows (newest first) into the two lists. A Project with any activity on the
 * demo's Opportunity goes in the first list and never in the second. Details
 * come from the newest activity, which holds the latest refreshed snapshot.
 */
export function groupDemoProjects(
  rows: readonly DemoProjectRow[],
  isCriteriaIq: (relatedType: string | null) => boolean,
  urlFor: (relatedId: string) => string | null,
): Pick<DemoProjects, 'onOpportunity' | 'onAccount'> {
  const items = new Map<string, DemoProjectItem>()
  const onOpp = new Set<string>()
  for (const r of rows) {
    const criteriaIq = isCriteriaIq(r.relatedType)
    const key = `${criteriaIq ? 'c' : 'r'}:${r.relatedId}`
    if (r.onOpportunity) onOpp.add(key)
    const item = items.get(key)
    if (item) {
      item.activities += 1
      item.hours = Math.round((item.hours + r.effortHours) * 100) / 100
      if (!item.opportunityName) item.opportunityName = r.opportunityName
      continue
    }
    items.set(key, {
      key,
      name: r.relatedName ?? '',
      source: criteriaIq ? 'criteriaiq' : 'crm',
      status: r.status, stage: r.stage, type: r.type, startDate: r.startDate, endDate: r.endDate, primaryEngineer: r.primaryEngineer,
      opportunityName: r.opportunityName,
      activities: 1,
      hours: Math.round(r.effortHours * 100) / 100,
      lastActivity: r.start,
      url: criteriaIq ? urlFor(r.relatedId) : null,
      missing: r.deleted,
    })
  }
  const all = [...items.values()]
  return { onOpportunity: all.filter((i) => onOpp.has(i.key)), onAccount: all.filter((i) => !onOpp.has(i.key)) }
}
