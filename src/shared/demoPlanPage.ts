// Plan a Demo (v1.531.0): what the form needs beyond the demo itself.
// - The CRM record a demo not planned from an activity is for, picked with the
//   same search as Log Activity, kept as a snapshot on the demo.
// - The Quick discovery answers (one option label per question).
// - The activity a demo is planned from, shown in full on the left.
// - People the presenter adds on the form: they go on the linked activity's
//   attendees with `addedInImpactIQ`, which keeps them out of every Outlook
//   write. Nobody gets an invite or an email.

export const DEMO_CRM_TYPES = ['Opportunity', 'Account', 'Contact', 'Lead'] as const
export type DemoCrmType = (typeof DEMO_CRM_TYPES)[number]

export const DEMO_CRM_ID_MAX = 64
export const DEMO_CRM_TEXT_MAX = 255
export const DEMO_DISCOVERY_ANSWERS_MAX = 300
export const DEMO_DISCOVERY_ANSWER_MAX = 200

/** The CRM record a demo is for, as the search gave it when it was picked. */
export interface DemoCrmLink {
  type: DemoCrmType
  id: string
  name: string
  accountName: string | null
  salesStage: string | null
  forecastCategory: string | null
  amount: number | null
  /** yyyy-MM-dd */
  closeDate: string | null
  ownerName: string | null
}

export function isDemoCrmType(v: unknown): v is DemoCrmType {
  return typeof v === 'string' && (DEMO_CRM_TYPES as readonly string[]).includes(v)
}

/** The company the demo is for, from a CRM record: its Account, or the record itself when it is one. */
export function demoCompanyName(link: Pick<DemoCrmLink, 'type' | 'name' | 'accountName'> | null): string | null {
  if (!link) return null
  if (link.accountName?.trim()) return link.accountName.trim()
  return link.type === 'Account' ? link.name.trim() || null : null
}

/** One answer per question id, each an option label; anything else is dropped. */
export function cleanDiscoveryAnswers(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const kept: [string, string][] = []
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (kept.length >= DEMO_DISCOVERY_ANSWERS_MAX) break
    if (!/^[0-9a-f-]{36}$/i.test(k) || typeof v !== 'string') continue
    const label = v.trim().slice(0, DEMO_DISCOVERY_ANSWER_MAX)
    if (label) kept.push([k.toLowerCase(), label])
  }
  return Object.fromEntries(kept)
}

/** Someone on the activity's meeting invite. */
export interface DemoInvitee {
  name: string
  email: string | null
  /** True for an email domain counted as internal (Admin → Integrations → Outlook internal domains). */
  internal: boolean
  /** Added from Plan a Demo: on the activity only, never on the Outlook meeting. */
  addedInImpactIQ: boolean
}

/** The activity a demo is planned from, as the left column shows it. Owner only. */
/** What ImpactIQ last stored for a CRM record on an activity the caller may read (GET /api/demos/crm-snapshot). */
export interface DemoCrmSnapshot {
  accountName: string | null
  salesStage: string | null
  forecastCategory: string | null
  amount: number | null
  closeDate: string | null
  ownerName: string | null
}

export interface DemoActivityDetails {
  typeName: string | null
  typeColor: string | null
  status: 'draft' | 'submitted'
  subtypeName: string | null
  start: string
  end: string
  effortHours: number
  /** The Outlook meeting's subject, or null for a private meeting or one with no meeting. */
  meetingSubject: string | null
  isPrivateMeeting: boolean
  meetingOwner: string | null
  crm: DemoCrmLink | null
  /** The company: the Account on the record, or the record itself when it is an Account. */
  companyName: string | null
  products: { id: string; name: string }[]
  invitees: DemoInvitee[]
  notes: string
}

export interface ActivityAttendee {
  name?: string
  email?: string
  addedInImpactIQ?: boolean
}

function attendeeKey(a: { name?: string | undefined; email?: string | undefined }): string {
  const email = (a.email ?? '').trim().toLowerCase()
  return email ? `e:${email}` : `n:${(a.name ?? '').trim().toLowerCase()}`
}

/** The attendee list as stored, read safely. */
export function readAttendees(raw: unknown): ActivityAttendee[] {
  if (!Array.isArray(raw)) return []
  const out: ActivityAttendee[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const { name, email, addedInImpactIQ } = item as Record<string, unknown>
    const a: ActivityAttendee = {}
    if (typeof name === 'string' && name.trim()) a.name = name.trim()
    if (typeof email === 'string' && email.trim()) a.email = email.trim()
    if (!a.name && !a.email) continue
    if (addedInImpactIQ === true) a.addedInImpactIQ = true
    out.push(a)
  }
  return out
}

/**
 * Attendees after the activity form saves them: the form edits names and
 * emails as text, so an entry added from Plan a Demo keeps its flag when the
 * same person is still on the list.
 */
