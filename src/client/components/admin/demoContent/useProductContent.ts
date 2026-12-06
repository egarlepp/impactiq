import { useEffect, useState } from 'react'
import { api } from '../../../lib/api.js'
import type { ProductDemoStatus } from '../../../../shared/demos.js'
import type { ApprovalKind, ContentApproval } from '../../../../shared/demoApproval.js'
import { ALL_PRODUCTS_ID } from '../../../../shared/demoContent.js'
import { saveApproval, splitApproved } from './ContentApproval.js'

// State for a Demo Content page that keeps an ordered list per product
// (discovery questions, objections): the product picker, the chosen product's
// items, and add / edit / delete / reorder against `basePath`.

export interface ProductOption {
  id: string
  name: string
  demoStatus: ProductDemoStatus
  isActive: boolean
}

export interface OrderedItem {
  id: string
  position: number
  approval?: ContentApproval
}

export interface ProductContent<T extends OrderedItem> {
  products: ProductOption[] | null
  counts: Record<string, number>
  /** A product's id, or ALL_PRODUCTS_ID for the list kept for every product. */
  productId: string
  /** True while the All products list is the one shown. */
  allProducts: boolean
  setProductId: (id: string) => void
  product: ProductOption | null
  /** null while the chosen product's list is loading. */
  items: T[] | null
  error: string | null
  busyId: string | null
  /** Adds (`id` null) or edits an item. Returns the error key, or null when saved. */
  save: (id: string | null, body: object) => Promise<string | null>
  remove: (item: T) => Promise<void>
  /** Moves an approved item within the approved list; `index` counts approved items only. */
  move: (index: number, delta: -1 | 1) => Promise<void>
  /** Approves an item or sends it back to User Created. */
  approve: (item: T, approved: boolean) => Promise<void>
  /** Replaces the shown list (after the server added several items at once). */
  replace: (items: T[]) => void
}

export function useProductContent<T extends OrderedItem>(basePath: string, kind: ApprovalKind): ProductContent<T> {
  const [products, setProducts] = useState<ProductOption[] | null>(null)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [productId, setProductId] = useState('')
  const [items, setItems] = useState<T[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      api.get<ProductOption[]>('/api/playbooks/products'),
      api.get<{ productId: string; count: number }[]>(`${basePath}/summary`),
    ]).then(([list, summary]) => {
      if (cancelled) return
      if (!list.data) { setError(list.error); setProducts([]); return }
      if (!summary.data) setError(summary.error)
      const byId: Record<string, number> = {}
      for (const row of summary.data ?? []) byId[row.productId] = row.count
      const sorted = [...list.data].sort((a, b) => a.name.localeCompare(b.name))
      setProducts(sorted)
      setCounts(byId)
      // Open on a product that already has content, else All products when it has some, else the first product.
      setProductId(sorted.find((p) => (byId[p.id] ?? 0) > 0)?.id ?? ((byId[ALL_PRODUCTS_ID] ?? 0) > 0 ? ALL_PRODUCTS_ID : sorted[0]?.id ?? ALL_PRODUCTS_ID))
    })
    return () => { cancelled = true }
  }, [basePath])

  useEffect(() => {
    if (!productId) { setItems(null); return }
    let cancelled = false
    setItems(null)
    void api.get<T[]>(`${basePath}?productId=${encodeURIComponent(productId)}`).then((res) => {
      // A slow answer for a product the admin has since switched away from is dropped.
      if (cancelled) return
      if (res.data) setItems(res.data)
      else { setError(res.error); setItems([]) }
    })
    return () => { cancelled = true }
  }, [basePath, productId])

  function apply(next: T[]) {
    setItems(next)
    setCounts((c) => ({ ...c, [productId]: next.length }))
  }

  async function save(id: string | null, body: object): Promise<string | null> {
    if (!items) return null
    const res = id === null
      ? await api.post<T>(basePath, { productId, ...body })
      : await api.patch<T>(`${basePath}/${id}`, body)
    if (!res.data) return res.error ?? 'errors.network'
    const saved = res.data
    apply(id === null ? [...items, saved] : items.map((x) => (x.id === saved.id ? saved : x)))
    return null
  }

  async function remove(item: T) {
    if (!items) return
    setBusyId(item.id)
    setError(null)
    const res = await api.delete<{ id: string }>(`${basePath}/${item.id}`)
    setBusyId(null)
    if (!res.data) { setError(res.error); return }
    apply(items.filter((x) => x.id !== item.id).map((x, i) => ({ ...x, position: i })))
  }

  async function move(index: number, delta: -1 | 1) {
    if (!items) return
    // Only the approved list is ordered by hand; what waits in User Created keeps its place after it.
    const { approved, userCreated } = splitApproved(items)
    const target = index + delta
    if (target < 0 || target >= approved.length) return
    const next = [...approved]
    const [moved] = next.splice(index, 1)
    if (!moved) return
    next.splice(target, 0, moved)
    setBusyId(moved.id)
    setError(null)
    const res = await api.post<T[]>(`${basePath}/reorder`, { productId, ids: [...next, ...userCreated].map((x) => x.id) })
    setBusyId(null)
    if (!res.data) { setError(res.error); return }
    apply(res.data)
  }

  async function approve(item: T, approved: boolean) {
    if (!items) return
    setBusyId(item.id)
    setError(null)
    const result = await saveApproval(kind, item.id, approved)
    setBusyId(null)
    if (typeof result === 'string') { setError(result); return }
    setItems(items.map((x) => (x.id === item.id ? { ...x, approval: result } : x)))
  }

  return {
    products, counts, productId, setProductId, items, error, busyId, save, remove, move, approve, replace: apply,
    allProducts: productId === ALL_PRODUCTS_ID,
    product: products?.find((p) => p.id === productId) ?? null,
  }
}
