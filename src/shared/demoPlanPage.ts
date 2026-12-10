import { askedAtStep, type QuestionAsk } from './demoQuestionLinks.js'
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
  /** The Account (HubSpot Company) behind an Opportunity (Deal), when known (v1.549.0). */
  accountId: string | null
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

export const DEMO_DISCOVERY_ADDED_MAX = 50

/** The ids of the unapproved questions added to a demo: valid ids, no repeats, capped. */
export function cleanDiscoveryAdded(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const kept = new Set<string>()
  for (const v of raw) {
    if (kept.size >= DEMO_DISCOVERY_ADDED_MAX) break
    if (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)) kept.add(v.toLowerCase())
  }
  return [...kept]
}

/**
 * The questions a demo's Quick discovery asks: every approved one for the
 * picked products, plus the unapproved ones the owner added to this demo.
 */
export function planDiscoveryQuestions<T extends { id: string; approval?: { approved: boolean } }>(all: readonly T[], added: readonly string[]): T[] {
  const on = new Set(added)
  return all.filter((q) => q.approval?.approved !== false || on.has(q.id))
}

/**
 * The text kept with a demo's answers: the current text of each answered
 * question, else the text kept before (the question was deleted since).
 */
export function discoveryTextSnapshot(answers: Readonly<Record<string, string>>, current: ReadonlyMap<string, string>, before: Readonly<Record<string, string>>): Record<string, string> {
  const kept: [string, string][] = []
  for (const id of Object.keys(answers)) {
    const text = current.get(id) ?? before[id]
    if (text) kept.push([id, text])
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
export type DemoPlanSectionKey = 'meeting' | 'products' | 'people' | 'discovery' | 'pain' | 'presenters' | 'notes' | 'script'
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
    case 'presenters': return ['core']
    // The script picks the use cases shown between the opening and the closing.
    case 'script': return ['core']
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

export function flagWords(text: string): Set<string> {
  return new Set(
    text.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= FLAG_MIN_WORD && !FLAG_STOP_WORDS.has(w)),
  )
}

export function discoveryStepFlags(
  steps: readonly { id: string; productId: string | null; title: string; useCaseId?: string | null }[],
  questions: readonly { id: string; productId: string | null; options: readonly { label: string; impactText: string }[]; askDuring?: readonly QuestionAsk[] }[],
  answers: Readonly<Record<string, string>>,
): Map<string, DiscoveryStepFlag> {
  const flags = new Map<string, DiscoveryStepFlag>()
  for (const step of steps) {
    const words = flagWords(step.title)
    const names = (text: string) => [...flagWords(text)].some((w) => words.has(w))
    let flag: DiscoveryStepFlag | null = null
    for (const q of questions) {
      const answer = answers[q.id]
      // A question tied in Playbooks (Ask During, v1.584.0) marks the steps it is tied to and no other:
      // its answer is one to stress there, and with no answer yet it is one to decide.
      if (q.askDuring && q.askDuring.length > 0) {
        if (!askedAtStep(q.askDuring, step)) continue
        if (answer && q.options.some((o) => o.label === answer)) { flag = 'stress'; break }
        if (!answer) flag = 'decide'
        continue
      }
      if (words.size === 0) continue
      // A question kept for All products (no product) speaks to every product's steps.
      if (q.productId !== null && q.productId !== step.productId) continue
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

/** Which side of the call a person is on (v1.534.0 adds partners). */
export type PlanPersonSide = 'customer' | 'partner' | 'internal'
export const PLAN_PERSON_SIDES: readonly PlanPersonSide[] = ['customer', 'partner', 'internal']

// Sorting the people on an invite who are outside your company (v1.534.0):
// the customer is the domain that carries the company's name (acme.com,
// acmecorp.com and acme.co.uk all carry "ACME Corp"); anyone else outside is
// a partner. When no domain carries the name (or there is no company yet),
// the domain with the most people is the customer, and with no clear leader
// everyone outside stays on the customer side. Plain text matching only.
const COMPANY_NOISE = new Set([
  'the', 'and', 'of', 'inc', 'incorporated', 'corp', 'corporation', 'co', 'company', 'llc', 'llp', 'ltd', 'limited', 'plc',
  'gmbh', 'ag', 'sa', 'sas', 'sarl', 'srl', 'spa', 'bv', 'nv', 'oy', 'ab', 'as', 'kk', 'pty', 'group', 'holding', 'holdings',
])
const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'ac', 'edu', 'ne', 'or', 'go'])

function companyWords(company: string): string[] {
  return company.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !COMPANY_NOISE.has(w))
}

export function emailDomain(email: string | null | undefined): string | null {
  const e = (email ?? '').trim().toLowerCase()
  const at = e.lastIndexOf('@')
  return at > 0 && at < e.length - 1 ? e.slice(at + 1) : null
}

/** The part of a domain that names the organization: "acme" for mail.acme.co.uk. */
export function domainOrgLabel(domain: string): string {
  const labels = domain.toLowerCase().split('.').filter(Boolean)
  if (labels.length <= 1) return labels[0] ?? ''
  labels.pop()
  if (labels.length > 1 && SECOND_LEVEL.has(labels[labels.length - 1]!)) labels.pop()
  return labels[labels.length - 1] ?? ''
}

/** True when a domain carries the company's name, or a short form of it. */
export function domainMatchesCompany(domain: string, company: string | null | undefined): boolean {
  const words = companyWords(company ?? '')
  const label = domainOrgLabel(domain).replace(/-/g, '')
  if (!label || words.length === 0) return false
  const joined = words.join('')
  if (label === joined || (joined.length >= 3 && label.includes(joined)) || (label.length >= 3 && joined.startsWith(label))) return true
  if (words.length >= 2 && label === words.map((w) => w[0]).join('')) return true
  return words.some((w) => w.length >= 4 && label.includes(w))
}

/**
 * The side of each outside domain on an invite: the customer's domains, and
 * partners for the rest. Domains are lower case; emails with no domain are
 * left to the customer side by the caller.
 */
export function outsideDomainSides(emails: readonly (string | null | undefined)[], company: string | null | undefined): Map<string, 'customer' | 'partner'> {
  const counts = new Map<string, number>()
  for (const e of emails) {
    const d = emailDomain(e)
    if (d) counts.set(d, (counts.get(d) ?? 0) + 1)
  }
  const sides = new Map<string, 'customer' | 'partner'>()
  if (counts.size === 0) return sides
  let customer = [...counts.keys()].filter((d) => domainMatchesCompany(d, company))
  if (customer.length === 0) {
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1])
    customer = ranked.length === 1 || ranked[0]![1] > ranked[1]![1] ? [ranked[0]![0]] : [...counts.keys()]
  }
  for (const d of counts.keys()) sides.set(d, customer.includes(d) ? 'customer' : 'partner')
  return sides
}

