// Who is on the call (v1.508.0). A demo has two sides:
// - Customer side: the roles picked on Plan a Demo (demos.roles, the titles),
//   each with the names of the people in it when the presenter typed them
//   (demos.customer_people). The Overview shows titles only or titles and names.
// - Internal: the presenter, the Rep (the owner of the Opportunity or Deal on
//   the linked activity, as the CRM last gave it) and anyone else the presenter
//   added by hand (demos.internal_people), each with a role.
// Names are part of one demo, never of a Demo Template.

export const DEMO_PERSON_NAME_MAX = 120
export const DEMO_PERSON_ROLE_MAX = 80
export const DEMO_CUSTOMER_PEOPLE_MAX = 60
export const DEMO_INTERNAL_PEOPLE_MAX = 20

export interface DemoPerson {
  name: string
  /** Customer side: one of the demo's roles. Internal: free text, may be empty. */
  role: string
  /** v1.530.0: the person's email, when known (from the meeting invite or typed on Plan a Demo). */
  email?: string
}

export const DEMO_PERSON_EMAIL_MAX = 254

/** A person on our side of the call. `kind` says where the row came from. */
export interface DemoInternalPerson {
  kind: 'presenter' | 'rep' | 'added'
  name: string
  /** The typed role of an added person; the page words the presenter's and the Rep's. */
  role: string
}

function people(raw: unknown): DemoPerson[] {
  if (!Array.isArray(raw)) return []
  const out: DemoPerson[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const { name, role, email } = item as { name?: unknown; role?: unknown; email?: unknown }
    if (typeof name !== 'string') continue
    const n = name.trim().slice(0, DEMO_PERSON_NAME_MAX)
    const e = typeof email === 'string' ? email.trim().slice(0, DEMO_PERSON_EMAIL_MAX) : ''
    if (n) out.push({ name: n, role: typeof role === 'string' ? role.trim().slice(0, DEMO_PERSON_ROLE_MAX) : '', ...(e.includes('@') ? { email: e } : {}) })
  }
  return out
}

/**
 * The named people on the customer side: only for roles the demo lists (so
 * unticking a role drops its names), each name once per role, spelled like the
 * demo's own role.
 */
export function cleanCustomerPeople(raw: unknown, roles: readonly string[]): DemoPerson[] {
  const roleByKey = new Map(roles.map((r) => [r.trim().toLowerCase(), r]))
  const seen = new Set<string>()
  const out: DemoPerson[] = []
  for (const p of people(raw)) {
    const role = roleByKey.get(p.role.toLowerCase())
    const key = `${p.role.toLowerCase()}\n${p.name.toLowerCase()}`
    if (role === undefined || seen.has(key)) continue
    seen.add(key)
    out.push({ name: p.name, role, ...(p.email ? { email: p.email } : {}) })
    if (out.length >= DEMO_CUSTOMER_PEOPLE_MAX) break
  }
  return out
}

/** The people the presenter added to our side, each name once. */
export function cleanInternalPeople(raw: unknown): DemoPerson[] {
  const seen = new Set<string>()
  const out: DemoPerson[] = []
  for (const p of people(raw)) {
    const key = p.name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(p)
    if (out.length >= DEMO_INTERNAL_PEOPLE_MAX) break
  }
  return out
}

/** Our side of the call, in order: the presenter, the Rep from the CRM, then the people added by hand. */
export function demoInternalPeople(demo: { ownerName: string; crm: { repName: string | null } | null; internalPeople: readonly DemoPerson[] }): DemoInternalPerson[] {
  const out: DemoInternalPerson[] = []
  const seen = new Set<string>()
  const add = (p: DemoInternalPerson) => {
    const key = p.name.trim().toLowerCase()
    if (!key || seen.has(key)) return
    seen.add(key)
    out.push(p)
  }
  add({ kind: 'presenter', name: demo.ownerName, role: '' })
  // A presenter who owns the Opportunity is listed once, as the presenter.
  if (demo.crm?.repName) add({ kind: 'rep', name: demo.crm.repName, role: '' })
  for (const p of demo.internalPeople) add({ kind: 'added', name: p.name, role: p.role })
  return out
}

/** The customer side as rows: every role once, with the names typed for it (possibly none). */
export function demoCustomerSide(roles: readonly string[], customerPeople: readonly DemoPerson[]): { role: string; names: string[] }[] {
  return roles.map((role) => ({ role, names: customerPeople.filter((p) => p.role.toLowerCase() === role.toLowerCase()).map((p) => p.name) }))
}

/** "Dana Lee, Sam Ortiz" → names, for the form's one field per role. */
export function parsePersonNames(text: string): string[] {
  return text.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean)
}