export function keepAddedFlags(next: readonly { name?: string | undefined; email?: string | undefined; addedInImpactIQ?: boolean | undefined }[], previous: unknown): ActivityAttendee[] {
  const added = new Set(readAttendees(previous).filter((a) => a.addedInImpactIQ).map(attendeeKey))
  return next.map((a) => {
    const base: ActivityAttendee = { ...(a.name !== undefined ? { name: a.name } : {}), ...(a.email !== undefined ? { email: a.email } : {}) }
    return added.has(attendeeKey(a)) || a.addedInImpactIQ ? { ...base, addedInImpactIQ: true } : base
  })
}

/** The attendee list with the people added on Plan a Demo appended, each once. */
export function withAddedAttendees(current: unknown, people: readonly { name: string; email?: string | null }[]): ActivityAttendee[] {
  const list = readAttendees(current)
  const keys = new Set(list.flatMap((a) => [attendeeKey(a), `n:${(a.name ?? '').trim().toLowerCase()}`]))
  for (const p of people) {
    const name = p.name.trim()
    if (!name) continue
    const email = p.email?.trim() || undefined
    const entry: ActivityAttendee = { name, ...(email ? { email } : {}), addedInImpactIQ: true }
    if (keys.has(attendeeKey(entry)) || keys.has(`n:${name.toLowerCase()}`)) continue
    keys.add(attendeeKey(entry))
    keys.add(`n:${name.toLowerCase()}`)
    list.push(entry)
  }
  return list
}

export function isInternalEmail(email: string | null | undefined, internalDomains: readonly string[]): boolean {
  const e = (email ?? '').trim().toLowerCase()
  const at = e.lastIndexOf('@')
  return at > 0 && internalDomains.includes(e.slice(at + 1))
}

/** The plan's run timeline: which part of it each Plan a Demo section changes. */
export type DemoPlanSectionKey = 'meeting' | 'products' | 'people' | 'discovery' | 'pain' | 'notes'
export type DemoTimelinePart = 'discovery' | 'opening' | 'core' | 'closing' | 'cut'

/**
 * The parts of the timeline a section shapes: the meeting decides what fits
 * and what is cut, products give the core steps, the people meet you in the
 * opening, discovery uses the minutes kept for it, and the pain and outcome
 * are tied off in the opening and closing.
 */
export function timelinePartsFor(section: DemoPlanSectionKey | null): DemoTimelinePart[] {
  switch (section) {
    case 'meeting': return ['discovery', 'opening', 'core', 'closing', 'cut']
    case 'products': return ['opening', 'core', 'closing']
    case 'people': return ['opening']
    case 'discovery': return ['discovery']
    case 'pain': return ['opening', 'closing']
    default: return []
  }
}

/**
 * Which steps the Quick discovery answers touch, for the run timeline's marks
 * (v1.533.0). A question has no link to a step, so a step counts as touched
 * when its title shares a word of five letters or more with what an answer
 * means for the demo (`impactText`), on a question of the step's own product:
 * - `stress` (★): the picked answer names it ("Keep the audit trail step in").
 * - `decide` (?): the question is not answered yet and one of its answers
 *   names it, so the answer still decides how the step goes.
 * No AI call: plain word matching, the same for every language.
 */
export type DiscoveryStepFlag = 'stress' | 'decide'

const FLAG_MIN_WORD = 5
const FLAG_STOP_WORDS = new Set(['about', 'after', 'before', 'every', 'their', 'there', 'these', 'those', 'which', 'where', 'would', 'should', 'without', 'other', 'still', 'first'])

function flagWords(text: string): Set<string> {
  return new Set(
    text.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= FLAG_MIN_WORD && !FLAG_STOP_WORDS.has(w)),
  )
}

export function discoveryStepFlags(
  steps: readonly { id: string; productId: string; title: string }[],
  questions: readonly { id: string; productId: string; options: readonly { label: string; impactText: string }[] }[],
  answers: Readonly<Record<string, string>>,
): Map<string, DiscoveryStepFlag> {
  const flags = new Map<string, DiscoveryStepFlag>()
  for (const step of steps) {
    const words = flagWords(step.title)
    if (words.size === 0) continue
    const names = (text: string) => [...flagWords(text)].some((w) => words.has(w))
    let flag: DiscoveryStepFlag | null = null
    for (const q of questions) {
      if (q.productId !== step.productId) continue
      const answer = answers[q.id]
      const picked = answer ? q.options.find((o) => o.label === answer) : undefined
      if (picked) {
        if (names(picked.impactText)) { flag = 'stress'; break }
      } else if (!answer && q.options.some((o) => names(o.impactText))) {
        flag = 'decide'
      }
    }
    if (flag) flags.set(step.id, flag)
  }
  return flags
}

