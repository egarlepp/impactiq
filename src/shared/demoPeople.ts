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
  /** v1.531.0: the person's email, when known (from the meeting invite or typed on Plan a Demo). */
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

// v1.534.0: partners on the call (people from an outside company that is not
// the customer, such as a reseller or an integrator), each with a free-text
// role, and who presents each product.
export const DEMO_PARTNER_PEOPLE_MAX = 20
export const DEMO_PRESENTERS_MAX = 120

/** The partners on the call, each name once. */
export function cleanPartnerPeople(raw: unknown): DemoPerson[] {
  return cleanInternalPeople(raw).slice(0, DEMO_PARTNER_PEOPLE_MAX)
}

/**
 * Who presents one product. `owner` is the demo's presenter (the person who
 * planned it); `internal` and `partner` name someone on that side of the call.
 */
export interface DemoPresenter {
  productId: string
  kind: 'owner' | 'internal' | 'partner'
  /** Empty for the owner, whose name comes from their account. */
  name: string
}

/**
 * The presenters as stored, kept only for the demo's products and for people
 * still on its lists, each once per product. Null stays null: the demo never
 * had presenters chosen, so the owner presents every product.
 */
export function cleanPresenters(
  raw: unknown,
  productIds: readonly string[],
  lists: { internal: readonly DemoPerson[]; partner: readonly DemoPerson[] },
): DemoPresenter[] | null {
  if (raw === null || raw === undefined) return null
  if (!Array.isArray(raw)) return []
  const products = new Set(productIds)
  const names = {
    internal: new Map(lists.internal.map((p) => [p.name.trim().toLowerCase(), p.name])),
    partner: new Map(lists.partner.map((p) => [p.name.trim().toLowerCase(), p.name])),
  }
  const seen = new Set<string>()
  const out: DemoPresenter[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const { productId, kind, name } = item as Record<string, unknown>
    if (typeof productId !== 'string' || !products.has(productId)) continue
    if (kind !== 'owner' && kind !== 'internal' && kind !== 'partner') continue
    let spelled = ''
    if (kind !== 'owner') {
      if (typeof name !== 'string') continue
      const match = names[kind].get(name.trim().toLowerCase())
      if (!match) continue
      spelled = match
    }
    const key = `${productId}\n${kind}\n${spelled.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ productId, kind, name: spelled })
    if (out.length >= DEMO_PRESENTERS_MAX) break
  }
  return out
}

/** The presenters to show: the stored ones, or the owner on every product when none were ever chosen. */
export function effectivePresenters(presenters: readonly DemoPresenter[] | null, productIds: readonly string[]): DemoPresenter[] {
  return presenters ? [...presenters] : productIds.map((productId) => ({ productId, kind: 'owner' as const, name: '' }))
}

/** Who presents what, one row per person with the products they cover, in the demo's product order. */
export function presenterRows(demo: {
  ownerName: string
  presenters: readonly DemoPresenter[] | null
  products: readonly { id: string; name: string }[]
}): { name: string; partner: boolean; products: string[] }[] {
  const rows = new Map<string, { name: string; partner: boolean; products: string[] }>()
  const presenters = effectivePresenters(demo.presenters, demo.products.map((p) => p.id))
  for (const product of demo.products) {
    for (const p of presenters) {
      if (p.productId !== product.id) continue
      const name = p.kind === 'owner' ? demo.ownerName : p.name
      if (!name) continue
      const partner = p.kind === 'partner'
      const key = `${partner}\n${name.toLowerCase()}`
      const row = rows.get(key) ?? { name, partner, products: [] }
      if (!row.products.includes(product.name)) row.products.push(product.name)
      rows.set(key, row)
    }
  }
  return [...rows.values()]
}