/** One person on Plan a Demo's "Who is on the call" list. */
export interface PlanPersonRow {
  /** Stable within the form: the email, else the name, in lower case, with the side. */
  key: string
  name: string
  email: string | null
  side: PlanPersonSide
  /** Customer side: one of the team's roles, or a typed one (Other). Partners and ours: free text. */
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
  saved: {
    customer: readonly { name: string; role: string; email?: string }[]
    partner?: readonly { name: string; role: string; email?: string }[]
    internal: readonly { name: string; role: string; email?: string }[]
  },
  invitees: readonly DemoInvitee[],
  companyName: string | null = null,
): PlanPersonRow[] {
  const rows: PlanPersonRow[] = []
  const push = (side: PlanPersonRow['side'], name: string, email: string | null, role: string, fromInvite: boolean) => {
    const key = rowKey(side, name, email)
    if (!name.trim() || rows.some((r) => r.key === key)) return
    rows.push({ key, name: name.trim(), email, side, role, fromInvite })
  }
  const invited = (p: { name: string; email?: string | null }) => invitees.some((i) => !i.addedInImpactIQ && sameRowPerson(i, p))
  for (const p of saved.customer) push('customer', p.name, p.email ?? null, p.role, invited(p))
  for (const p of saved.partner ?? []) push('partner', p.name, p.email ?? null, p.role, invited(p))
  for (const p of saved.internal) push('internal', p.name, p.email ?? null, p.role, invited(p))
  const outside = invitees.filter((i) => !i.internal && !rows.some((r) => sameRowPerson(r, i)))
  const sides = outsideDomainSides(outside.map((i) => i.email), companyName)
  for (const i of invitees) {
    if (rows.some((r) => sameRowPerson(r, i))) continue
    const domain = emailDomain(i.email)
    const side: PlanPersonSide = i.internal ? 'internal' : (domain && sides.get(domain)) || 'customer'
    push(side, i.name, i.email, '', !i.addedInImpactIQ)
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
  partnerPeople: { name: string; role: string; email?: string }[]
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
    partnerPeople: rows.filter((r) => r.side === 'partner' && r.name.trim()).map((r) => person(r, r.role.trim())),
    internalPeople: rows.filter((r) => r.side === 'internal' && r.name.trim()).map((r) => person(r, r.role.trim())),
  }
}