/**
 * Where Plan a Demo's Back goes when the page was opened from the Activities
 * page (v1.532.1): the Plan Demo button hands over the week it was on in
 * router state. Only an Activities path in this app is taken, never another
 * host or page, so a crafted state can't send Back anywhere else.
 */
export function readPlanReturnTo(state: unknown): string | null {
  if (!state || typeof state !== 'object') return null
  const v = (state as { returnTo?: unknown }).returnTo
  if (typeof v !== 'string' || v.length > 500) return null
  return /^\/(activities)?(\?[^#\s]*)?$/.test(v) || /^\/activities\/[\w-]*(\?[^#\s]*)?$/.test(v) ? v : null
}

/** One person on Plan a Demo's "Who is on the call" list. */
export interface PlanPersonRow {
  /** Stable within the form: the email, else the name, in lower case, with the side. */
  key: string
  name: string
  email: string | null
  side: 'customer' | 'internal'
  /** Customer side: one of the team's roles, or a typed one (Other). Internal: free text. */
  role: string
  /** On the meeting invite (true) or added on this form (false). */
  fromInvite: boolean
}

function rowKey(side: string, name: string, email: string | null | undefined): string {
  const e = (email ?? '').trim().toLowerCase()
  return `${side}:${e ? `e:${e}` : `n:${name.trim().toLowerCase()}`}`
}

function sameRowPerson(a: { name: string; email: string | null }, b: { name: string; email?: string | null | undefined }): boolean {
  const ea = (a.email ?? '').trim().toLowerCase()
  const eb = (b.email ?? '').trim().toLowerCase()
  if (ea && eb) return ea === eb
  return a.name.trim().toLowerCase() === b.name.trim().toLowerCase()
}

/**
 * The list the form starts with: the demo's own people (with their roles),
 * then everyone else on the activity's meeting invite, on the side their
 * email domain puts them, with no role yet.
 */
export function planPeopleRows(
  saved: { customer: readonly { name: string; role: string; email?: string }[]; internal: readonly { name: string; role: string; email?: string }[] },
  invitees: readonly DemoInvitee[],
): PlanPersonRow[] {
  const rows: PlanPersonRow[] = []
  const push = (side: PlanPersonRow['side'], name: string, email: string | null, role: string, fromInvite: boolean) => {
    const key = rowKey(side, name, email)
    if (!name.trim() || rows.some((r) => r.key === key)) return
    rows.push({ key, name: name.trim(), email, side, role, fromInvite })
  }
  const invited = (p: { name: string; email?: string | null }) => invitees.some((i) => !i.addedInImpactIQ && sameRowPerson(i, p))
  for (const p of saved.customer) push('customer', p.name, p.email ?? null, p.role, invited(p))
  for (const p of saved.internal) push('internal', p.name, p.email ?? null, p.role, invited(p))
  for (const i of invitees) {
    if (rows.some((r) => sameRowPerson(r, i))) continue
    push(i.internal ? 'internal' : 'customer', i.name, i.email, '', !i.addedInImpactIQ)
  }
  return rows
}

export function newPlanPersonRow(side: PlanPersonRow['side'], name: string, email: string | null, role = ''): PlanPersonRow {
  return { key: rowKey(side, name, email), name: name.trim(), email: email?.trim() || null, side, role, fromInvite: false }
}

/** Customer people still waiting for a role. */
export function peopleWithoutRole(rows: readonly PlanPersonRow[]): PlanPersonRow[] {
  return rows.filter((r) => r.side === 'customer' && !r.role.trim())
}

/**
 * What the save sends for the people: the customer roles in first-seen order
 * (plus roles kept from earlier with nobody in them), the named customer
 * people and our side.
 */
export function planPeopleBody(rows: readonly PlanPersonRow[], keptRoles: readonly string[]): {
  roles: string[]
  customerPeople: { name: string; role: string; email?: string }[]
  internalPeople: { name: string; role: string; email?: string }[]
} {
  const roles: string[] = []
  const addRole = (r: string) => {
    const v = r.trim()
    if (v && !roles.some((x) => x.toLowerCase() === v.toLowerCase())) roles.push(v)
  }
  const person = (r: PlanPersonRow, role: string) => ({ name: r.name.trim(), role, ...(r.email ? { email: r.email } : {}) })
  const customer = rows.filter((r) => r.side === 'customer' && r.name.trim() && r.role.trim())
  for (const r of customer) addRole(r.role)
  for (const r of keptRoles) addRole(r)
  return {
    roles,
    customerPeople: customer.map((r) => person(r, roles.find((x) => x.toLowerCase() === r.role.trim().toLowerCase()) ?? r.role.trim())),
    internalPeople: rows.filter((r) => r.side === 'internal' && r.name.trim()).map((r) => person(r, r.role.trim())),
  }
}