/** A person row moved to another side: its role is cleared and its key follows the side. */
export function movePlanPersonRow(row: PlanPersonRow, side: PlanPersonSide): PlanPersonRow {
  return { ...row, side, role: '', key: `${side}:${row.key.slice(row.key.indexOf(':') + 1)}` }
}

// Presenters (v1.534.0): who presents each product. Anyone on our side or a
// partner can; the person planning the demo is "you" (kind owner) and starts
// on every product when they are on the call.

export interface PlanPresenterOption {
  /** owner, or `${side}:${name in lower case}` */
  key: string
  kind: 'owner' | 'internal' | 'partner'
  /** Empty for the owner. */
  name: string
}

export function presenterKey(p: { kind: 'owner' | 'internal' | 'partner'; name: string }): string {
  return p.kind === 'owner' ? 'owner' : `${p.kind}:${p.name.trim().toLowerCase()}`
}

function isOwnerRow(r: { name: string; email: string | null }, owner: { name: string; email: string | null }): boolean {
  const re = (r.email ?? '').trim().toLowerCase()
  const oe = (owner.email ?? '').trim().toLowerCase()
  if (re && oe) return re === oe
  return !!owner.name.trim() && r.name.trim().toLowerCase() === owner.name.trim().toLowerCase()
}

/** Who can present: you first, then our side (without you) and the partners. */
export function presenterOptions(rows: readonly PlanPersonRow[], owner: { name: string; email: string | null }): PlanPresenterOption[] {
  const out: PlanPresenterOption[] = [{ key: 'owner', kind: 'owner', name: '' }]
  for (const r of rows) {
    if (r.side === 'customer' || !r.name.trim()) continue
    if (r.side === 'internal' && isOwnerRow(r, owner)) continue
    const opt: PlanPresenterOption = { key: presenterKey({ kind: r.side, name: r.name }), kind: r.side, name: r.name.trim() }
    if (!out.some((o) => o.key === opt.key)) out.push(opt)
  }
  return out
}

/**
 * Whether you are on the call: true with no invite at all (a demo you plan
 * yourself), when you organize the meeting, or when you are on its invite.
 */
export function ownerOnCall(owner: { name: string; email: string | null }, invitees: readonly DemoInvitee[], meetingOwner: string | null): boolean {
  const invited = invitees.filter((i) => !i.addedInImpactIQ)
  if (invited.length === 0) return true
  if (meetingOwner && isOwnerRow({ name: meetingOwner, email: meetingOwner.includes('@') ? meetingOwner : null }, owner)) return true
  return invited.some((i) => isOwnerRow(i, owner))
}

/** The presenters the form starts with: the demo's own, or you on every product when you are on the call. */
export function initialPresenters(
  saved: readonly { productId: string; kind: 'owner' | 'internal' | 'partner'; name: string }[] | null,
  productIds: readonly string[],
  onCall: boolean,
): { productId: string; kind: 'owner' | 'internal' | 'partner'; name: string }[] {
  if (saved) return saved.map((p) => ({ ...p }))
  return onCall ? productIds.map((productId) => ({ productId, kind: 'owner' as const, name: '' })) : []
}

/**
 * The presenters to save: only products still on the demo and people still
 * on the list (a person who moved to the customer side or was removed drops
 * out), each once per product. A product added later gets you when you
 * present something already.
 */
export function planPresentersBody(
  presenters: readonly { productId: string; kind: 'owner' | 'internal' | 'partner'; name: string }[],
  productIds: readonly string[],
  options: readonly PlanPresenterOption[],
): { productId: string; kind: 'owner' | 'internal' | 'partner'; name: string }[] {
  const keys = new Map(options.map((o) => [o.key, o]))
  const products = new Set(productIds)
  const seen = new Set<string>()
  const out: { productId: string; kind: 'owner' | 'internal' | 'partner'; name: string }[] = []
  for (const p of presenters) {
    const opt = keys.get(presenterKey(p))
    const k = `${p.productId}\n${presenterKey(p)}`
    if (!opt || !products.has(p.productId) || seen.has(k)) continue
    seen.add(k)
    out.push({ productId: p.productId, kind: opt.kind, name: opt.name })
  }
  return out
}
